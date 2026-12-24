// The app's update (replaces Velopack, spec 036): tauri-plugin-updater reads a signed release feed. The feed's URL and the
// public key that verifies the packages are compiled in (ZOREL_UPDATE_URL and ZOREL_UPDATE_PUBKEY at build time, set by
// the packaging job); a build without them never checks, and an installed one says "noFeed" (the person gets the new
// version from the site). A dev build says "unsupported". The feed is checked at start and every 6 hours; a newer
// release is announced to the page ("zorel://update", payload: the version) and installed when the page calls
// `update_install` (which waits for nothing: the page waits for running turns first, as the GPUI app did), then Zorel restarts.
use std::{sync::Mutex, time::Duration};

use tauri::{AppHandle, Emitter, Manager, Url};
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

/// The release found by the last check, waiting for `update_install`.
#[derive(Default)]
pub struct Found(Mutex<Option<Update>>);

async fn check(app: &AppHandle) -> Answer {
    let Some((url, key)) = feed(FEED, PUBKEY) else {
        return answer_without_feed(cfg!(debug_assertions));
    };
    let updater = app
        .updater_builder()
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
            let _ = app.emit("zorel://update", update.version.clone());
            *app.state::<Found>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(update);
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

/// Downloads the release the last check found, installs it and restarts Zorel.
#[tauri::command]
pub async fn update_install(app: AppHandle) -> Result<(), String> {
    let update = app
        .state::<Found>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .take()
        .ok_or("no update was found")?;
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| format!("update: {e}"))?;
    app.restart()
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
    use super::{Answer, answer_without_feed, feed};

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
}
