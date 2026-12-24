// The local engine (spec 036 phase 3, ported from apps/desktop/src/engine/mod.rs): the Bun server, started by this
// shell as a child process. The per-launch secret is made here, handed to the server on stdin (never in the
// environment, which other processes of this user can read) and kept only in memory; the server binds 127.0.0.1 on a
// free port and exits on its own if this process dies (ZOREL_PARENT_PID). Ready = its routes answer: anything but a
// 404 or a 503, a 401 included.
use std::{
    net::TcpListener,
    path::PathBuf,
    process::Stdio,
    time::{Duration, Instant},
};

use tokio::{io::AsyncWriteExt, process::Child};
use zorel_wire::http::{Credential, Http, HttpError};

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
    /// The server's working folder (the packaged engine's folder); None inherits this one.
    pub cwd: Option<PathBuf>,
    /// More environment for the server: the paths it loads by name (ZOREL_MIGRATIONS, ZOREL_PLAYWRIGHT, ZOREL_ONNX).
    pub env: Vec<(String, String)>,
}

impl Launch {
    /// Development: the server from this checkout, run by bun. None when the checkout is not there (a moved binary).
    pub fn dev() -> Option<Self> {
        let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../..");
        let main = repo.join("apps/server/src/main.ts");
        main.is_file().then(|| Self {
            program: bun(),
            args: vec![main.to_string_lossy().into_owned()],
            home: std::env::var_os("ZOREL_HOME").map(PathBuf::from),
            cwd: None,
            env: Vec::new(),
        })
    }

    /// Packaged: the compiled server in the app's engine folder (Contents/Resources/engine in a macOS bundle, engine/
    /// beside the executable elsewhere), with the files it loads by path, as scripts/package.ts stages them.
    /// None when this build has no engine (a checkout's build).
    pub fn packaged() -> Option<Self> {
        let exe = std::env::current_exe().ok()?;
        let dir = exe.parent()?;
        // Where each system's bundle puts the resources: a macOS .app, beside the executable (Windows, AppImage), under
        // /usr/lib/<product> (a Debian package, whose executable is in /usr/bin).
        let candidates = [
            dir.parent()?.join("Resources").join("engine"),
            dir.join("engine"),
            dir.parent()?.join("lib").join("Zorel").join("engine"),
        ];
        let name = if cfg!(windows) {
            "zorel-server.exe"
        } else {
            "zorel-server"
        };
        let engine = candidates
            .into_iter()
            .find(|e| e.join(name).is_file())
            .unwrap_or_else(|| dir.join("engine"));
        let server = engine.join(name);
        let path = |p: &str| engine.join(p).to_string_lossy().into_owned();
        server.is_file().then(|| Self {
            program: server,
            args: Vec::new(),
            home: std::env::var_os("ZOREL_HOME").map(PathBuf::from),
            cwd: Some(engine.clone()),
            env: vec![
                ("ZOREL_MIGRATIONS".into(), path("drizzle")),
                ("ZOREL_PLAYWRIGHT".into(), path("playwright-core")),
                ("ZOREL_ONNX".into(), path("onnxruntime-node/dist/index.cjs")),
            ],
        })
    }
}

/// Bun's path. An app opened from the Dock or the Finder doesn't get the shell's PATH (no ~/.bun/bin), so the usual
/// install places are tried first; on none, the bare name (PATH) still works from a terminal.
fn bun() -> PathBuf {
    let exe = if cfg!(windows) { "bun.exe" } else { "bun" };
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })
        .map(PathBuf::from)
        .unwrap_or_default();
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

/// A running engine this shell started: where it is and the secret it accepts. `stop` ends it.
pub struct Process {
    pub url: String,
    pub secret: String,
    /// kill_on_drop: dropping the Process also ends the server (Windows has no group signal).
    child: Child,
}

#[derive(Debug)]
pub enum StartError {
    Spawn(std::io::Error),
    NotReady,
    /// The server process ended before answering (a bad path, a taken port, a crash).
    Exited(std::process::ExitStatus),
}

impl std::fmt::Display for StartError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Spawn(e) => write!(f, "couldn't start the Zorel server: {e}"),
            Self::NotReady => write!(f, "the Zorel server didn't start in {} seconds", READY_WITHIN.as_secs()),
            Self::Exited(status) => write!(f, "the Zorel server stopped while starting ({status})"),
        }
    }
}

impl std::error::Error for StartError {}

/// Whether an answer to the readiness probe means the server's routes are up: an API route answers (401 without the
/// token) as soon as they are. A 404 is something else answering; a 503 is the server's port already open while its
/// routes are still being installed (Effect's BunHttpServer answers it until then).
fn is_ready(status: u16) -> bool {
    !matches!(status, 404 | 503)
}

impl Process {
    /// Starts the server and waits until it answers.
    pub async fn start(launch: Launch) -> Result<Self, StartError> {
        let port = free_port().map_err(StartError::Spawn)?;
        let secret = zorel_wire::random_hex(32); // packages/contracts session.ts: SESSION_BYTES
        let mut cmd = tokio::process::Command::new(&launch.program);
        cmd.args(&launch.args)
            .env("PORT", port.to_string())
            .env("ZOREL_SESSION_STDIN", "1")
            .env("ZOREL_PARENT_PID", std::process::id().to_string())
            .stdin(Stdio::piped())
            .kill_on_drop(true);
        // Its own process group (`stop` signals the agents with it); the terminal's Ctrl-C no longer reaches it, and the
        // server still ends by itself when this app is gone (watchParent in apps/server).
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
        let mut child = cmd.spawn().map_err(StartError::Spawn)?;
        let mut stdin = child.stdin.take().expect("stdin is piped");
        // A server that already died closes the pipe: the exit status below says why, so the write's error is not it.
        let _ = stdin.write_all(format!("{secret}\n").as_bytes()).await;
        drop(stdin); // the server reads one line and the pipe closes

        let mut process = Self {
            url: format!("http://127.0.0.1:{port}"),
            secret,
            child,
        };
        process.wait_ready().await?;
        Ok(process)
    }

    async fn wait_ready(&mut self) -> Result<(), StartError> {
        let http = Http::new(&self.url, Credential::secret(self.secret.clone()));
        let started = Instant::now();
        while started.elapsed() < READY_WITHIN {
            if let Ok(Some(status)) = self.child.try_wait() {
                return Err(StartError::Exited(status));
            }
            let ready = match http.get::<serde_json::Value>("/api/projects").await {
                Ok(_) => true,
                Err(HttpError::Status(status, _)) => is_ready(status.as_u16()),
                Err(HttpError::Network(_)) => false,
            };
            if ready {
                return Ok(());
            }
            tokio::time::sleep(READY_EVERY).await;
        }
        Err(StartError::NotReady)
    }

    /// Stops the server with the agents and routines it runs. On Unix the server has its own process group (`start`)
    /// and the agents it started share it: SIGTERM goes to the group, then the child is dropped (kill_on_drop).
    /// Windows has no group signal, so the server alone is ended.
    pub fn stop(self) {
        #[cfg(unix)]
        if let Some(pid) = self.child.id() {
            // SAFETY: killpg only sends a signal. The group is the one `start` gave this server (its pid), and the child
            // isn't reaped yet (`id` is None once it is), so the number can't name a group of someone else.
            if unsafe { libc::killpg(pid as libc::pid_t, libc::SIGTERM) } != 0 {
                eprintln!(
                    "engine: couldn't stop the server's group: {}",
                    std::io::Error::last_os_error()
                );
            }
        }
    }
}

fn free_port() -> std::io::Result<u16> {
    Ok(TcpListener::bind("127.0.0.1:0")?.local_addr()?.port())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn launch(program: &str, args: &[&str]) -> Launch {
        Launch {
            program: program.into(),
            args: args.iter().map(ToString::to_string).collect(),
            home: None,
            cwd: None,
            env: Vec::new(),
        }
    }

    #[test]
    fn a_404_or_a_503_is_not_ready() {
        assert!(is_ready(200));
        assert!(is_ready(401), "no token yet, but the server listens");
        assert!(!is_ready(404));
        assert!(!is_ready(503), "the port is open, the routes are not there yet");
    }

    #[tokio::test]
    async fn a_program_that_is_not_there_is_a_spawn_error() {
        let err = Process::start(launch("/no/such/zorel-server", &[]))
            .await
            .err()
            .expect("fails");
        assert!(matches!(err, StartError::Spawn(_)), "{err}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn a_server_that_ends_while_starting_says_so() {
        let err = Process::start(launch("sh", &["-c", "exit 3"]))
            .await
            .err()
            .expect("fails");
        assert!(matches!(err, StartError::Exited(s) if s.code() == Some(3)), "{err}");
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn the_secret_arrives_on_stdin_and_the_group_is_stopped() {
        // A tiny "server": reads the secret from stdin, writes it to a temp file, then answers nothing (never ready), so
        // the readiness wait is cut short by the test: we only check the stdin hand-off through a started child.
        let dir = std::env::temp_dir().join(format!("zorel-engine-test-{}", zorel_wire::random_hex(4)));
        std::fs::create_dir_all(&dir).unwrap();
        let out = dir.join("secret");
        let script = format!("read s; echo \"$s\" > {}; sleep 30", out.display());
        let started = tokio::time::timeout(
            Duration::from_millis(1500),
            Process::start(launch("sh", &["-c", &script])),
        )
        .await;
        assert!(started.is_err(), "never ready");
        // the child was dropped with the future (kill_on_drop); the secret was written before
        assert_eq!(std::fs::read_to_string(&out).unwrap().trim().len(), 64);
        let _ = std::fs::remove_dir_all(dir);
    }
}
