// The engine connection (spec 019 data-model: EngineConnection): it owns the Engine (dropping it stops a server this app
// started) and hands out the HTTP and RPC clients. The states and how a socket change moves them are
// zorel_model::connection; this entity starts the engine and follows the socket.
use gpui_kit::Context;
pub use zorel_model::connection::ConnectionState;
use zorel_model::connection::{Failed, follow};

use crate::{
    engine::{Engine, Launch},
    net::{
        http::{Credential, Http},
        link::{self, Device},
        rpc::Rpc,
    },
    runtime,
};

/// How to reach the engine: start this computer's, or attach to one already running.
#[derive(Clone)]
pub enum Target {
    Start(Launch),
    Attach {
        url: String,
        token: String,
    },
    /// A team server, as this app's device there (crates/zorel-wire/src/link.rs).
    Remote {
        origin: String,
    },
}

pub struct EngineConnection {
    pub state: ConnectionState,
    /// The team server's origin (None: this computer).
    pub origin: Option<String>,
    /// The place it serves: a workspace's id, or the team server's origin (set by the shell that made it).
    pub place: String,
    /// Bumped by each connect and stop: a socket loop of an older one ends instead of moving the state.
    epoch: u64,
    /// How it was reached: Try again connects the same way again (this computer's engine is started again).
    target: Target,
    pub http: Option<Http>,
    pub rpc: Option<Rpc>,
    _engine: Option<Engine>,
}

impl EngineConnection {
    pub fn new(target: Target, cx: &mut Context<Self>) -> Self {
        let origin = match &target {
            Target::Remote { origin } => Some(origin.clone()),
            _ => None,
        };
        Self::connect(target.clone(), 0, cx);
        Self {
            state: ConnectionState::Starting,
            place: origin.clone().unwrap_or_else(|| crate::shell::workspaces::FIRST.into()),
            epoch: 0,
            origin,
            target,
            http: None,
            rpc: None,
            _engine: None,
        }
    }

    /// Connects again the way it was reached: Try again on the splash (this computer's engine is started again), or a
    /// team server reached again (a code just paired this computer with it).
    pub fn reconnect(&mut self, cx: &mut Context<Self>) {
        self.state = ConnectionState::Starting;
        self.epoch += 1;
        Self::connect(self.target.clone(), self.epoch, cx);
        cx.notify();
    }

    /// Stops a workspace's engine by hand (Settings › Processes): its server stops, its clients go, and it stays down
    /// until it is started again (`reconnect`).
    pub fn halt(&mut self, reason: String, cx: &mut Context<Self>) {
        self.epoch += 1;
        self.stop_engine();
        self.http = None;
        self.rpc = None;
        self.state = ConnectionState::Down(reason);
        cx.notify();
    }

    /// Quit (shell/quit.rs): the server this app started stops, with the agents and routines it runs. An engine this
    /// app attached to, or a team server's, is left alone.
    pub fn stop_engine(&mut self) {
        if let Some(engine) = self._engine.take() {
            engine.stop();
        }
    }

    fn connect(target: Target, epoch: u64, cx: &mut Context<Self>) {
        cx.spawn(async move |this, cx| {
            let started = runtime::spawn(async move {
                let engine = match target {
                    Target::Start(launch) => Engine::start(launch).await.map_err(|e| Failed::Down(e.to_string()))?,
                    Target::Attach { url, token } => Engine::attach(url, Credential::secret(token)),
                    Target::Remote { origin } => {
                        let device = Device::stored(&origin)?;
                        let token = device.session().await?;
                        let credential = Credential::device(device, &token);
                        runtime::spawn(link::renew(credential.clone()));
                        Engine::attach(origin, credential)
                    }
                };
                let rpc = Rpc::connect(&engine.url, engine.credential.clone());
                Ok::<_, Failed>((engine, rpc))
            })
            .await
            .map_err(|e| Failed::Down(e.to_string()))
            .and_then(|r| r);
            let mut connected = match started {
                Ok((engine, rpc)) => {
                    let connected = rpc.connected();
                    let _ = this.update(cx, |this, cx| {
                        if this.epoch != epoch {
                            engine.stop(); // stopped (or started again) while it started: this one isn't wanted
                            return;
                        }
                        this.http = Some(Http::new(&engine.url, engine.credential.clone()));
                        this.rpc = Some(rpc);
                        this._engine = Some(engine);
                        cx.notify();
                    });
                    connected
                }
                Err(failed) => {
                    let _ = this.update(cx, |this, cx| {
                        if this.epoch != epoch {
                            return;
                        }
                        this.state = match failed {
                            Failed::SignedOut => ConnectionState::SignedOut,
                            Failed::Down(reason) => {
                                eprintln!("engine: down: {reason}");
                                ConnectionState::Down(reason)
                            }
                        };
                        cx.notify();
                    });
                    return;
                }
            };
            // Follow the socket: ready while it's up, reconnecting while it isn't.
            loop {
                let up = *connected.borrow_and_update();
                eprintln!("engine: {}", if up { "connected" } else { "not connected" });
                let alive = this.update(cx, |this, cx| {
                    if this.epoch != epoch {
                        return false;
                    }
                    this.state = follow(up, &this.state);
                    cx.notify();
                    true
                });
                if !matches!(alive, Ok(true)) {
                    return; // the entity is gone, or a newer connect (or a stop) took over
                }
                let changed = runtime::spawn(async move {
                    let ok = connected.changed().await.is_ok();
                    (connected, ok)
                })
                .await;
                match changed {
                    Ok((rx, true)) => connected = rx,
                    _ => return, // the RPC task ended
                }
            }
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use gpui_kit::{AppContext as _, Entity, TestAppContext};

    use super::{ConnectionState, EngineConnection, Target};

    /// The address of an engine that accepts connections and never answers, so no connect ends during the test (a
    /// connect that ended would wake a task from the network thread, which GPUI's test scheduler rejects).
    fn silent_engine() -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("a local port");
        let base = format!("http://{}", listener.local_addr().expect("the port's address"));
        std::mem::forget(listener);
        base
    }

    /// Try again on a failed start connects again: the connection goes back to starting, whichever way it was reached.
    #[gpui_kit::test]
    async fn try_again_connects_again_the_way_the_engine_was_reached(cx: &mut TestAppContext) {
        cx.executor().allow_parking();
        let url = silent_engine();
        let connection: Entity<EngineConnection> = cx.update(|cx| {
            cx.new(|cx| {
                EngineConnection::new(
                    Target::Attach {
                        url,
                        token: "test".to_string(),
                    },
                    cx,
                )
            })
        });
        // A start that failed: the splash offers Try again.
        cx.update(|cx| {
            connection.update(cx, |c, cx| {
                c.state = ConnectionState::Down("gone".to_string());
                cx.notify();
            })
        });
        cx.update(|cx| connection.update(cx, |c, cx| c.reconnect(cx)));
        let starting = connection.read_with(cx, |c, _| matches!(c.state, ConnectionState::Starting));
        assert!(
            starting,
            "Try again starts the connection again (it used to do nothing for this computer)"
        );
    }
}
