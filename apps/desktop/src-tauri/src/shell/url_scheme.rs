// The `zorel://` links (an invite or a phone pairing: `zorel://pair?url=…&code=…&fp=…`). A click opens Zorel with "Add a
// server…" filled in; it never connects by itself: the person reads the server and presses Connect. The scheme is
// registered per system by tauri-plugin-deep-link: the macOS bundle names it (tauri.conf.json `plugins.deep-link`);
// Windows (the HKCU registry key) and Linux (a .desktop entry and xdg-mime) are written at run time, only by a packaged
// build: a dev build never takes the scheme. A second launch started by a link hands it to the first
// (tauri-plugin-single-instance with its `deep-link` feature), and both arrive in `on_open_url`.
// The page asks for the link with `link_take` (at start and when "zorel://link" is emitted): a link that arrives before
// the page listens waits here.
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

/// The scheme, as a link starts with it.
pub const SCHEME: &str = "zorel://";
/// The most of a link kept: an invite is under 200 bytes; anything longer is not ours.
const LIMIT: usize = 2048;

/// The link waiting for the page.
#[derive(Default)]
pub struct Pending(Mutex<Option<String>>);

/// The first zorel:// link among `args`, in any letter case, and short enough to be ours.
pub fn link_in(args: impl Iterator<Item = String>) -> Option<String> {
    args.into_iter().find(|a| {
        a.len() <= LIMIT
            && !a.contains(['\r', '\n'])
            && a.get(..SCHEME.len()).is_some_and(|s| s.eq_ignore_ascii_case(SCHEME))
    })
}

fn open_link(app: &AppHandle, link: String) {
    super::show_window(app);
    *app.state::<Pending>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(link);
    let _ = app.emit("zorel://link", ());
}

/// The link the page has not opened yet (cleared by the read).
#[tauri::command]
pub fn link_take(pending: tauri::State<'_, Pending>) -> Option<String> {
    pending.0.lock().unwrap_or_else(|e| e.into_inner()).take()
}

/// Listens for links, takes the one this launch started with, and registers the scheme for a packaged build.
pub fn install(app: &AppHandle) -> Result<(), String> {
    let deep = app.deep_link();
    let handle = app.clone();
    deep.on_open_url(move |event| {
        if let Some(link) = link_in(event.urls().into_iter().map(|u| u.to_string())) {
            open_link(&handle, link);
        }
    });
    if let Some(link) = deep
        .get_current()
        .map_err(|e| e.to_string())?
        .and_then(|urls| link_in(urls.into_iter().map(|u| u.to_string())))
    {
        open_link(app, link);
    }
    #[cfg(any(windows, target_os = "linux"))]
    if !cfg!(debug_assertions) {
        deep.register_all().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::link_in;

    fn args(a: &[&str]) -> std::vec::IntoIter<String> {
        a.iter().map(|s| s.to_string()).collect::<Vec<_>>().into_iter()
    }

    #[test]
    fn a_link_argument_is_found_among_the_others() {
        assert_eq!(
            link_in(args(&["--hidden", "ZOREL://pair?code=x"])).as_deref(),
            Some("ZOREL://pair?code=x")
        );
        assert_eq!(link_in(args(&["--engine", "http://x"])), None);
        assert_eq!(link_in(args(&["zorel:"])), None);
    }

    #[test]
    fn a_link_with_a_line_break_or_too_long_is_not_ours() {
        assert_eq!(link_in(args(&["zorel://x\nshow"])), None);
        assert_eq!(link_in(args(&[&format!("zorel://{}", "a".repeat(3000))])), None);
    }
}
