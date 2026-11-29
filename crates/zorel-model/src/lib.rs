//! Zorel's domain model for the native client (spec 022, Phase 1): what the store holds, the rules the screens
//! decide with, and the labels and formats they show. No GPUI in here, so these tests run without a window. The app
//! keeps the entities that hold this data (the store, the engine connection, the preferences) as thin wrappers.

// The interface's texts come from the native catalog (apps/desktop/locales, exported from packages/i18n). rust-i18n
// resolves `t!` in the crate that calls it, so this crate carries its own backend over the same files.
rust_i18n::i18n!("../../apps/desktop/locales", fallback = "en");

/// The wire types the model is made of (zorel-wire, generated from the contract).
pub use zorel_wire::types;

pub mod agenda;
pub mod agent_file;
pub mod agents;
pub mod calendar;
pub mod chat;
pub mod chats;
pub mod computer;
pub mod connection;
pub mod crew;
pub mod format;
pub mod home;
pub mod hue;
pub mod i18n;
pub mod labels;
pub mod onboarding;
pub mod people;
pub mod prefs;
pub mod processes;
pub mod remote;
pub mod routines;
pub mod search;
pub mod steps;
pub mod store;
pub mod tasks;
pub mod trace;
pub mod workspace;
pub mod workspaces;
pub mod worktrees;
