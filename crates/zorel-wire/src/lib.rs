//! Zorel's wire client (spec 022, Phase 1): the types every engine message is made of, generated from the contract
//! (build.rs), and the clients that speak them: HTTP, RPC (Effect's envelope over a WebSocket), the browser and
//! terminal sockets, and a team server's device sessions. No GPUI in here: the app starts the engine and owns the
//! window, and these tests run without one.

pub mod browser;
pub mod http;
pub mod invite;
pub mod link;
pub mod rpc;
pub mod runtime;
pub mod send;
pub mod terminal;
pub mod types;

/// `n` random bytes as hex: ids, nonces and the session secret.
pub fn random_hex(n: usize) -> String {
    let mut bytes = vec![0u8; n];
    getrandom::fill(&mut bytes).expect("the system's random source");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    #[test]
    fn random_hex_is_hex_of_the_length_and_fresh() {
        let (a, b) = (super::random_hex(32), super::random_hex(32));
        assert_eq!(a.len(), 64);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(a, b);
    }
}
