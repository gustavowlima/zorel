// Tasks (specs 027 and 030): the live state of each open task, derived from what the store already holds (the open
// approvals, the chats' statuses and the task's last report), so it never goes stale. Pure: no GPUI, tested here.
use std::collections::HashMap;

use crate::types::{Approval, Chat, ChatStatus, ChatStatusState, NewTask, Task, TaskOutcome};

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

/// Where a task made by hand comes from (POST /api/tasks): a channel the person sees, or a project (a new private
/// channel there).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TaskPlace {
    Chat(String),
    Project(String),
}

/// Why a new task can't be sent yet; the dialog says which.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum NewTaskProblem {
    Title,
    Detail,
    Agent,
    Place,
}

/// The body of POST /api/tasks: the title and the detail trimmed (an empty detail is left out), the contract's limits
/// checked here so a refusal never leaves the dialog.
pub fn new_task(
    title: &str,
    detail: &str,
    agent: Option<&str>,
    place: Option<&TaskPlace>,
    start: bool,
) -> Result<NewTask, NewTaskProblem> {
    let title = title.trim().parse().map_err(|_| NewTaskProblem::Title)?;
    let detail = detail.trim();
    let detail = if detail.is_empty() {
        None
    } else {
        Some(detail.parse().map_err(|_| NewTaskProblem::Detail)?)
    };
    let agent_id = agent
        .filter(|a| !a.is_empty())
        .ok_or(NewTaskProblem::Agent)?
        .to_string();
    let (chat_id, project_id) = match place.ok_or(NewTaskProblem::Place)? {
        TaskPlace::Chat(id) => (Some(id.clone()), None),
        TaskPlace::Project(id) => (None, Some(id.clone())),
    };
    Ok(NewTask {
        agent_id,
        chat_id,
        detail,
        project_id,
        start,
        title,
    })
}

/// The agent a new task starts with: the lead (first callable agent) of the channel it comes from, else the agent used
/// last among those that can take it there.
pub fn default_agent(channel: Option<&Chat>, chats: &[&Chat], callable: &[&str]) -> Option<String> {
    channel
        .and_then(|c| c.agent_ids.iter().find(|id| callable.contains(&id.as_str())).cloned())
        .or_else(|| crate::crew::last_used(chats, callable))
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
    fn a_new_task_is_trimmed_checked_and_comes_from_one_place() {
        let chat = TaskPlace::Chat("c1".into());
        let body = new_task("  Fix it ", "  ", Some("a1"), Some(&chat), true).expect("valid");
        assert_eq!(
            serde_json::to_value(&body).expect("json"),
            json!({ "agentId": "a1", "chatId": "c1", "start": true, "title": "Fix it" }),
            "an empty detail is left out"
        );
        let project = TaskPlace::Project("p1".into());
        let body = new_task("T", " why ", Some("a1"), Some(&project), false).expect("valid");
        assert_eq!(
            serde_json::to_value(&body).expect("json"),
            json!({ "agentId": "a1", "detail": "why", "projectId": "p1", "start": false, "title": "T" })
        );
        let err = |t: &str, d: &str, a: Option<&str>, p: Option<&TaskPlace>| new_task(t, d, a, p, true).err();
        assert_eq!(err("   ", "", Some("a1"), Some(&chat)), Some(NewTaskProblem::Title));
        assert_eq!(
            err(&"x".repeat(201), "", Some("a1"), Some(&chat)),
            Some(NewTaskProblem::Title)
        );
        assert_eq!(
            err("T", &"x".repeat(8001), Some("a1"), Some(&chat)),
            Some(NewTaskProblem::Detail)
        );
        assert_eq!(err("T", "", None, Some(&chat)), Some(NewTaskProblem::Agent));
        assert_eq!(err("T", "", Some("a1"), None), Some(NewTaskProblem::Place));
    }

    #[test]
    fn the_default_agent_is_the_channels_lead_else_the_last_used() {
        let chat = |id: &str, agents: &[&str], last: f64| -> Chat {
            serde_json::from_value(json!({
                "id": id, "projectId": null, "agentIds": agents, "title": "", "parentId": null, "accountId": null,
                "effort": null, "access": null, "model": "m", "modelPinned": false, "visibility": "private", "people": [],
                "summary": "", "summaryUntil": 0, "learnedUntil": 0, "failover": null, "position": null, "worktree": null,
                "agentWorktrees": {}, "resumeAt": null, "preview": null, "lastAt": last, "createdAt": 0
            }))
            .expect("a chat")
        };
        let (old, recent) = (chat("c1", &["a2", "a1"], 1.), chat("c2", &["a3"], 9.));
        let chats = [&old, &recent];
        let callable = ["a1", "a2", "a3"];
        assert_eq!(default_agent(Some(&old), &chats, &callable).as_deref(), Some("a2"));
        assert_eq!(default_agent(None, &chats, &callable).as_deref(), Some("a3"));
        assert_eq!(
            default_agent(Some(&old), &chats, &["a1", "a3"]).as_deref(),
            Some("a1"),
            "a lead that can't answer there is skipped"
        );
    }

    #[test]
    fn the_count_adds_the_tasks_in_your_turn() {
        assert_eq!(
            waiting_on_you(2, &[task(Some("done")), task(None), task(Some("blocked"))]),
            3
        );
    }
}
