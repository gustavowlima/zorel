// What the desktop does around the window (spec 019 T044, T046), as the Electron app did: one Zorel at a time (a
// second launch leaves at once), opening at login (a login item; on Windows it starts hidden in the tray), and
// keeping the computer awake while plugged in when the person asks (agents keep working with the lid open), checked
// again every minute so unplugging lets it sleep.
use std::{sync::OnceLock, time::Duration};

use gpui_kit::*;

use crate::state::prefs::Prefs;

const NAME: &str = "Zorel";
/// Started at login: on Windows the window waits in the tray.
pub const HIDDEN: &str = "--hidden";

/// The lock that makes this the one Zorel; a second launch gets false and quits.
pub fn single() -> bool {
    static LOCK: OnceLock<Option<single_instance::SingleInstance>> = OnceLock::new();
    // macOS locks a file at this name: an absolute path, or it lands in whatever folder the app started from. Elsewhere
    // it is a mutex (Windows) or an abstract socket (Linux) name.
    let name = if cfg!(target_os = "macos") {
        std::env::temp_dir()
            .join("dev.zorel.desktop")
            .to_string_lossy()
            .into_owned()
    } else {
        "dev.zorel.desktop".to_string()
    };
    LOCK.get_or_init(|| single_instance::SingleInstance::new(&name).ok())
        .as_ref()
        .is_none_or(|l| l.is_single())
}

fn login_item() -> Option<auto_launch::AutoLaunch> {
    let exe = std::env::current_exe().ok()?;
    let mut b = auto_launch::AutoLaunchBuilder::new();
    b.set_app_name(NAME).set_app_path(&exe.to_string_lossy());
    if cfg!(target_os = "windows") {
        b.set_args(&[HIDDEN]);
    }
    b.build().ok()
}

/// Whether Zorel opens when the person logs in.
pub fn opens_at_login() -> bool {
    login_item().and_then(|l| l.is_enabled().ok()).unwrap_or(false)
}

/// Turns opening at login on or off; false when the system refused.
pub fn set_open_at_login(on: bool) -> bool {
    let Some(item) = login_item() else { return false };
    let done = if on { item.enable() } else { item.disable() };
    if let Err(e) = &done {
        eprintln!("open at login: {e}");
    }
    done.is_ok()
}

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
