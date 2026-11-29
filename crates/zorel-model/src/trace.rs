// A turn's trace (spec 035 Phase 3) as the screens read it: the chip under a reply (its steps, its round, how it
// ended) and the continue card's
// state. The trace's rows, why and slowest come ready from the engine. Pure, so the rules are tested without a window.
use crate::types::{Message, MessageRole, StepStatus};

/// The tool an agent passes with ("nothing to add"): the contract's PASS_TOOL_NAME (packages/contracts), which the
/// wire does not carry as a value.
pub const PASS_TOOL: &str = "zorel_pass";

/// Steps that are not work: the model thinking, the reply itself, a pass.
fn is_work(tool: &str) -> bool {
    !matches!(tool, "thought" | "reply" | PASS_TOOL)
}

/// A pass: an agent's reply with no words whose one act was zorel_pass. It shows as a quiet line, no bubble.
pub fn is_pass(m: &Message) -> bool {
    matches!(m.role, MessageRole::Assistant) && m.text.trim().is_empty() && m.steps.iter().any(|s| s.tool == PASS_TOOL)
}

/// The work steps of one reply (what the chip counts).
pub fn work_steps(m: &Message) -> usize {
    m.steps.iter().filter(|s| is_work(&s.tool)).count()
}

/// How a reply's turn ended, for the chip's dot.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Ending {
    Done,
    /// You stopped it (grey, never red).
    Stopped,
    Failed,
}

pub fn ending(error: Option<&str>) -> Ending {
    match error {
        None => Ending::Done,
        Some(e) if e == "interrupted" || e == "cancelled" || e.starts_with("interrompido") => Ending::Stopped,
        // A limit the engine reports is a warning line of its own, not a failure of the work.
        Some("server_restarted" | "reply_limit" | "monthly_limit") => Ending::Done,
        Some(_) => Ending::Failed,
    }
}

/// What the chip under a reply says.
#[derive(Clone, Debug, PartialEq)]
pub struct Chip {
    /// Agents in the round (1 for a reply of its own).
    pub agents: usize,
    pub steps: usize,
    /// Replies in the round (1 for a reply of its own): what the chip counts when no step was taken.
    pub replies: usize,
    /// Failed steps and failed turns in the round: a red dot and "N errors".
    pub errors: usize,
    /// The reply's (or the round's) span, ms.
    pub span_ms: Option<f64>,
    pub ending: Ending,
}

/// The replies of the round a reply belongs to, in order: the asker's (its turn is the round's key) and every
/// teammate's whose `roundOf` names that turn. The asker and its teammates all get the same round; a reply in none is
/// alone.
pub fn round(messages: &[Message], i: usize) -> Vec<usize> {
    let Some(key) = messages[i].round_of.as_deref().or(messages[i].turn_id.as_deref()) else {
        return vec![i];
    };
    let group: Vec<usize> = messages
        .iter()
        .enumerate()
        .filter(|(_, m)| {
            matches!(m.role, MessageRole::Assistant)
                && (m.turn_id.as_deref() == Some(key) || m.round_of.as_deref() == Some(key))
        })
        .map(|(j, _)| j)
        .collect();
    if group.len() > 1 { group } else { vec![i] }
}

/// The chip of message `i`: its own steps, or its round's when it asked teammates.
pub fn chip(messages: &[Message], i: usize) -> Chip {
    let group = round(messages, i);
    let mut agents: Vec<Option<&str>> = Vec::new();
    for &j in &group {
        let a = messages[j].agent_id.as_deref();
        if !agents.contains(&a) {
            agents.push(a);
        }
    }
    // A message's `at` is when it was saved: it started `durationMs` before.
    let spans: Vec<(f64, f64)> = group
        .iter()
        .filter_map(|&j| messages[j].duration_ms.map(|d| (messages[j].at - d, messages[j].at)))
        .collect();
    let span_ms = (!spans.is_empty()).then(|| {
        let start = spans.iter().map(|s| s.0).fold(f64::MAX, f64::min);
        let end = spans.iter().map(|s| s.1).fold(f64::MIN, f64::max);
        end - start
    });
    let endings: Vec<Ending> = group.iter().map(|&j| ending(messages[j].error.as_deref())).collect();
    let failed_steps: usize = group
        .iter()
        .map(|&j| {
            messages[j]
                .steps
                .iter()
                .filter(|s| is_work(&s.tool) && matches!(s.status, StepStatus::Error))
                .count()
        })
        .sum();
    let errors = failed_steps + endings.iter().filter(|e| **e == Ending::Failed).count();
    Chip {
        agents: agents.len(),
        steps: group.iter().map(|&j| work_steps(&messages[j])).sum(),
        replies: group.len(),
        errors,
        span_ms,
        ending: if errors > 0 {
            Ending::Failed
        } else if endings.contains(&Ending::Stopped) {
            Ending::Stopped
        } else {
            Ending::Done
        },
    }
}

/// Whether a row's title matches the search (case-insensitive); an empty search keeps every row.
pub fn matches(title: &str, query: &str) -> bool {
    let q = query.trim().to_lowercase();
    q.is_empty() || title.to_lowercase().contains(&q)
}

/// After a chain stopped at `at`: the first person message that followed it, if any (the card is done then).
pub fn continued_after(messages: &[Message], at: f64) -> Option<&Message> {
    messages
        .iter()
        .find(|m| matches!(m.role, MessageRole::User) && m.at >= at)
}

/// The message the card's Continue sends: each waiting agent's @handle, then the localized "go on".
pub fn continue_text(handles: &[String], go_on: &str) -> String {
    let at: Vec<String> = handles.iter().map(|h| format!("@{h}")).collect();
    format!("{} {go_on}", at.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn msg(id: &str, agent: &str, turn: &str, round_of: Option<&str>, at: f64, ms: f64, steps: &[&str]) -> Message {
        serde_json::from_value(json!({
            "id": id, "chatId": "c", "role": "assistant", "text": if steps == [PASS_TOOL] { "" } else { "ok" },
            "at": at, "agentId": agent, "turnId": turn, "roundOf": round_of, "durationMs": ms,
            "steps": steps.iter().map(|t| json!({ "tool": t, "args": "", "result": "", "status": "ok", "at": null, "ms": null, "detail": null, "title": null })).collect::<Vec<_>>(),
            "attachments": [], "changes": [], "switches": [], "cost": null, "error": null, "inputTokens": 0, "outputTokens": 0,
            "model": null, "accountId": null, "authorPersonId": null, "revertedAt": null
        }))
        .expect("a message")
    }

    #[test]
    fn a_round_counts_its_agents_steps_and_span() {
        let ms = vec![
            msg("a", "lead", "t1", None, 10_000., 4_000., &["read", "thought", "reply"]),
            msg("b", "copy", "t2", Some("t1"), 20_000., 8_000., &["edit", "run"]),
            msg("c", "data", "t3", Some("t1"), 18_000., 2_000., &[PASS_TOOL]),
            msg("d", "lead", "t4", None, 30_000., 1_000., &[]),
        ];
        assert_eq!(round(&ms, 0), vec![0, 1, 2]);
        assert_eq!(
            round(&ms, 1),
            vec![0, 1, 2],
            "a teammate's reply shows the same round as the asker's"
        );
        assert_eq!(round(&ms, 3), vec![3], "a reply in no round is alone");
        let c = chip(&ms, 0);
        assert_eq!((c.agents, c.steps), (3, 3), "thought, reply and pass are not work");
        assert_eq!(c.span_ms, Some(14_000.), "from 6 s (a's start) to 20 s (b's end)");
        assert_eq!(chip(&ms, 3).agents, 1);
        assert!(is_pass(&ms[2]) && !is_pass(&ms[0]));
    }

    #[test]
    fn a_failed_step_marks_the_round_and_no_step_counts_calls() {
        let mut failing = msg("b", "data", "t2", Some("t1"), 20_000., 8_000., &["run"]);
        failing.steps[0].status = StepStatus::Error;
        let ms = vec![msg("a", "lead", "t1", None, 10_000., 4_000., &[]), failing];
        let c = chip(&ms, 0);
        assert_eq!(
            (c.errors, c.ending),
            (1, Ending::Failed),
            "a failed command is an error of the round"
        );
        let alone = vec![msg("x", "lead", "t9", None, 5_000., 5_000., &[])];
        assert_eq!(
            (chip(&alone, 0).steps, chip(&alone, 0).replies),
            (0, 1),
            "no step: the chip counts one call"
        );
    }

    #[test]
    fn stopped_by_you_is_not_a_failure() {
        assert_eq!(ending(Some("interrupted")), Ending::Stopped);
        assert_eq!(ending(Some("boom")), Ending::Failed);
        assert_eq!(ending(None), Ending::Done);
    }

    #[test]
    fn search_ignores_case_and_blanks() {
        assert!(matches("Rodou SQL", "sql") && matches("x", " ") && !matches("x", "y"));
    }

    #[test]
    fn continue_names_who_waits() {
        assert_eq!(
            continue_text(&["copy".into(), "data".into()], "go on"),
            "@copy @data go on"
        );
    }
}
