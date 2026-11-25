// What every screen reads (spec 019): agents, projects, chats with their live statuses, routines, memories and approvals.
// The data and its pure reads and changes live here. The app's `Store` entity fetches it over REST and the status stream,
// and derefs to it, so a screen reads `store.agents` as before. Mirrors the web's shared atoms (the web app's src/client.ts).
use crate::{
    chats::ChatList,
    types::{
        Agent, AgentTeam, Approval, Chat, ChatStatus, ChatStatusState, Memory, MemoryState, ModelInfo, Preferences,
        Project, ProviderAccount, ProviderAccountKind, Routine, RoutinesUncertainSuccessItem, Task,
    },
};

/// Zorel's tone: every face drawn with it is Zorel's mark (white on graphite), never a hue (`ui::face`). Below the
/// chosen hues' range (`hue::NAMED`), above any agent list's position.
pub const ZOREL_TONE: usize = 1 << 29;

pub struct StoreData {
    /// The first load has come (screens show their loading state until then).
    pub loaded: bool,
    pub agents: Vec<Agent>,
    pub projects: Vec<Project>,
    pub chats: ChatList,
    pub routines: Vec<Routine>,
    pub accounts: Vec<ProviderAccount>,
    pub teams: Vec<AgentTeam>,
    /// What every engine offers (the model picker, model names).
    pub models: Vec<ModelInfo>,
    /// Memories (skills for the composer's $ menu).
    pub memories: Vec<Memory>,
    /// The last read of the memories failed: Memory says so, with Try again, instead of reading as empty (parity 8.5).
    pub memories_failed: bool,
    /// Every open approval and question (Needs you, Home), refreshed when any chat's status changes.
    pub approvals: Vec<Approval>,
    /// Routine steps whose write may have gone out when the server stopped (spec 013). They wait in Needs you as Check
    /// cards, after the approvals (parity 5.21).
    pub uncertain: Vec<RoutinesUncertainSuccessItem>,
    /// The open tasks (Tarefas, Notificações' Sua vez), read again when the engine says the tasks changed.
    pub tasks: Vec<Task>,
    /// The recently closed tasks, newest first (Tarefas › Todas, Notificações' history).
    pub closed_tasks: Vec<Task>,
    /// Approvals that expired lately without a decision (Notificações' history, RPC `expiredApprovals`).
    pub expired: Vec<Approval>,
    /// A team server's people and who the caller is (empty on this computer; spec 030).
    pub people: Vec<crate::people::Person>,
    pub me: Option<String>,
    /// All agents paused (Settings › General, the sidebar's Pause).
    pub paused: bool,
    /// When the person's day usually starts, in minutes after midnight ("when my day starts" routines).
    pub day_start: f64,
    /// Quiet hours as minutes after midnight (from, to); `to` before `from` crosses midnight.
    pub quiet: Option<(f64, f64)>,
    /// Subscription limits are being read again (the refresh button spins and waits).
    pub refreshing_limits: bool,
    /// Approvals are being re-read; `Some(true)` when statuses moved meanwhile (read once more after).
    approvals_reading: Option<bool>,
}

impl Default for StoreData {
    fn default() -> Self {
        Self {
            loaded: false,
            agents: Vec::new(),
            projects: Vec::new(),
            chats: ChatList::default(),
            routines: Vec::new(),
            accounts: Vec::new(),
            teams: Vec::new(),
            models: Vec::new(),
            memories: Vec::new(),
            memories_failed: false,
            approvals: Vec::new(),
            uncertain: Vec::new(),
            tasks: Vec::new(),
            closed_tasks: Vec::new(),
            expired: Vec::new(),
            people: Vec::new(),
            me: None,
            paused: false,
            day_start: 9. * 60.,
            quiet: None,
            refreshing_limits: false,
            approvals_reading: None,
        }
    }
}

impl StoreData {
    /// A team person's name by id (None: not on the team list, or one computer).
    pub fn person_name(&self, id: &str) -> Option<&str> {
        crate::people::name_of(&self.people, id)
    }

    /// Takes the day's start and the quiet hours the engine holds (the pause is read apart). What a learned fact
    /// becomes is no longer a choice: the engine keeps it at once, with Undo.
    pub fn apply_preferences(&mut self, p: &Preferences) {
        self.day_start = p.time_profile.day_start_minutes;
        let minutes = |hm: &str| crate::home::your_day::parse_hm(hm).map(f64::from);
        self.quiet = p
            .time_profile
            .quiet_hours
            .as_ref()
            .and_then(|q| Some((minutes(&q.from)?, minutes(&q.to)?)));
    }

    /// Asks for a read of the approvals: false when one is running, which then reads once more when it ends (see
    /// `approvals_done`), so a burst of statuses costs two reads, not one each.
    pub fn approvals_wanted(&mut self) -> bool {
        match &mut self.approvals_reading {
            Some(again) => {
                *again = true;
                false
            }
            None => {
                self.approvals_reading = Some(false);
                true
            }
        }
    }

    /// A read of the approvals ended: true when another was asked for meanwhile.
    pub fn approvals_done(&mut self) -> bool {
        self.approvals_reading.take() == Some(true)
    }

    /// Drops a decided approval from the list at once (the refresh confirms it).
    pub fn drop_approval(&mut self, id: &str) {
        self.approvals.retain(|a| a.id != id);
    }

    /// Whether the engine still lists this approval as open. A chat can keep the card of a decision whose event it
    /// missed (decided elsewhere, or while its screen was closed); the chat shows only the cards that are open.
    pub fn is_open(&self, id: &str) -> bool {
        self.approvals.iter().any(|a| a.id == id)
    }

    /// Shows a memory as kept ("active") or forgotten ("forgotten") at once; the engine's list comes after.
    pub fn set_memory_state(&mut self, id: &str, state: &str) {
        if let Some(m) = self.memories.iter_mut().find(|m| m.id == id) {
            m.state = if state == "active" {
                MemoryState::Active
            } else {
                MemoryState::Forgotten
            };
        }
    }

    /// The subscription accounts that are signed in: their limits are read again.
    pub fn subscription_ids(&self) -> Vec<String> {
        self.accounts
            .iter()
            .filter(|a| a.logged_in && matches!(a.kind, ProviderAccountKind::Subscription))
            .map(|a| a.id.clone())
            .collect()
    }

    pub fn agent(&self, id: &str) -> Option<&Agent> {
        self.agents.iter().find(|a| a.id == id)
    }

    /// An agent's hue as a tone for `face::hue`: the colour the person chose for it, else its place in the agents'
    /// order (the web's agentTone). Every face, chip, mention and series reads an agent's colour through here.
    pub fn tone(&self, id: Option<&str>) -> usize {
        let at = id.and_then(|id| self.agents.iter().position(|a| a.id == id));
        if at.is_some_and(|i| crate::crew::is_zorel(&self.agents[i])) {
            return ZOREL_TONE;
        }
        let color = at.and_then(|i| self.agents[i].color.as_deref());
        crate::hue::agent_hue(color, at.unwrap_or(0))
    }

    /// An agent's name, or Zorel's when there is none (the chat's assistant).
    pub fn agent_name(&self, id: Option<&str>) -> String {
        id.and_then(|id| self.agent(id))
            .map(|a| a.name.clone())
            .unwrap_or_else(|| rust_i18n::t!("app.name").into_owned())
    }

    /// The approvals the person decides: not Zorel's agent proposals (decided on their card in its conversation).
    pub fn needs_you(&self) -> Vec<Approval> {
        self.approvals
            .iter()
            .filter(|a| {
                let zorel = a
                    .agent_id
                    .as_deref()
                    .and_then(|id| self.agent(id))
                    .is_some_and(crate::crew::is_zorel);
                !(a.tool == "zorel_create_agent" && zorel)
            })
            .cloned()
            .collect()
    }

    pub fn chat(&self, id: &str) -> Option<&Chat> {
        self.chats.chats.iter().find(|c| c.id == id)
    }

    /// The approvals that wait on the person, in a project's scope (`None`: every project's).
    pub fn needs_you_in(&self, project: Option<&str>) -> Vec<Approval> {
        self.needs_you()
            .into_iter()
            .filter(|a| {
                let chat_project = self.chat(&a.chat_id).and_then(|c| c.project_id.as_deref());
                in_project(chat_project, project)
            })
            .collect()
    }

    /// The chats an agent works in now, in a project's scope (`None`: every project's).
    pub fn working_chats_in(&self, project: Option<&str>) -> Vec<(&ChatStatus, &Chat)> {
        self.working_chats()
            .into_iter()
            .filter(|(_, c)| in_project(c.project_id.as_deref(), project))
            .collect()
    }

    pub fn status(&self, chat_id: &str) -> Option<&ChatStatus> {
        self.chats.statuses.get(chat_id)
    }

    /// The chats an agent is working in now (a known chat whose turn runs), latest activity first. The one source for
    /// Home's "working" badge and its Working now section, so the two never disagree.
    pub fn working_chats(&self) -> Vec<(&ChatStatus, &Chat)> {
        let mut live: Vec<_> = self
            .chats
            .statuses
            .values()
            .filter(|s| matches!(s.state, ChatStatusState::Running))
            .filter_map(|s| self.chat(&s.chat_id).map(|c| (s, c)))
            .collect();
        live.sort_by(|a, b| {
            b.1.last_at
                .unwrap_or(b.1.created_at)
                .total_cmp(&a.1.last_at.unwrap_or(a.1.created_at))
        });
        live
    }
}

/// Whether a chat (its project, if any) belongs to the scope: every chat when the scope names no project, else only
/// that project's chats.
fn in_project(chat_project: Option<&str>, project: Option<&str>) -> bool {
    match project {
        None => true,
        Some(p) => chat_project == Some(p),
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::StoreData;
    use crate::types::{Approval, Chat, ChatStatus};

    fn chat(id: &str, project: Option<&str>) -> Chat {
        serde_json::from_value(json!({
            "access": null, "accountId": null, "agentIds": [], "agentWorktrees": {}, "createdAt": 1.0,
            "effort": null, "id": id, "lastAt": null, "learnedUntil": 0.0, "model": "m", "modelPinned": false, "visibility": "private", "people": [],
            "parentId": null, "position": null, "preview": null, "previewAgentId": null, "projectId": project,
            "resumeAt": null, "summary": "", "summaryUntil": 0.0, "title": "", "worktree": null
        }))
        .expect("a chat as the engine sends it")
    }

    fn running(chat_id: &str) -> ChatStatus {
        serde_json::from_value(json!({
            "agentId": null, "agentIds": [], "chatId": chat_id, "label": "", "state": "running",
            "unread": false, "updatedAt": 1.0, "waits": []
        }))
        .expect("a status as the engine sends it")
    }

    #[test]
    fn a_project_scope_counts_only_its_own_working_chats() {
        let mut store = StoreData::default();
        store.chats.chats = vec![
            chat("mine", Some("p1")),
            chat("theirs", Some("p2")),
            chat("loose", None),
        ];
        store.chats.statuses = ["mine", "theirs", "loose"]
            .into_iter()
            .map(|id| (id.to_string(), running(id)))
            .collect();
        let ids = |project| {
            let mut ids: Vec<String> = store
                .working_chats_in(project)
                .into_iter()
                .map(|(_, c)| c.id.clone())
                .collect();
            ids.sort();
            ids
        };
        assert_eq!(ids(Some("p1")), vec!["mine"]);
        assert_eq!(ids(None), vec!["loose", "mine", "theirs"]);
    }

    fn approval(id: &str) -> Approval {
        serde_json::from_value(json!({
            "actionLabel": null, "agentId": "agent-1", "alwaysKey": null, "args": "{}",
            "chatId": "chat-1", "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null,
            "expiresAt": 2.0, "id": id, "kind": "tool", "outcome": null, "preview": null,
            "proposal": null, "runStepId": null, "stepId": null, "summary": "Frontend asks to use full access",
            "title": null, "tool": "zorel_request_access", "turnId": null
        }))
        .expect("an approval as the engine sends it")
    }

    #[test]
    fn a_card_is_open_only_while_the_engine_lists_it() {
        let mut store = StoreData {
            approvals: vec![approval("a1")],
            ..Default::default()
        };
        assert!(store.is_open("a1"));
        // Decided: the refresh (or the drop at once) takes it off the list, so the chat stops showing its buttons.
        store.drop_approval("a1");
        assert!(!store.is_open("a1"));
        assert!(!store.is_open("never-seen"));
    }

    #[test]
    fn a_project_scope_lists_only_the_approvals_of_its_chats() {
        let mut store = StoreData {
            approvals: vec![approval("a1")],
            ..Default::default()
        };
        store.chats.chats = vec![chat("chat-1", Some("p1"))];
        let ids = |project| -> Vec<String> { store.needs_you_in(project).into_iter().map(|a| a.id).collect() };
        assert_eq!(ids(Some("p1")), vec!["a1"]);
        assert!(ids(Some("p2")).is_empty());
        assert_eq!(ids(None), vec!["a1"]);
    }
}
