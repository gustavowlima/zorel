// The app's menu (spec 019 T042), as the GPUI app has it: an app menu, not a browser menu. macOS gets Zorel (Settings,
// Services, hide, hide others, show all, quit), Chats (New chat), Edit (acting on the focused text field), and Window
// (minimize, zoom); Windows and Linux show no menu bar (the tray holds the rest). Quit asks nothing here: the "Quit
// Zorel?" question is not ported yet (see the report of the OS slice).
// The shortcuts of Settings (⌘,) and New chat (⌘N) belong to the menu, which swallows the key before the page sees it,
// so a click or the key runs the same thing: the page's own key handler (shell/frame.tsx) gets the key it expects.
// ponytail: that is a synthetic key event; an event the page listens for ("zorel://menu") is the clean road when the
// frame is touched again.
use tauri::{
    AppHandle, Manager,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
};

use super::labels::{Labels, current};

/// The menu items that act inside the page: (id, the key the page's handler reads with ⌘ held).
const PAGE_KEYS: &[(&str, &str)] = &[("settings", ","), ("new-chat", "n")];

/// The script that gives the page the key behind a menu item (⌘ on macOS, the only system with this menu).
pub fn key_script(id: &str) -> Option<String> {
    let (_, key) = PAGE_KEYS.iter().find(|(name, _)| *name == id)?;
    Some(format!(
        "window.dispatchEvent(new KeyboardEvent('keydown',{{key:'{key}',metaKey:true,bubbles:true,cancelable:true}}))"
    ))
}

type Failure = tauri::Error;

fn build(app: &AppHandle, l: &Labels) -> Result<Menu<tauri::Wry>, Failure> {
    let zorel = Submenu::with_items(
        app,
        l.app,
        true,
        &[
            &MenuItem::with_id(app, "settings", l.settings, true, Some("CmdOrCtrl+,"))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::services(app, Some(l.services))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::hide(app, Some(l.hide))?,
            &PredefinedMenuItem::hide_others(app, Some(l.hide_others))?,
            &PredefinedMenuItem::show_all(app, Some(l.show_all))?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", l.quit, true, Some("CmdOrCtrl+Q"))?,
        ],
    )?;
    let chats = Submenu::with_items(
        app,
        l.chats,
        true,
        &[&MenuItem::with_id(
            app,
            "new-chat",
            l.new_chat,
            true,
            Some("CmdOrCtrl+N"),
        )?],
    )?;
    let edit = Submenu::with_items(
        app,
        l.edit,
        true,
        &[
            &PredefinedMenuItem::undo(app, Some(l.undo))?,
            &PredefinedMenuItem::redo(app, Some(l.redo))?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, Some(l.cut))?,
            &PredefinedMenuItem::copy(app, Some(l.copy))?,
            &PredefinedMenuItem::paste(app, Some(l.paste))?,
            &PredefinedMenuItem::select_all(app, Some(l.select_all))?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        l.window,
        true,
        &[
            &PredefinedMenuItem::minimize(app, Some(l.minimize))?,
            &PredefinedMenuItem::maximize(app, Some(l.zoom))?,
        ],
    )?;
    Menu::with_items(app, &[&zorel, &chats, &edit, &window])
}

/// Sets the macOS menu bar; elsewhere there is none.
pub fn install(app: &AppHandle) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    let menu = build(app, current()).map_err(|e| e.to_string())?;
    app.set_menu(menu).map_err(|e| e.to_string())?;
    app.on_menu_event(|app, event| {
        let id = event.id().as_ref();
        if id == "quit" {
            return app.exit(0);
        }
        if let (Some(script), Some(window)) = (key_script(id), app.get_webview_window(super::MAIN)) {
            let _ = window.eval(script);
        }
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::key_script;

    #[test]
    fn settings_and_new_chat_give_the_page_its_keys() {
        assert!(key_script("settings").is_some_and(|s| s.contains("key:','") && s.contains("metaKey:true")));
        assert!(key_script("new-chat").is_some_and(|s| s.contains("key:'n'")));
        assert_eq!(key_script("quit"), None);
    }
}
