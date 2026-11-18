// The local engine (spec 019 T017): the Bun server, started by this app as a child process, as Electron did.
// The per-launch secret is made here, handed to the server on stdin (never in the environment, which other processes
// of this user can read) and kept only in memory; the server binds 127.0.0.1 on a free port and exits on its own if
// this process dies (ZOREL_PARENT_PID). Ready = its routes answer: anything but a 404, a 401 included.
use std::{
    net::TcpListener,
    path::PathBuf,
    process::Stdio,
    time::{Duration, Instant},
};

use crate::net::http::Credential;
use tokio::{io::AsyncWriteExt, process::Child};

const READY_EVERY: Duration = Duration::from_millis(100);
// Room for macOS's keychain prompt on a new build's first launch.
const READY_WITHIN: Duration = Duration::from_secs(120);

/// How to start the server.
#[derive(Clone)]
pub struct Launch {
    /// The command: `bun <repo>/apps/server/src/main.ts` in development, the compiled sidecar when packaged.
    pub program: PathBuf,
    pub args: Vec<String>,
    /// The data folder (ZOREL_HOME); None uses the server's default.
    pub home: Option<PathBuf>,
    /// The server's working folder (the packaged engine's folder, as apps/desktop starts it); None inherits this one.
    pub cwd: Option<PathBuf>,
    /// More environment for the server: the paths it loads by name (ZOREL_MIGRATIONS, ZOREL_PLAYWRIGHT, ZOREL_ONNX).
    pub env: Vec<(String, String)>,
}

impl Launch {
    /// Development: the server from this checkout, run by bun.
    pub fn dev(repo: PathBuf) -> Self {
        Self {
            program: bun(),
            args: vec![repo.join("apps/server/src/main.ts").to_string_lossy().into_owned()],
            home: None,
            cwd: None,
            env: Vec::new(),
        }
    }

    /// Packaged: the compiled server in the app's engine folder (Contents/Resources/engine in a macOS bundle, engine/
    /// beside the executable elsewhere), with the files it loads by path, as scripts/package.ts stages them.
    /// None when this build has no engine (a checkout's build).
    pub fn packaged() -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let dir = exe.parent()?;
        let engine = if cfg!(target_os = "macos") {
            dir.parent()?.join("Resources").join("engine")
        } else {
            dir.join("engine")
        };
        let server = engine.join(if cfg!(windows) {
            "zorel-server.exe"
        } else {
            "zorel-server"
        });
        server.is_file().then(|| Self {
            program: server,
            args: Vec::new(),
            home: None,
            cwd: Some(engine.clone()),
            env: vec![
                (
                    "ZOREL_MIGRATIONS".into(),
                    engine.join("drizzle").to_string_lossy().into_owned(),
                ),
                (
                    "ZOREL_PLAYWRIGHT".into(),
                    engine.join("playwright-core").to_string_lossy().into_owned(),
                ),
                (
                    "ZOREL_ONNX".into(),
                    engine
                        .join("onnxruntime-node/dist/index.cjs")
                        .to_string_lossy()
                        .into_owned(),
                ),
            ],
        })
    }
}

/// Bun's path. An app opened from the Dock or the Finder doesn't get the shell's PATH (no ~/.bun/bin), so the usual
/// install places are tried first; on none, the bare name (PATH) still works from a terminal.
fn bun() -> PathBuf {
    let exe = if cfg!(windows) { "bun.exe" } else { "bun" };
    let home = dirs::home_dir().unwrap_or_default();
    let installed = std::env::var_os("BUN_INSTALL").map(|d| PathBuf::from(d).join("bin").join(exe));
    installed
        .into_iter()
        .chain([
            home.join(".bun/bin").join(exe),
            PathBuf::from("/opt/homebrew/bin").join(exe),
            PathBuf::from("/usr/local/bin").join(exe),
        ])
        .find(|p| p.is_file())
        .unwrap_or_else(|| PathBuf::from(exe))
}

/// A running engine: where it is and the credential it accepts. Dropping it stops the server.
pub struct Engine {
    pub url: String,
    pub credential: Credential,
    /// Held only so dropping the Engine kills the server (kill_on_drop).
    _child: Option<Child>,
}

#[derive(Debug)]
pub enum EngineError {
    Spawn(std::io::Error),
    NotReady,
    /// The server process ended before answering (a bad path, a taken port, a crash).
    Exited(std::process::ExitStatus),
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Spawn(e) => write!(f, "couldn't start the Zorel server: {e}"),
            Self::NotReady => write!(f, "the Zorel server didn't start in {} seconds", READY_WITHIN.as_secs()),
            Self::Exited(status) => write!(f, "the Zorel server stopped while starting ({status})"),
        }
    }
}

impl std::error::Error for EngineError {}

impl Engine {
    /// An engine someone else runs (`--engine <url> --token <t>`): attach, never stop it.
    pub fn attach(url: String, credential: Credential) -> Self {
        Self {
            url,
            credential,
            _child: None,
        }
    }

    /// Stops the server it started (quit, shell/quit.rs), with the agents and routines it runs. On Unix the server has
    /// its own process group (`start`), and the agents it started share it: SIGTERM goes to the group, then the child is
    /// dropped (kill_on_drop). Windows has no group signal, so the server alone is ended.
    pub fn stop(self) {
        #[cfg(unix)]
        if let Some(pid) = self._child.as_ref().and_then(Child::id) {
            // SAFETY: killpg only sends a signal. The group is the one `start` gave this server (its pid), and the child
            // isn't reaped yet (`id` is None once it is), so the number can't name a group of someone else.
            let _ = unsafe { libc::killpg(pid as libc::pid_t, libc::SIGTERM) };
        }
    }

    /// Starts the server and waits until it answers.
    pub async fn start(launch: Launch) -> Result<Self, EngineError> {
        let port = free_port().map_err(EngineError::Spawn)?;
        let token = crate::net::random_hex(32); // packages/contracts session.ts: SESSION_BYTES
        let mut cmd = tokio::process::Command::new(&launch.program);
        cmd.args(&launch.args)
            .env("PORT", port.to_string())
            .env("ZOREL_SESSION_STDIN", "1")
            .env("ZOREL_PARENT_PID", std::process::id().to_string())
            .stdin(Stdio::piped())
            .kill_on_drop(true);
        // Its own process group (Engine::stop signals the agents with it); the terminal's Ctrl-C no longer reaches it,
        // and the server still ends by itself when this app is gone (watchParent in apps/server).
        #[cfg(unix)]
        cmd.process_group(0);
        if let Some(home) = &launch.home {
            cmd.env("ZOREL_HOME", home);
        }
        for (key, value) in &launch.env {
            cmd.env(key, value);
        }
        if let Some(dir) = &launch.cwd {
            cmd.current_dir(dir);
        }
        let mut child = cmd.spawn().map_err(EngineError::Spawn)?;
        let mut stdin = child.stdin.take().expect("stdin is piped");
        stdin
            .write_all(format!("{token}\n").as_bytes())
            .await
            .map_err(EngineError::Spawn)?;
        drop(stdin); // the server reads one line and the pipe closes

        let mut engine = Self {
            url: format!("http://127.0.0.1:{port}"),
            credential: Credential::secret(token),
            _child: Some(child),
        };
        engine.wait_ready().await?;
        Ok(engine)
    }

    async fn wait_ready(&mut self) -> Result<(), EngineError> {
        let http = reqwest::Client::new();
        let started = Instant::now();
        while started.elapsed() < READY_WITHIN {
            if let Some(Ok(Some(status))) = self._child.as_mut().map(Child::try_wait) {
                return Err(EngineError::Exited(status));
            }
            // An API route answers (401 without the token) as soon as the server listens.
            if let Ok(r) = http.get(format!("{}/api/projects", self.url)).send().await
                && r.status() != reqwest::StatusCode::NOT_FOUND
            {
                return Ok(());
            }
            tokio::time::sleep(READY_EVERY).await;
        }
        Err(EngineError::NotReady)
    }
}

fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}
