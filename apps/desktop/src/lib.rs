// Zorel's native desktop client (spec 019): the library the window (main.rs) and the integration tests share.
rust_i18n::i18n!("locales", fallback = "en");

pub mod app;
pub mod assets;
pub mod bind;
pub mod engine;
pub mod net;
pub mod route;
pub mod screens;
pub mod shell;
pub mod state;
pub mod theme;
pub mod ui;

// The pure core lives in crates (spec 022, Phase 1): these are its modules under the app's paths.
pub use zorel_model::{format, i18n, labels};
pub use zorel_wire::runtime;

pub mod hot;
