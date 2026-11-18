// Routine runs in Home's brief ("Since your last brief", the web app's src/features/today.tsx): a run nobody has opened
// carries a dot until it is opened (a run that waits for the person in warning, the rest muted); a run with a version
// opens its own step-by-step page, a spec 012 run opens its chat.
use zorel_wire::types::{RoutineRun, RoutineRunOutcome};

/// The dot beside an unread run: warning for one that waits for the person, muted for the rest.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dot {
    Waiting,
    Muted,
}

/// The unread dot of a run; None once it has been opened.
pub fn unread_dot(run: &RoutineRun) -> Option<Dot> {
    if run.read_at.is_some() {
        return None;
    }
    Some(match run.outcome {
        Some(RoutineRunOutcome::Needs) => Dot::Waiting,
        _ => Dot::Muted,
    })
}

/// Whether a run opens its own page (a flow run, with a version) rather than its chat (a spec 012 run).
pub fn opens_run_page(run: &RoutineRun) -> bool {
    run.version.is_some()
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use zorel_wire::types::RoutineRun;

    use super::{Dot, opens_run_page, unread_dot};

    fn run(outcome: &str, read_at: Option<f64>, version: Option<f64>) -> RoutineRun {
        serde_json::from_value(json!({
            "id": "run-1", "routineId": "routine-1", "trigger": "schedule", "label": null, "state": "done",
            "outcome": outcome, "summary": "Two invoices are late", "report": null, "turnId": null,
            "messageId": null, "triageTokens": 0, "cost": null, "held": false, "deliveredAt": null,
            "deliveryNote": null, "readAt": read_at, "createdAt": 1.0, "startedAt": null, "endedAt": null,
            "version": version, "chatId": "chat-1"
        }))
        .expect("a run as the engine sends it")
    }

    #[test]
    fn an_unread_run_carries_a_dot_until_it_is_opened() {
        assert_eq!(unread_dot(&run("needs", None, None)), Some(Dot::Waiting));
        assert_eq!(unread_dot(&run("something", None, None)), Some(Dot::Muted));
        assert_eq!(unread_dot(&run("needs", Some(2.0), None)), None);
    }

    #[test]
    fn a_flow_run_opens_its_page_and_a_spec_012_run_its_chat() {
        assert!(opens_run_page(&run("something", None, Some(3.0))));
        assert!(!opens_run_page(&run("something", None, None)));
    }
}
