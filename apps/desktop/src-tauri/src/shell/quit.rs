// ⌘Q and the app menu's Quit ask first: the page shows the question (apps/web/src/shell/quit-dialog.tsx). Holding ⌘Q for
// a second quits without an answer. Only this menu item comes here: the Dock's Quit, a logout and `tell application
// "Zorel" to quit` (the installer) reach macOS's own terminate and still quit at once. A page that is missing, broken or
// silent never keeps the app open.
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Manager};

/// How long ⌘Q is held to quit by itself (the page's progress takes the same time).
const HOLD: Duration = Duration::from_secs(1);
/// How long the page has to say it is asking.
const ANSWER: Duration = Duration::from_secs(2);
const POLL: Duration = Duration::from_millis(50);

const RELEASED: &str = "window.dispatchEvent(new Event('zorel:quit-released'))";

/// One press at a time: a held key repeats the menu item, and those repeats are the same press.
static ASKING: AtomicBool = AtomicBool::new(false);

/// Asks the page. Its value is true when the page took the question (it prevents the event's default).
fn ask_script(held: bool) -> String {
    format!("!window.dispatchEvent(new CustomEvent('zorel:quit',{{detail:{{held:{held}}},cancelable:true}}))")
}

pub fn ask(app: &AppHandle) {
    let Some(window) = app.get_webview_window(super::MAIN) else {
        return app.exit(0);
    };
    if ASKING.swap(true, Ordering::SeqCst) {
        return;
    }
    // A closed window is only hidden: the question needs it.
    super::show_window(app);
    let key = keys::pressed();
    let taken = Arc::new(AtomicBool::new(false));
    let (quit, answer) = (app.clone(), taken.clone());
    let sent = window.eval_with_callback(ask_script(key.is_some()), move |value| {
        if value == "true" {
            answer.store(true, Ordering::SeqCst);
        } else {
            quit.exit(0);
        }
    });
    if sent.is_err() {
        return app.exit(0);
    }
    let app = app.clone();
    thread::spawn(move || {
        let start = Instant::now();
        loop {
            thread::sleep(POLL);
            if key.is_some_and(keys::held) {
                if start.elapsed() >= HOLD {
                    return app.exit(0);
                }
            } else if taken.load(Ordering::SeqCst) {
                let _ = window.eval(RELEASED);
                return ASKING.store(false, Ordering::SeqCst);
            } else if start.elapsed() >= ANSWER {
                return app.exit(0);
            }
        }
    });
}

/// The keyboard as it is now: macOS sends the page no key-up while Command is down, and the menu takes the key-down.
#[cfg(target_os = "macos")]
mod keys {
    #[link(name = "CoreGraphics", kind = "framework")]
    unsafe extern "C" {
        fn CGEventSourceKeyState(state: i32, key: u16) -> bool;
    }

    /// kCGEventSourceStateHIDSystemState: the hardware's own state.
    const HARDWARE: i32 = 1;

    fn down(key: u16) -> bool {
        // SAFETY: a plain read of the key table; it takes two numbers and keeps nothing.
        unsafe { CGEventSourceKeyState(HARDWARE, key) }
    }

    /// Whether `key` is down together with Command (54 right, 55 left).
    pub fn held(key: u16) -> bool {
        (down(54) || down(55)) && down(key)
    }

    /// The key down with Command now, whatever the layout calls Q; the modifiers (54 to 63) don't count. None after a
    /// click on the menu, or if macOS doesn't tell.
    pub fn pressed() -> Option<u16> {
        (0..128).find(|key| !(54..=63).contains(key) && held(*key))
    }
}

/// Only macOS has the menu.
#[cfg(not(target_os = "macos"))]
mod keys {
    pub fn held(_key: u16) -> bool {
        false
    }

    pub fn pressed() -> Option<u16> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::ask_script;

    #[test]
    fn the_page_learns_whether_the_key_is_held() {
        assert_eq!(
            ask_script(true),
            "!window.dispatchEvent(new CustomEvent('zorel:quit',{detail:{held:true},cancelable:true}))"
        );
        assert!(ask_script(false).contains("held:false"));
    }
}
