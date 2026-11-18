// "The person is here" (the web app's src/features/your-day.tsx useActivity): the app tells the engine on each focus, at most
// every ten minutes. The engine learns when the day starts from it and starts the day's routines. Nothing polls: a ping
// follows a window gaining focus or opening.

/// The gap between two pings, in milliseconds.
pub const EVERY_MS: f64 = 10. * 60. * 1000.;

/// When the last ping went out (epoch ms); none yet.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Activity {
    last: Option<f64>,
}

impl Activity {
    /// Whether a ping is due at `now` (epoch ms): the first one always, then one every ten minutes.
    pub fn due(&self, now: f64) -> bool {
        self.last.is_none_or(|last| now - last >= EVERY_MS)
    }

    /// Records a ping sent at `now`.
    pub fn sent(&mut self, now: f64) {
        self.last = Some(now);
    }
}

#[cfg(test)]
mod tests {
    use super::{Activity, EVERY_MS};

    #[test]
    fn the_first_ping_is_due_and_the_next_waits_ten_minutes() {
        let mut activity = Activity::default();
        assert!(activity.due(1_000.));
        activity.sent(1_000.);
        assert!(!activity.due(1_000. + EVERY_MS - 1.));
        assert!(activity.due(1_000. + EVERY_MS));
    }
}
