//! Zorel's wire client: the clients the desktop shell (apps/desktop/src-tauri) talks to the engine with: HTTP, RPC
//! (Effect's envelope over a WebSocket), and a team server's device link. No UI in here: the shell starts the engine and
//! owns the window, and these tests run without one. Async code runs on the caller's tokio runtime.

pub mod http;
pub mod invite;
pub mod link;
pub mod rpc;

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
