// The chat list and every chat's status (spec 019 T022): the chats from REST, statuses from the subscribeStatus
// stream. A status for a chat this list doesn't know means it was created elsewhere: the caller refetches the list.
use std::collections::HashMap;

use crate::types::{Chat, ChatStatus, ChatStatusState};

#[derive(Default)]
pub struct ChatList {
    pub chats: Vec<Chat>,
    pub statuses: HashMap<String, ChatStatus>,
}

impl ChatList {
    /// Records a status; true when the chat is unknown (time to refetch the list).
    pub fn apply_status(&mut self, status: ChatStatus) -> bool {
        let unknown = !self.chats.iter().any(|c| c.id == status.chat_id);
        self.statuses.insert(status.chat_id.clone(), status);
        unknown
    }
}

/// True while the agent's turn is open in the chat: running, or waiting for an approval. The chat status is shared by
/// every agent in it, so `waiting` can come from another agent while this one still runs. A copy of the agent waits
/// for its turn to end before the person is asked about it.
pub fn agent_working(status: Option<&ChatStatus>, agent_id: &str) -> bool {
    status.is_some_and(|s| {
        matches!(s.state, ChatStatusState::Running | ChatStatusState::Waiting)
            && (s.agent_id.as_deref() == Some(agent_id) || s.agent_ids.iter().any(|id| id == agent_id))
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn status(state: &str, agent: Option<&str>, agents: &[&str]) -> ChatStatus {
        serde_json::from_value(json!({
            "chatId": "c1", "state": state, "agentId": agent, "agentIds": agents, "label": "", "unread": false,
            "updatedAt": 0, "waits": []
        }))
        .expect("a status the wire type reads")
    }

    #[test]
    fn the_owner_working_in_the_chat_counts_as_working() {
        assert!(agent_working(Some(&status("running", Some("a1"), &[])), "a1"));
    }

    #[test]
    fn an_owner_among_two_or_more_agents_at_work_counts_as_working() {
        assert!(agent_working(Some(&status("running", Some("a2"), &["a1", "a2"])), "a1"));
    }

    #[test]
    fn another_agent_working_does_not_hold_the_copy() {
        assert!(!agent_working(Some(&status("running", Some("a2"), &[])), "a1"));
    }

    #[test]
    fn the_owner_waiting_for_an_approval_still_counts_as_working() {
        assert!(agent_working(Some(&status("waiting", Some("a1"), &[])), "a1"));
    }

    #[test]
    fn another_agent_waiting_does_not_release_a_running_owner() {
        assert!(agent_working(Some(&status("waiting", Some("a2"), &["a1", "a2"])), "a1"));
    }

    #[test]
    fn a_finished_turn_releases_the_copy() {
        assert!(!agent_working(Some(&status("idle", Some("a1"), &[])), "a1"));
        assert!(!agent_working(None, "a1"));
    }
}
