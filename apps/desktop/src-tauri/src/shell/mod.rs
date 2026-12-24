// What the desktop does around the window, the Tauri side of apps/desktop/src/shell (spec 036, phase 3, OS slice): the tray,
// the menus, notifications, opening at login, keeping the computer awake, one Zorel at a time, zorel:// links and the
// update. Pure decisions and builders sit in small functions with tests; the calls that touch the system sit behind
// functions the tests never call (tests never write the person's files).
use tauri::{AppHandle, Manager};

pub mod app_icons;
pub mod awake;
pub mod labels;
pub mod login_item;
pub mod menus;
pub mod notify;
pub mod quit;
pub mod tray;
pub mod updates;
pub mod url_scheme;

/// Started at login: the window opens hidden, so the engine's notifications still come.
pub const HIDDEN: &str = "--hidden";
/// The window's label (tauri.conf.json's only window).
pub const MAIN: &str = "main";

/// Brings the main window forward (a second launch, the tray, the Dock).
pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Whether this launch was asked to start without a window.
pub fn starts_hidden(args: impl Iterator<Item = String>) -> bool {
    let mut args = args;
    args.any(|a| a == HIDDEN)
}

/// Everything `setup` starts; a part that fails is logged and the app still opens.
pub fn start(app: &mut tauri::App) {
    let handle = app.handle().clone();
    if !starts_hidden(std::env::args().skip(1)) {
        show_window(&handle);
    }
    for (name, done) in [
        ("menus", menus::install(&handle)),
        ("tray", tray::install(&handle)),
        ("links", url_scheme::install(&handle)),
    ] {
        if let Err(e) = done {
            eprintln!("shell: {name}: {e}");
        }
    }
    awake::install(&handle);
    updates::install(&handle);
}

#[cfg(test)]
mod tests {
    use super::starts_hidden;

    #[test]
    fn hidden_is_an_argument_among_others() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>().into_iter();
        assert!(starts_hidden(args(&["zorel://pair", "--hidden"])));
        assert!(!starts_hidden(args(&["--hide"])));
    }
}
