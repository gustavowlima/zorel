// Spec 036 phase 3 (OS slice): the system's side of the app. Each command is called by `screens/settings/shell.ts` (and
// onboarding, agenda); the parts that are more than a call live in `shell/` (notifications, the update, the login item,
// keep-awake, the tray, the menus, zorel:// links, app icons), and main.rs registers their commands by their own paths
// (a re-export would not carry a command's hidden macro). What stays here: the small commands.

use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

use crate::shell::{awake::Awake, login_item};

#[tauri::command]
pub fn app_version(app: AppHandle) -> Result<String, String> {
    // tauri.conf.json's version, which the release job sets from the tag (Cargo.toml's stays 0.0.0).
    Ok(app.package_info().version.to_string())
}

#[tauri::command]
pub fn open_at_login_get() -> Result<bool, String> {
    Ok(login_item::enabled())
}

/// Returns the state the system ended up in (false when the system refused to turn it on).
#[tauri::command]
pub fn open_at_login_set(on: bool) -> Result<bool, String> {
    // A refusal is logged by the login item; the answer is what the system now holds, so the switch shows the truth.
    login_item::set(on);
    Ok(login_item::enabled())
}

#[tauri::command]
pub fn keep_awake_set(awake: State<'_, Awake>, on: bool) -> Result<(), String> {
    awake.set_wanted(on);
    Ok(())
}

/// Whether `url` is a web address the browser may open: http or https, with a host.
pub fn is_web_link(url: &str) -> bool {
    tauri::Url::parse(url.trim()).is_ok_and(|u| matches!(u.scheme(), "http" | "https") && u.host_str().is_some())
}

/// http and https only, checked here again.
#[tauri::command]
pub fn open_external(app: AppHandle, url: String) -> Result<(), String> {
    if !is_web_link(&url) {
        return Err("only web addresses open".into());
    }
    app.opener()
        .open_url(url.trim(), None::<&str>)
        .map_err(|e| format!("open: {e}"))
}

/// A native folder picker: the chosen path, or null when cancelled.
#[tauri::command]
pub async fn pick_folder() -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new().pick_folder().await;
    Ok(picked.map(|folder| folder.path().to_string_lossy().into_owned()))
}

/// Quits Zorel now (the engine this shell started goes down with it, main.rs). With `again`, Zorel opens again after: a
/// reset erases at the engine's next start. `request_restart`, not `restart`: on the main thread, where this runs, the
/// latter skips the exit event that stops the engine.
#[tauri::command]
pub fn quit_now(app: AppHandle, again: Option<bool>) {
    if again == Some(true) {
        app.request_restart();
    } else {
        app.exit(0);
    }
}

#[cfg(test)]
mod tests {
    use super::is_web_link;

    #[test]
    fn only_http_and_https_with_a_host_open() {
        assert!(is_web_link("https://example.com/a?b=1"));
        assert!(is_web_link(" http://localhost:3000 "));
        assert!(!is_web_link("file:///etc/passwd"));
        assert!(!is_web_link("javascript:alert(1)"));
        assert!(!is_web_link("zorel://pair?code=x"));
        assert!(!is_web_link("https://"));
        assert!(!is_web_link("example.com"));
    }
}
