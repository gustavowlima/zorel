// The engine connection's states (spec 019 data-model: EngineConnection): starting, ready, reconnecting, down with a
// reason, or signed out of a team server. The app's entity starts the engine, holds its clients and follows the socket;
// how a change of the socket moves the state is decided here, without a window.
use zorel_wire::link::LinkError;

pub enum ConnectionState {
    Starting,
    Ready,
    Reconnecting,
    Down(String),
    /// A team server this app has no device on yet (or it was revoked): a code brings it in.
    SignedOut,
}

/// Why a start failed: signed out of a team server, or anything else (said as is).
pub enum Failed {
    SignedOut,
    Down(String),
}

impl From<LinkError> for Failed {
    fn from(e: LinkError) -> Self {
        match e {
            LinkError::SignedOut => Self::SignedOut,
            e => Self::Down(e.to_string()),
        }
    }
}

/// The state once the socket went up or down: ready while it's up, reconnecting while it isn't, and still starting
/// until the first connection.
pub fn follow(up: bool, state: &ConnectionState) -> ConnectionState {
    match (up, state) {
        (true, _) => ConnectionState::Ready,
        (false, ConnectionState::Starting) => ConnectionState::Starting, // not connected yet
        (false, _) => ConnectionState::Reconnecting,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_state_follows_the_socket() {
        let starting = follow(false, &ConnectionState::Starting);
        assert!(matches!(starting, ConnectionState::Starting));
        let ready = follow(true, &starting);
        assert!(matches!(ready, ConnectionState::Ready));
        let lost = follow(false, &ready);
        assert!(matches!(lost, ConnectionState::Reconnecting));
        assert!(matches!(follow(true, &lost), ConnectionState::Ready));
    }
}
