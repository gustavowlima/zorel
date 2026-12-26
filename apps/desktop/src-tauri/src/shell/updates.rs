// The app's update (replaces Velopack, spec 036): tauri-plugin-updater reads a signed release feed. The feed's URL and the
// public key that verifies the packages are compiled in (ZOREL_UPDATE_URL and ZOREL_UPDATE_PUBKEY at build time, set by
// the packaging job); a build without them never checks, and an installed one says "noFeed" (the person gets the new
// version from the site). A dev build says "unsupported". The feed is checked at start and every 6 hours; a newer release
// downloads by itself and waits in memory, the page is told ("zorel:update", its detail the version, or null when the
// download failed), and it is installed only when the person presses Restart (`update_install`).
use std::{
    sync::{
        Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

use tauri::{AppHandle, Manager, Url};
use tauri_plugin_updater::{Update, UpdaterExt};

/// The release feed (a static JSON file or a server answering the updater's request). Unset, the app never checks.
const FEED: Option<&str> = option_env!("ZOREL_UPDATE_URL");
/// The minisign public key (the text of the .pub file, as the updater takes it) that the packages must be signed for.
const PUBKEY: Option<&str> = option_env!("ZOREL_UPDATE_PUBKEY");
/// The feed is checked at start and then this often.
const CHECK_EVERY: Duration = Duration::from_secs(6 * 60 * 60);

/// What a check the person asked for said (About › Check for updates).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Answer {
    Latest,
    Found,
    Failed,
    Unsupported,
    NoFeed,
}

impl Answer {
    /// The word the page reads.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Latest => "latest",
            Self::Found => "found",
            Self::Failed => "failed",
            Self::Unsupported => "unsupported",
            Self::NoFeed => "noFeed",
        }
    }
}

/// The feed and key when both are set and the URL is a web address; otherwise None.
pub fn feed(url: Option<&str>, key: Option<&str>) -> Option<(Url, String)> {
    let url: Url = url?.trim().parse().ok()?;
    let key = key?.trim();
    (matches!(url.scheme(), "https" | "http") && !key.is_empty()).then(|| (url, key.to_string()))
}

/// The answer when there is no feed to ask: a dev build is not an install that updates; a release without a feed can never
/// update itself.
pub fn answer_without_feed(dev_build: bool) -> Answer {
    if dev_build { Answer::Unsupported } else { Answer::NoFeed }
}

/// The release already downloaded and verified, waiting for `update_install`.
// shortcut: it lives in memory, so leaving without Restart downloads it again next time; keep it on disk if that weighs.
#[derive(Default)]
pub struct Ready {
    release: Mutex<Option<(Update, Vec<u8>)>>,
    downloading: AtomicBool,
}

impl Ready {
    fn release(&self) -> MutexGuard<'_, Option<(Update, Vec<u8>)>> {
        self.release.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn version(&self) -> Option<String> {
        self.release().as_ref().map(|(update, _)| update.version.clone())
    }
}

/// What the page is told: the version that is ready, or null when it didn't arrive.
fn told_script(version: Option<&str>) -> String {
    let detail = serde_json::json!(version);
    format!("window.dispatchEvent(new CustomEvent('zorel:update',{{detail:{detail}}}))")
}

fn tell(app: &AppHandle, version: Option<&str>) {
    if let Some(window) = app.get_webview_window(super::MAIN) {
        let _ = window.eval(told_script(version));
    }
}

/// Downloads `update` behind, unless it is here already or on its way.
fn fetch(app: &AppHandle, update: Update) {
    let ready = app.state::<Ready>();
    if ready.version().as_deref() == Some(&update.version) {
        return tell(app, Some(&update.version));
    }
    if ready.downloading.swap(true, Ordering::SeqCst) {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let version = update.version.clone();
        let bytes = update.download(|_, _| {}, || {}).await;
        let ready = app.state::<Ready>();
        ready.downloading.store(false, Ordering::SeqCst);
        match bytes {
            Ok(bytes) => {
                *ready.release() = Some((update, bytes));
                tell(&app, Some(&version));
            }
            Err(e) => {
                eprintln!("update: {e}");
                tell(&app, None);
            }
        }
    });
}

async fn check(app: &AppHandle) -> Answer {
    let Some((url, key)) = feed(FEED, PUBKEY) else {
        return answer_without_feed(cfg!(debug_assertions));
    };
    let before_exit = app.clone();
    let updater = app
        .updater_builder()
        // Windows: the installer ends this process with no exit event, so the engine is stopped here.
        .on_before_exit(move || {
            before_exit.state::<crate::engine::Engine>().stop();
            before_exit.cleanup_before_exit();
        })
        .endpoints(vec![url])
        .and_then(|b| b.pubkey(key).build());
    let checked = match updater {
        Ok(updater) => updater.check().await,
        Err(e) => {
            eprintln!("update: {e}");
            return Answer::Failed;
        }
    };
    match checked {
        Ok(Some(update)) => {
            fetch(app, update);
            Answer::Found
        }
        Ok(None) => Answer::Latest,
        Err(e) => {
            eprintln!("update: {e}");
            Answer::Failed
        }
    }
}

/// "latest" | "found" | "failed" | "unsupported" | "noFeed". With `ask` false nothing is fetched: "unsupported" or
/// "noFeed" when this build can't update itself, "ready" when there is a feed to ask.
#[tauri::command]
pub async fn check_updates(app: AppHandle, ask: Option<bool>) -> Result<String, String> {
    if ask == Some(false) {
        return Ok(match feed(FEED, PUBKEY) {
            Some(_) => "ready",
            None => answer_without_feed(cfg!(debug_assertions)).as_str(),
        }
        .to_string());
    }
    Ok(check(&app).await.as_str().to_string())
}

/// The version downloaded and waiting for a restart, for a page that opened after it arrived.
#[tauri::command]
pub fn update_ready(app: AppHandle) -> Option<String> {
    app.state::<Ready>().version()
}

/// Installs the release that is ready and opens Zorel again. If it can't be installed it stays ready, to try again.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let (update, bytes) = app.state::<Ready>().release().take().ok_or("no update is ready")?;
    let (installed, update, bytes) =
        tauri::async_runtime::spawn_blocking(move || (update.install(&bytes), update, bytes))
            .await
            .map_err(|e| format!("update: {e}"))?;
    if let Err(e) = installed {
        *app.state::<Ready>().release() = Some((update, bytes));
        return Err(format!("update: {e}"));
    }
    app.request_restart(); // not `restart`: it could skip the exit event that stops the engine (os.rs quit_now)
    Ok(())
}

/// Checks at start and every 6 hours, when the build has a feed.
pub fn install(app: &AppHandle) {
    if feed(FEED, PUBKEY).is_none() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            check(&app).await;
            tokio::time::sleep(CHECK_EVERY).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::{Answer, answer_without_feed, feed, told_script};

    #[test]
    fn a_feed_needs_a_web_address_and_a_key() {
        assert!(feed(Some("https://updates.example/latest.json"), Some("KEY")).is_some());
        assert_eq!(feed(None, Some("KEY")), None);
        assert_eq!(feed(Some("https://updates.example/latest.json"), None), None);
        assert_eq!(feed(Some("https://updates.example/latest.json"), Some("  ")), None);
        assert_eq!(feed(Some("file:///etc/passwd"), Some("KEY")), None);
        assert_eq!(feed(Some("not a url"), Some("KEY")), None);
    }

    #[test]
    fn without_a_feed_a_dev_build_is_unsupported_and_a_release_has_no_feed() {
        assert_eq!(answer_without_feed(true), Answer::Unsupported);
        assert_eq!(answer_without_feed(false), Answer::NoFeed);
    }

    #[test]
    fn the_page_reads_these_words() {
        let words: Vec<_> = [
            Answer::Latest,
            Answer::Found,
            Answer::Failed,
            Answer::Unsupported,
            Answer::NoFeed,
        ]
        .map(Answer::as_str)
        .into();
        assert_eq!(words, ["latest", "found", "failed", "unsupported", "noFeed"]);
    }

    #[test]
    fn the_page_is_told_the_version_or_that_it_did_not_arrive() {
        assert_eq!(
            told_script(Some("0.8.3")),
            "window.dispatchEvent(new CustomEvent('zorel:update',{detail:\"0.8.3\"}))"
        );
        assert!(told_script(None).contains("detail:null"));
    }
}
