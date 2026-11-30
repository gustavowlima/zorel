// Keeping the computer awake while plugged in (spec 019 T044), when the person asks: agents keep working with the lid
// open. The preference is the page's; it calls `keep_awake_set`. The power source is checked again every minute, so
// unplugging lets the computer sleep.
use std::{sync::Mutex, time::Duration};

use tauri::{AppHandle, Manager};

/// What is wanted and the hold that makes it so.
#[derive(Default)]
pub struct Awake {
    wanted: Mutex<bool>,
    hold: Mutex<Option<keepawake::KeepAwake>>,
}

/// The hold is kept only when the person wants it and no battery is discharging.
pub fn should_hold(wanted: bool, on_power: bool) -> bool {
    wanted && on_power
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

impl Awake {
    pub fn set_wanted(&self, on: bool) {
        *self.wanted.lock().unwrap_or_else(|e| e.into_inner()) = on;
        self.sync();
    }

    /// Takes or lets go of the hold so it matches `should_hold`.
    fn sync(&self) {
        let wanted = *self.wanted.lock().unwrap_or_else(|e| e.into_inner());
        let mut hold = self.hold.lock().unwrap_or_else(|e| e.into_inner());
        let want = should_hold(wanted, on_power());
        if want == hold.is_some() {
            return;
        }
        *hold = want
            .then(|| {
                keepawake::Builder::default()
                    .idle(true)
                    .reason("Agents are working")
                    .app_name("Zorel")
                    .app_reverse_domain("dev.zorel.app.next")
                    .create()
                    .map_err(|e| eprintln!("keep awake: {e}"))
                    .ok()
            })
            .flatten();
    }
}

/// Starts the minute check (the state is `.manage`d in main.rs).
pub fn install(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(Duration::from_secs(60));
            app.state::<Awake>().sync();
        }
    });
}

#[cfg(test)]
mod tests {
    use super::should_hold;

    #[test]
    fn held_only_when_wanted_and_plugged_in() {
        assert!(should_hold(true, true));
        assert!(!should_hold(true, false));
        assert!(!should_hold(false, true));
    }
}
