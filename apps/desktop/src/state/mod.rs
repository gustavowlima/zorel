// The app's state (spec 019): the data and its rules are zorel-model; here are the entities that hold them and do the
// I/O (the store, the engine connection) and the preferences as a GPUI global.
pub mod connection;
pub mod prefs;
pub mod store;

pub use zorel_model::{chat, chats, crew, remote, steps};
