// The wire client is crates/zorel-wire (spec 022, Phase 1): the contract's types and the HTTP, RPC and WebSocket
// clients. These are its modules under the app's paths; `send` words the errors for the composer.
pub mod send;

pub use zorel_wire::{browser, http, invite, link, random_hex, rpc, terminal, types};
