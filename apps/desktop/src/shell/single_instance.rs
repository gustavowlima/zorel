// One Zorel at a time (spec 022, US4 scenario 2): the first launch holds the lock and listens; a second launch wakes the
// first, which brings its window forward (app.rs `show_window`), and leaves. A second launch started by a zorel:// link
// (Windows, Linux: url_scheme.rs) hands the link over instead, and the first opens it (app.rs `open_link`). The lock is single-instance's (a file in
// the temp folder on macOS, an abstract socket on Linux, a named mutex on Windows). The wake-up is a local socket: a
// Unix socket in the person's runtime folder (or the temp folder), or the named pipe \\.\pipe\dev.zorel.desktop.
use std::{path::Path, sync::OnceLock, time::Duration};

use gpui_kit::App;
use tokio::{
    io::{AsyncBufReadExt, AsyncRead, AsyncReadExt, BufReader},
    sync::mpsc::UnboundedSender,
};

const NAME: &str = "dev.zorel.desktop";
/// What a second launch sends: one line, "show" or "open <zorel:// link>".
const WAKE: &str = "show";
const OPEN: &str = "open ";
/// The most a listener reads of a wake-up: an invite link is under 200 bytes; anything longer is not ours.
const LIMIT: u64 = 2048;

/// What a second launch asked for.
#[derive(Debug, PartialEq, Eq)]
pub enum Wake {
    Show,
    /// A zorel:// link to open (app.rs `open_link`).
    Open(String),
}

pub type Waker = UnboundedSender<Wake>;
/// A second launch may come while the first is still binding its socket: it tries again for about a second.
const WAKE_TRIES: u32 = 10;
const WAKE_EVERY: Duration = Duration::from_millis(100);

/// Takes the lock for this run. True: this is the only Zorel, and it keeps the lock until it exits. False: one is open.
pub fn claim() -> bool {
    static LOCK: OnceLock<Option<single_instance::SingleInstance>> = OnceLock::new();
    LOCK.get_or_init(|| single_instance::SingleInstance::new(&lock_name()).ok())
        .as_ref()
        .is_none_or(|lock| lock.is_single())
}

/// The lock's name: on macOS a file, so an absolute path in the temp folder (not the folder the app started from).
fn lock_name() -> String {
    if cfg!(target_os = "macos") {
        std::env::temp_dir().join(NAME).to_string_lossy().into_owned()
    } else {
        NAME.to_string()
    }
}

/// Where the first Zorel listens: a socket file in `folder` (Unix) or the named pipe (Windows).
pub fn endpoint_in(folder: &Path, windows: bool) -> String {
    if windows {
        format!(r"\\.\pipe\{NAME}")
    } else {
        folder.join(format!("{NAME}.sock")).to_string_lossy().into_owned()
    }
}

/// The person's runtime folder (Linux: $XDG_RUNTIME_DIR, private to them), else the temp folder.
fn endpoint() -> String {
    let folder = dirs::runtime_dir().unwrap_or_else(std::env::temp_dir);
    endpoint_in(&folder, cfg!(windows))
}

/// The line a second launch sends: the link it was started with, or "show".
fn line_of(link: Option<&str>) -> String {
    match link {
        Some(link) => format!("{OPEN}{}\n", link.replace(['\r', '\n'], "")),
        None => format!("{WAKE}\n"),
    }
}

/// A second launch: asks the first Zorel to show its window (and open `link`). False when none answered (it may have
/// just closed).
pub fn wake_first(link: Option<&str>) -> bool {
    let endpoint = endpoint();
    let line = line_of(link);
    (0..WAKE_TRIES).any(|attempt| {
        if attempt > 0 {
            std::thread::sleep(WAKE_EVERY);
        }
        send(&endpoint, &line).is_ok()
    })
}

#[cfg(unix)]
fn send(endpoint: &str, line: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut stream = std::os::unix::net::UnixStream::connect(endpoint)?;
    stream.set_write_timeout(Some(Duration::from_secs(1)))?;
    stream.write_all(line.as_bytes())
}

#[cfg(windows)]
fn send(endpoint: &str, line: &str) -> std::io::Result<()> {
    use std::io::Write;
    std::fs::OpenOptions::new()
        .write(true)
        .open(endpoint)?
        .write_all(line.as_bytes())
}

/// The channel the wake-ups and the links arrive on: second launches (`listen`), the system's own link opens (macOS,
/// app.rs) and this launch's own link argument all send to it, and `listen` handles them in order.
pub fn channel() -> (Waker, tokio::sync::mpsc::UnboundedReceiver<Wake>) {
    tokio::sync::mpsc::unbounded_channel()
}

/// Listens for second launches (once the app runs): a wake-up brings the window forward, a link opens in it.
pub fn listen(wake: Waker, mut woken: tokio::sync::mpsc::UnboundedReceiver<Wake>, cx: &mut App) {
    crate::runtime::spawn(serve(endpoint(), wake));
    cx.spawn(async move |cx| {
        while let Some(w) = woken.recv().await {
            match w {
                Wake::Show => cx.update(crate::app::show_window),
                Wake::Open(link) => cx.update(|cx| crate::app::open_link(link, cx)),
            }
        }
    })
    .detach();
}

#[cfg(unix)]
async fn serve(endpoint: String, wake: Waker) {
    // The lock is ours, so a socket file left behind by a crash is stale.
    let _ = std::fs::remove_file(&endpoint);
    let listener = match tokio::net::UnixListener::bind(&endpoint) {
        Ok(listener) => listener,
        Err(e) => {
            eprintln!("single instance: can't listen on {endpoint}: {e}");
            return;
        }
    };
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                let wake = wake.clone();
                crate::runtime::spawn(async move {
                    if let Some(w) = read_wake(stream).await {
                        let _ = wake.send(w);
                    }
                });
            }
            Err(e) => {
                eprintln!("single instance: {e}");
                return;
            }
        }
    }
}

#[cfg(windows)]
async fn serve(endpoint: String, wake: Waker) {
    use tokio::net::windows::named_pipe::ServerOptions;
    // `first_pipe_instance` makes this the only server of the pipe, as the lock makes this the only Zorel.
    let mut server = match ServerOptions::new().first_pipe_instance(true).create(&endpoint) {
        Ok(server) => server,
        Err(e) => {
            eprintln!("single instance: can't listen on {endpoint}: {e}");
            return;
        }
    };
    loop {
        if let Err(e) = server.connect().await {
            eprintln!("single instance: {e}");
            return;
        }
        let connected = server;
        server = match ServerOptions::new().create(&endpoint) {
            Ok(next) => next,
            Err(e) => {
                eprintln!("single instance: {e}");
                return;
            }
        };
        let wake = wake.clone();
        crate::runtime::spawn(async move {
            if let Some(w) = read_wake(connected).await {
                let _ = wake.send(w);
            }
        });
    }
}

/// Reads one line (at most `LIMIT` bytes) from a second launch: what it asks, when it is ours.
async fn read_wake<R: AsyncRead + Unpin>(stream: R) -> Option<Wake> {
    let mut line = String::new();
    BufReader::new(stream.take(LIMIT)).read_line(&mut line).await.ok()?;
    wake_of(&line)
}

/// What a line from a second launch asks: "show", or "open " and a zorel:// link. Anything else is not ours.
fn wake_of(line: &str) -> Option<Wake> {
    let line = line.trim();
    if line == WAKE {
        return Some(Wake::Show);
    }
    let link = line.strip_prefix(OPEN)?;
    crate::shell::url_scheme::link_in(std::iter::once(link.to_string())).map(Wake::Open)
}

#[cfg(test)]
mod tests {
    use std::{path::Path, time::Duration};

    use super::{Wake, endpoint_in, line_of, wake_of};

    #[test]
    fn the_windows_endpoint_is_the_named_pipe() {
        assert_eq!(endpoint_in(Path::new("/tmp"), true), r"\\.\pipe\dev.zorel.desktop");
    }

    #[test]
    fn the_unix_endpoint_is_a_socket_in_the_folder() {
        assert_eq!(
            endpoint_in(Path::new("/run/user/501"), false),
            "/run/user/501/dev.zorel.desktop.sock"
        );
    }

    #[test]
    fn a_socket_path_in_the_macos_temp_folder_fits_the_kernel_limit() {
        let temp = Path::new("/var/folders/3x/abcdefghijklmnopqrstuvwxyz0/T");
        assert!(
            endpoint_in(temp, false).len() < 104,
            "sun_path holds 104 bytes on macOS"
        );
    }

    #[test]
    fn only_the_show_line_is_a_wake_up() {
        assert_eq!(wake_of("show\n"), Some(Wake::Show));
        assert_eq!(wake_of(""), None);
        assert_eq!(wake_of("shut\n"), None);
    }

    #[test]
    fn a_link_crosses_to_the_first_launch_on_one_line() {
        let link = "zorel://pair?url=https%3A%2F%2Fa.example&code=ABCD-EFGH-JKMN";
        assert_eq!(wake_of(&line_of(Some(link))), Some(Wake::Open(link.into())));
        assert_eq!(wake_of(&line_of(None)), Some(Wake::Show));
        assert_eq!(wake_of("open https://elsewhere.example\n"), None, "only zorel:// links");
        assert_eq!(
            line_of(Some("zorel://x\nshow")).matches('\n').count(),
            1,
            "one line, whatever the link holds"
        );
    }

    // A real socket in a folder of the test's own: the person's Zorel listens on its endpoint, never this one.
    #[cfg(unix)]
    #[test]
    fn a_second_launch_wakes_the_first() {
        let folder = std::env::temp_dir().join(format!("zorel-wake-test-{}", std::process::id()));
        std::fs::create_dir_all(&folder).expect("a test folder");
        let endpoint = endpoint_in(&folder, false);
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("a runtime");
        let (wake, mut woken) = super::channel();
        crate::runtime::spawn(super::serve(endpoint.clone(), wake));
        let sent = (0..50).any(|_| {
            std::thread::sleep(Duration::from_millis(20));
            super::send(&endpoint, &line_of(Some("zorel://pair?code=x"))).is_ok()
        });
        assert!(sent, "the first instance listens");
        // The timeout is built inside the runtime: its timer needs the runtime's context.
        let woke = runtime.block_on(async { tokio::time::timeout(Duration::from_secs(5), woken.recv()).await });
        assert!(
            matches!(woke, Ok(Some(Wake::Open(ref l))) if l == "zorel://pair?code=x"),
            "the link reached the first instance"
        );
        let _ = std::fs::remove_dir_all(&folder);
    }
}
