// The app's menus (spec 019 T042), as the Electron app had them: an app menu, not a browser menu — macOS gets Zorel
// (hide, hide others, show all, quit), Edit (acting on the focused text field: gpui-base's input actions) and Window
// (minimize, zoom); no reload or devtools. Windows and Linux show no menu bar, as before (servers live in the tray).
use gpui_kit::{
    base::input::{Copy, Cut, Paste, Redo, SelectAll, Undo},
    *,
};

use rust_i18n::t;

fn m(key: &str) -> SharedString {
    t!(format!("desktop.menu.{key}")).into_owned().into()
}

actions!(
    zorel,
    [
        Quit,
        Hide,
        HideOthers,
        ShowAll,
        Minimize,
        Zoom,
        OpenPalette,
        ToggleSidebar,
        NewChat,
        OpenSettings,
        Find,
        FindInFiles
    ]
);

pub fn install(cx: &mut App) {
    // ⌘Q, the menu's Quit and the tray's Quit: the question first (shell/quit.rs).
    cx.on_action(|_: &Quit, cx| crate::shell::quit::request(cx));
    cx.on_action(|_: &Hide, cx| cx.hide());
    cx.on_action(|_: &HideOthers, cx| cx.hide_other_apps());
    cx.on_action(|_: &ShowAll, cx| cx.unhide_other_apps());
    cx.on_action(|_: &Minimize, cx| with_active_window(cx, |window| window.minimize_window()));
    cx.on_action(|_: &Zoom, cx| with_active_window(cx, |window| window.zoom_window()));
    cx.bind_keys([
        KeyBinding::new("cmd-q", Quit, None),
        KeyBinding::new("cmd-h", Hide, None),
        KeyBinding::new("alt-cmd-h", HideOthers, None),
        KeyBinding::new("cmd-m", Minimize, None),
    ]);
    // Copy outside a text field copies the selected conversation text (ui/text_select); a field binds its own.
    // The palette and the sidebar, as the web: ⌘K / Ctrl K and ⌘B / Ctrl B. (KeyBinding::new doesn't resolve
    // "secondary-", so the modifier is picked here.)
    // A new chat and Settings as desktop apps have them: ⌘N / Ctrl N and ⌘, / Ctrl ,.
    // Find on the screen shown (Settings' search): ⌘F / Ctrl F. Find in files (the chat's Files, full window, on
    // Search): ⌘⇧F / Ctrl Shift F.
    let (copy, palette, sidebar, new_chat, settings, find, find_files) = if cfg!(target_os = "macos") {
        ("cmd-c", "cmd-k", "cmd-b", "cmd-n", "cmd-,", "cmd-f", "cmd-shift-f")
    } else {
        (
            "ctrl-c",
            "ctrl-k",
            "ctrl-b",
            "ctrl-n",
            "ctrl-,",
            "ctrl-f",
            "ctrl-shift-f",
        )
    };
    cx.bind_keys([
        KeyBinding::new(copy, Copy, None),
        KeyBinding::new(palette, OpenPalette, None),
        KeyBinding::new(sidebar, ToggleSidebar, None),
        KeyBinding::new(new_chat, NewChat, None),
        KeyBinding::new(settings, OpenSettings, None),
        KeyBinding::new(find, Find, None),
        KeyBinding::new(find_files, FindInFiles, None),
    ]);
    cx.bind_keys(crate::shell::servers::key_bindings());
    set(cx);
}

/// The macOS menu bar (none on Windows and Linux: the tray holds the servers); set again when the places change.
pub fn set(cx: &mut App) {
    if cfg!(target_os = "macos") {
        let servers = crate::shell::servers::menu_items(cx);
        cx.set_menus(vec![
            Menu::new(t!("app.name").into_owned()).items([
                MenuItem::action(t!("settings.title").into_owned(), OpenSettings),
                MenuItem::separator(),
                MenuItem::os_submenu(m("services"), SystemMenuType::Services),
                MenuItem::separator(),
                MenuItem::action(m("hide"), Hide),
                MenuItem::action(m("hideOthers"), HideOthers),
                MenuItem::action(m("showAll"), ShowAll),
                MenuItem::separator(),
                MenuItem::action(m("quit"), Quit),
            ]),
            Menu::new(t!("nav.chats").into_owned()).items([MenuItem::action(t!("nav.newChat").into_owned(), NewChat)]),
            Menu::new(m("edit")).items([
                MenuItem::action(m("undo"), Undo),
                MenuItem::action(m("redo"), Redo),
                MenuItem::separator(),
                MenuItem::os_action(m("cut"), Cut, OsAction::Cut),
                MenuItem::os_action(m("copy"), Copy, OsAction::Copy),
                MenuItem::os_action(m("paste"), Paste, OsAction::Paste),
                MenuItem::os_action(m("selectAll"), SelectAll, OsAction::SelectAll),
            ]),
            Menu::new(t!("servers.title").into_owned()).items(servers),
            Menu::new(m("window")).items([
                MenuItem::action(m("minimize"), Minimize),
                MenuItem::action(m("zoom"), Zoom),
            ]),
        ]);
    }
}

fn with_active_window(cx: &mut App, f: impl FnOnce(&mut Window)) {
    if let Some(handle) = cx.active_window() {
        let _ = handle.update(cx, |_, window, _| f(window));
    }
}
