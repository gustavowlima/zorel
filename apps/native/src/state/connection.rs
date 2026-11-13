// The engine connection (spec 019 data-model: EngineConnection): starting → ready ⇄ reconnecting, or down with a
// reason. It owns the Engine (dropping it stops a server this app started) and hands out the HTTP and RPC clients.
use gpui_kit::Context;

use crate::{
    engine::{Engine, Launch},
    net::{
        http::{Credential, Http},
        link::{self, Device, LinkError},
        rpc::Rpc,
    },
    runtime,
};

pub enum ConnectionState {
    Starting,
    Ready,
    Reconnecting,
    Down(String),
    /// A team server this app has no device on yet (or it was revoked): sign in through the browser.
    SignedOut,
    /// The browser is open on the server's sign-in page.
    SigningIn,
}

/// How to reach the engine: start this computer's, or attach to one already running.
pub enum Target {
    Start(Launch),
    Attach {
        url: String,
        token: String,
    },
    /// A team server, as this app's device there (net/link.rs).
    Remote {
        origin: String,
    },
}

/// Why a start failed: signed out of a team server, or anything else (said as is).
enum Failed {
    SignedOut,
    Down(String),
}

impl From<LinkError> for Failed {
    fn from(e: LinkError) -> Self {
        match e {
            LinkError::SignedOut => Self::SignedOut,
            e => Self::Down(e.to_string()),
        }
    }
}

pub struct EngineConnection {
    pub state: ConnectionState,
    /// The team server's origin (None: this computer).
    pub origin: Option<String>,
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
        Self::connect(target, cx);
        Self {
            state: ConnectionState::Starting,
            origin,
            http: None,
            rpc: None,
            _engine: None,
        }
    }

    /// Signs in to this team server through the browser, then connects.
    pub fn sign_in(&mut self, cx: &mut Context<Self>) {
        let Some(origin) = self.origin.clone() else { return };
        self.state = ConnectionState::SigningIn;
        cx.notify();
        let (open, mut url) = tokio::sync::mpsc::unbounded_channel::<String>();
        cx.spawn(async move |_, cx| {
            if let Some(url) = url.recv().await {
                cx.update(|cx| cx.open_url(&url));
            }
        })
        .detach();
        cx.spawn(async move |this, cx| {
            let linked = runtime::spawn(link::link(origin.clone(), move |url| {
                let _ = open.send(url);
            }))
            .await;
            let _ = this.update(cx, |this, cx| match linked {
                Ok(Ok(_)) => {
                    this.state = ConnectionState::Starting;
                    Self::connect(Target::Remote { origin }, cx);
                }
                Ok(Err(e)) => {
                    eprintln!("link: {e}");
                    this.state = ConnectionState::SignedOut;
                }
                Err(e) => this.state = ConnectionState::Down(e.to_string()),
            });
            let _ = this.update(cx, |_, cx| cx.notify());
        })
        .detach();
    }

    fn connect(target: Target, cx: &mut Context<Self>) {
        cx.spawn(async move |this, cx| {
            let started = runtime::spawn(async move {
                let engine = match target {
                    Target::Start(launch) => Engine::start(launch).await.map_err(|e| Failed::Down(e.to_string()))?,
                    Target::Attach { url, token } => Engine::attach(url, Credential::secret(token)),
                    Target::Remote { origin } => {
                        let device = Device::stored(&origin)?;
                        let token = device.session().await?;
                        let credential = Credential::device(device, &token);
                        runtime::spawn(renew(credential.clone()));
                        Engine::attach(origin, credential)
                    }
                };
                let rpc = Rpc::connect(&engine);
                Ok::<_, Failed>((engine, rpc))
            })
            .await
            .map_err(|e| Failed::Down(e.to_string()))
            .and_then(|r| r);
            let mut connected = match started {
                Ok((engine, rpc)) => {
                    let connected = rpc.connected();
                    let _ = this.update(cx, |this, cx| {
                        this.http = Some(Http::new(&engine));
                        this.rpc = Some(rpc);
                        this._engine = Some(engine);
                        cx.notify();
                    });
                    connected
                }
                Err(failed) => {
                    let _ = this.update(cx, |this, cx| {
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
                    this.state = match (up, &this.state) {
                        (true, _) => ConnectionState::Ready,
                        (false, ConnectionState::Starting) => ConnectionState::Starting, // not connected yet
                        (false, _) => ConnectionState::Reconnecting,
                    };
                    cx.notify();
                });
                if alive.is_err() {
                    return; // the entity is gone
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

/// Keeps a team server's session fresh: a new one, signed, before the hour is up. A revoked device stops renewing (its
/// requests answer 401 and the next start asks to sign in).
async fn renew(credential: Credential) {
    let Some(device) = credential.device.clone() else {
        return;
    };
    let mut wait = link::RENEW_EVERY;
    loop {
        tokio::time::sleep(wait).await;
        wait = match device.session().await {
            Ok(token) => {
                credential.renew(&token);
                link::RENEW_EVERY
            }
            Err(LinkError::SignedOut) => return,
            // Unreachable for now: again in a minute (the session has ten left).
            Err(e) => {
                eprintln!("link: couldn't renew the session: {e}");
                std::time::Duration::from_secs(60)
            }
        };
    }
}
