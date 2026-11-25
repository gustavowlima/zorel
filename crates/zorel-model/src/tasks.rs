// Tasks (specs 027 and 030): the live state of each open task, derived from what the store already holds (the open
// approvals, the chats' statuses and the task's last report), so it never goes stale. Pure: no GPUI, tested here.
use std::collections::HashMap;

use crate::types::{Approval, ChatStatus, ChatStatusState, Task, TaskOutcome};

/// One live state per open task, in priority order (027 design, "Live states"); `Done` is the board's closed column.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum TaskState {
    Needs,
    Blocked,
    Yours,
    Working,
    Waiting,
    Queued,
    Done,
}

/// The open states in the order their groups and columns are drawn.
pub const OPEN: [TaskState; 6] = [
    TaskState::Needs,
    TaskState::Blocked,
    TaskState::Yours,
    TaskState::Working,
    TaskState::Waiting,
    TaskState::Queued,
];

impl TaskState {
    /// The catalog key of the state's name (`tasks.state.<key>`).
    pub fn key(self) -> &'static str {
        match self {
            TaskState::Needs => "needs",
            TaskState::Blocked => "blocked",
            TaskState::Yours => "yours",
            TaskState::Working => "working",
            TaskState::Waiting => "waiting",
            TaskState::Queued => "queued",
            TaskState::Done => "done",
        }
    }
}

/// The chat the task's work happens in: its own hand-off chat, else the chat it came from.
pub fn work_chat(task: &Task) -> &str {
    task.task_chat_id.as_deref().unwrap_or(&task.chat_id)
}

/// Sua vez: the agent reported done and the person has not closed it yet.
pub fn is_yours(task: &Task) -> bool {
    task.closed.is_none() && task.outcome == Some(TaskOutcome::Done)
}

/// The task's live state, by priority: an open request of its agent in its chat, then the report, then what the chat
/// is doing.
pub fn state(task: &Task, approvals: &[Approval], statuses: &HashMap<String, ChatStatus>) -> TaskState {
    if task.closed.is_some() {
        return TaskState::Done;
    }
    let chat = work_chat(task);
    let asks = approvals
        .iter()
        .any(|a| a.chat_id == chat && a.agent_id.as_deref().is_none_or(|id| id == task.agent_id));
    if asks {
        return TaskState::Needs;
    }
    match task.outcome {
        Some(TaskOutcome::Blocked) => return TaskState::Blocked,
        Some(TaskOutcome::Done) => return TaskState::Yours,
        _ => {}
    }
    let Some(status) = statuses.get(chat) else {
        return TaskState::Queued;
    };
    let by_agent =
        status.agent_id.as_deref() == Some(task.agent_id.as_str()) || status.agent_ids.contains(&task.agent_id);
    if status.state == ChatStatusState::Running && by_agent {
        TaskState::Working
    } else if status.waits.iter().any(|w| w.agent_id == task.agent_id) {
        TaskState::Waiting
    } else {
        TaskState::Queued
    }
}

/// The count on Notificações: what waits on the person (open approvals and questions of the chats they see, plus the
/// tasks in Sua vez).
pub fn waiting_on_you(needs_you: usize, tasks: &[Task]) -> usize {
    needs_you + tasks.iter().filter(|t| is_yours(t)).count()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn task(outcome: Option<&str>) -> Task {
        serde_json::from_value(json!({
            "id": "t1", "chatId": "c1", "taskChatId": "tc1", "agentId": "a1", "byAgentId": null, "title": "Do it",
            "closed": null, "outcome": outcome, "projectId": null, "chatTitle": "x", "createdAt": 1.0,
            "updatedAt": 1.0, "closedAt": null
        }))
        .expect("a task")
    }

    fn status(state: &str, waits: serde_json::Value) -> HashMap<String, ChatStatus> {
        let s: ChatStatus = serde_json::from_value(json!({
            "chatId": "tc1", "state": state, "agentId": "a1", "label": "", "unread": false, "updatedAt": 1.0,
            "waits": waits
        }))
        .expect("a status");
        HashMap::from([("tc1".to_string(), s)])
    }

    fn ask(chat: &str) -> Approval {
        serde_json::from_value(json!({
            "actionLabel": null, "agentId": "a1", "alwaysKey": null, "args": "{}", "chatId": chat,
            "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null, "expiresAt": 2.0,
            "id": "ap1", "kind": "tool", "outcome": null, "preview": null, "proposal": null,
            "runStepId": null, "stepId": null, "summary": "", "title": null, "tool": "Read", "turnId": null
        }))
        .expect("an approval")
    }

    #[test]
    fn the_live_state_follows_the_priority_order() {
        let none = HashMap::new();
        assert_eq!(state(&task(Some("done")), &[ask("tc1")], &none), TaskState::Needs);
        assert_eq!(
            state(&task(Some("blocked")), &[ask("other")], &none),
            TaskState::Blocked
        );
        assert_eq!(
            state(&task(Some("done")), &[], &status("running", json!([]))),
            TaskState::Yours
        );
        assert_eq!(
            state(&task(None), &[], &status("running", json!([]))),
            TaskState::Working
        );
        let waits = json!([{ "agentId": "a1", "on": ["a2"], "taskChatId": null }]);
        assert_eq!(
            state(&task(Some("partial")), &[], &status("idle", waits)),
            TaskState::Waiting
        );
        assert_eq!(state(&task(None), &[], &none), TaskState::Queued);
    }

    #[test]
    fn the_count_adds_the_tasks_in_your_turn() {
        assert_eq!(
            waiting_on_you(2, &[task(Some("done")), task(None), task(Some("blocked"))]),
            3
        );
    }
}
