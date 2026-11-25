// The person's interface preferences as the app holds them: the data is zorel_model::prefs::Prefs; this wrapper is the one
// copy, a GPUI global, read with `Prefs::get` and changed only with `Prefs::update`, which saves, so no screen can write
// back a stale copy over another's change. It derefs to the data, so a screen reads `Prefs::get(cx).sidebar_folded`.
use std::ops::{Deref, DerefMut};

use gpui_kit::{App, BorrowAppContext, Global};

pub use zorel_model::prefs::config_dir;

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Prefs(zorel_model::prefs::Prefs);

impl Global for Prefs {}

impl Deref for Prefs {
    type Target = zorel_model::prefs::Prefs;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl DerefMut for Prefs {
    fn deref_mut(&mut self) -> &mut Self::Target {
        &mut self.0
    }
}

impl Prefs {
    /// From disk: once at start (`run` installs it as the global).
    pub fn load() -> Self {
        Self(zorel_model::prefs::Prefs::load())
    }

    pub fn get(cx: &App) -> &Self {
        cx.global()
    }

    /// Changes the app's preferences and saves them.
    pub fn update(cx: &mut App, change: impl FnOnce(&mut Self)) {
        cx.update_global(|prefs: &mut Self, _| {
            change(prefs);
            prefs.save();
        });
    }

    fn save(&self) {
        guard_writes();
        self.0.save();
    }
}

/// Tests write the person's files nowhere: a test build that is about to save one points the app's folder at a temp
/// one first (`isolate_config`, once for the process), so the write lands there whatever order the tests run in.
#[cfg(test)]
pub(crate) fn guard_writes() {
    crate::screens::settings::harness::isolate_config();
}

/// Nothing to guard in the app: saves go where the person's files are.
#[cfg(not(test))]
pub(crate) fn guard_writes() {}
