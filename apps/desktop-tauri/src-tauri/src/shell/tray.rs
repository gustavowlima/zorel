// The tray icon (spec 019 T041), as the GPUI app has it: Windows and Linux only (macOS keeps Zorel in the Dock, where the
// unread count is the Dock badge instead). "Open Zorel" and a click bring the window back (closing it never quits: the
// engine keeps working); Quit quits. The page tells the shell how many chats wait for the person (`unread_set`): the
// tooltip and the first menu line carry the count.
use std::sync::Mutex;

use tauri::{
    AppHandle, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent},
};

use super::labels::{Labels, current};

/// The tray's pieces that change with the count.
#[derive(Default)]
pub struct TrayState(Mutex<Option<(TrayIcon, MenuItem<tauri::Wry>)>>);

/// A label with the unread count after it: "Open Zorel (3)"; the bare label when nothing waits.
pub fn with_unread(label: &str, unread: u32) -> String {
    if unread == 0 {
        label.to_string()
    } else {
        format!("{label} ({unread})")
    }
}

fn build(app: &AppHandle, l: &Labels) -> Result<(TrayIcon, MenuItem<tauri::Wry>), String> {
    let open = MenuItem::with_id(app, "open", l.open, true, None::<&str>).map_err(|e| e.to_string())?;
    let sep = PredefinedMenuItem::separator(app).map_err(|e| e.to_string())?;
    let quit = MenuItem::with_id(app, "quit", l.quit, true, None::<&str>).map_err(|e| e.to_string())?;
    let menu = Menu::with_items(app, &[&open, &sep, &quit]).map_err(|e| e.to_string())?;
    let icon = app.default_window_icon().cloned().ok_or("no app icon")?;
    let tray = TrayIconBuilder::with_id("main")
        .icon(icon)
        .tooltip("Zorel")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => super::show_window(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                super::show_window(tray.app_handle());
            }
        })
        .build(app)
        .map_err(|e| e.to_string())?;
    Ok((tray, open))
}

/// Builds the tray (Windows and Linux).
pub fn install(app: &AppHandle) -> Result<(), String> {
    if cfg!(target_os = "macos") {
        return Ok(());
    }
    *app.state::<TrayState>().0.lock().unwrap_or_else(|e| e.into_inner()) = Some(build(app, current())?);
    Ok(())
}

/// How many chats wait for the person: the tray's tooltip and first line, and the badge where the system has one.
#[tauri::command]
pub fn unread_set(app: AppHandle, count: u32) -> Result<(), String> {
    if let Some((tray, open)) = app
        .state::<TrayState>()
        .0
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .as_ref()
    {
        let _ = tray.set_tooltip(Some(with_unread("Zorel", count)));
        let _ = open.set_text(with_unread(current().open, count));
    }
    // The badge: the Dock on macOS (and the launcher on some Linux desktops); Windows has none through this call.
    if let Some(window) = app.get_webview_window(super::MAIN) {
        let _ = window.set_badge_count((count > 0).then_some(i64::from(count)));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::with_unread;

    #[test]
    fn the_count_follows_the_label_only_when_something_waits() {
        assert_eq!(with_unread("Open Zorel", 0), "Open Zorel");
        assert_eq!(with_unread("Open Zorel", 3), "Open Zorel (3)");
    }
}
