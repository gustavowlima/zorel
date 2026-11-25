// Routines › New routine: made in the steps editor (Route::RoutineNew), where every way to start it, every step and
// every destination already lives; from an empty slot on the week, that weekday and time come filled in.
use gpui_kit::*;

use super::{Routines, RoutinesEvent};
use crate::route::Route;

impl Routines {
    /// New routine; `slot` (a weekday as cron counts it and minutes after midnight) from an empty slot on the week.
    pub fn new_dialog(page: &Entity<Self>, slot: Option<(u32, u32)>, _: &mut Window, cx: &mut App) {
        page.update(cx, |_, cx| {
            cx.emit(RoutinesEvent::Navigate(Route::RoutineNew { slot, agent: None }))
        });
    }
}
