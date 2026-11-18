// Quitting (row 1.11): ⌘Q, the menus and the tray ask "Quit Zorel?" (ui/quit_dialog.rs) unless the person ticked Don't ask
// again. Quitting stops the engine, and with it the agents and routines it runs. Closing the window never quits: the
// engine keeps working, and the Dock (macOS) or the tray brings the window back.
use gpui_kit::*;

use crate::state::prefs::Prefs;

/// Quit as ⌘Q, the menus and the tray ask for it: the question first, unless Don't ask again was ticked before.
pub fn request(cx: &mut App) {
    if Prefs::get(cx).dont_ask_quit {
        return quit_now(cx);
    }
    // The question is a sheet of the window, so the window comes forward first (opened again when it was closed).
    cx.defer(|cx| {
        crate::app::show_window(cx);
        if let Some(handle) = crate::app::main_window(cx) {
            let _ = handle.update(cx, |_, window, cx| crate::ui::quit_dialog::open(window, cx));
        }
    });
}

/// Stops the engines, then quits. The engines are stopped here as well as by GPUI's quit hook (app.rs), which a quit
/// may not reach while the app is borrowed.
pub fn quit_now(cx: &mut App) {
    stop_engines(cx);
    cx.quit();
}

/// Stops every engine this app started: the agents and routines they run stop with them.
pub fn stop_engines(cx: &mut App) {
    for connection in crate::app::place_connections(cx) {
        connection.update(cx, |connection, _| connection.stop_engine());
    }
}
