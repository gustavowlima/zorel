// What the desktop does around the window (spec 019 T044, T046): keeping the computer awake while plugged in when the
// person asks (agents keep working with the lid open), checked again every minute so unplugging lets it sleep. The
// other parts of the shell live beside it: one Zorel at a time (single_instance.rs), opening at login (login_item.rs),
// the update (updates.rs) and quitting (ui/quit_dialog.rs).
use std::time::Duration;

use gpui_kit::*;

use crate::state::prefs::Prefs;

const NAME: &str = "Zorel";
/// Started at login: the window opens hidden (app.rs), so the engine's notifications still come.
pub const HIDDEN: &str = "--hidden";

pub use super::login_item::{enabled as opens_at_login, set as set_open_at_login};

/// On a charger (or a computer without a battery): no battery is discharging.
fn on_power() -> bool {
    let Ok(manager) = starship_battery::Manager::new() else {
        return true;
    };
    let Ok(batteries) = manager.batteries() else {
        return true;
    };
    !batteries
        .flatten()
        .any(|b| b.state() == starship_battery::State::Discharging)
}

/// The awake hold while it's wanted.
struct Awake(Option<keepawake::KeepAwake>);
impl Global for Awake {}

/// Holds the computer awake when the preference is on and it's plugged in; lets go otherwise.
pub fn sync_awake(cx: &mut App) {
    let want = Prefs::get(cx).keep_awake && on_power();
    let held = cx.try_global::<Awake>().is_some_and(|a| a.0.is_some());
    if want == held {
        return;
    }
    let hold = want
        .then(|| {
            keepawake::Builder::default()
                .idle(true)
                .reason("Agents are working")
                .app_name(NAME)
                .app_reverse_domain("dev.zorel.desktop")
                .create()
                .map_err(|e| eprintln!("keep awake: {e}"))
                .ok()
        })
        .flatten();
    cx.set_global(Awake(hold));
}

/// Checks the power source every minute (unplugging lets the computer sleep).
pub fn install(cx: &mut App) {
    sync_awake(cx);
    cx.spawn(async move |cx| {
        loop {
            cx.background_executor().timer(Duration::from_secs(60)).await;
            cx.update(sync_awake);
        }
    })
    .detach();
}
