// The agents' rules the screens decide with (the web app's src/features/{agent, agent-work, agent-copies, failover, teams,
// used-by, skill-agents, permissions}): backup models and the terms of two subscriptions, the chat "Chat with" continues,
// what a saved version changed, a team's reach and members, which agents a skill reaches, and what a grant amounts to.
// Works on the wire types and JSON, so the rules are tested without a window.
use serde_json::{Value, json};

use crate::types::{
    Agent, AgentMemory, AgentPermissions, AgentPermissionsGrantsValue, AgentTeam, Chat, ModelInfo, ModelInfoKind,
    ProviderAccount,
};

/// A backup model as the profile edits it: the model and the account it runs on (None: the provider's default).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Target {
    pub model: String,
    pub account_id: Option<String>,
}

impl Target {
    /// The contract's FailoverTarget, as a payload.
    pub fn json(&self) -> Value {
        json!({ "model": self.model, "accountId": self.account_id })
    }
}

/// The contract's cap on backup models (MAX_FAILOVER).
pub const MAX_BACKUPS: usize = 8;

/// The model a new backup starts on: the first ready model no target uses yet (a copy of the primary is useless), else
/// the primary again. Ready models come first, as in the list the picker shows.
pub fn fresh_target(primary: &str, list: &[Target], models: &[ModelInfo]) -> Target {
    let mut ready: Vec<&ModelInfo> = models.iter().filter(|m| !m.id.ends_with('…')).collect();
    ready.sort_by_key(|m| !m.available);
    let used = |id: &str| id == primary || list.iter().any(|t| t.model == id);
    let model = ready
        .iter()
        .find(|m| !used(&m.id))
        .map_or_else(|| primary.to_string(), |m| m.id.clone());
    Target {
        model,
        account_id: None,
    }
}

/// The provider whose subscription accounts the terms are about (ACCOUNT_OF_MODEL): Claude Code and Codex.
fn account_provider(model: &str) -> Option<&'static str> {
    match model.split('/').next()? {
        "claude-cli" => Some("claude"),
        "codex-cli" => Some("codex"),
        _ => None,
    }
}

/// True while the chain mixes two subscription accounts of one provider and the terms aren't accepted yet: the warning
/// shows, and Save waits for it. A target without an account counts as the provider's default one.
pub fn terms_pending(primary: &Target, list: &[Target], accounts: &[ProviderAccount], accepted: bool) -> bool {
    if accepted {
        return false;
    }
    let mut seen: Vec<(&'static str, Vec<String>)> = Vec::new();
    for target in std::iter::once(primary).chain(list) {
        let Some(provider) = account_provider(&target.model) else {
            continue;
        };
        let id = target
            .account_id
            .clone()
            .or_else(|| {
                accounts
                    .iter()
                    .find(|a| a.provider == provider && a.is_default)
                    .map(|a| a.id.clone())
            })
            .unwrap_or_else(|| format!("{provider}-default"));
        match seen.iter_mut().find(|(p, _)| *p == provider) {
            Some((_, ids)) if !ids.contains(&id) => ids.push(id),
            Some(_) => {}
            None => seen.push((provider, vec![id])),
        }
    }
    seen.iter().any(|(_, ids)| ids.len() > 1)
}

/// Whether a backup model is charged by usage (an API model, not a subscription).
pub fn is_per_token(model: &str, models: &[ModelInfo]) -> bool {
    let provider = model.split('/').next().unwrap_or_default();
    models
        .iter()
        .find(|m| m.provider == provider)
        .is_some_and(|m| matches!(m.kind, ModelInfoKind::Api))
}

/// The chat "Chat with" continues: the agent's latest chat where it is the only member, that is not a task (titled
/// "Name: …") nor a routine's ("… (routine)"). None: start a new one.
pub fn direct_chat<'a>(chats: &'a [Chat], agent: &Agent) -> Option<&'a Chat> {
    let task = format!("{}: ", agent.name);
    let mut mine: Vec<&Chat> = chats.iter().filter(|c| c.agent_ids.contains(&agent.id)).collect();
    mine.sort_by(|a, b| {
        b.last_at
            .unwrap_or(b.created_at)
            .total_cmp(&a.last_at.unwrap_or(a.created_at))
    });
    mine.into_iter()
        .find(|c| c.agent_ids.len() == 1 && !c.title.starts_with(&task) && !c.title.ends_with("(routine)"))
}

/// The profile fields that differ between a version and the one before it, in the order given (the history's list).
pub fn changed_fields(now: &Value, before: &Value, fields: &[&'static str]) -> Vec<&'static str> {
    fields
        .iter()
        .copied()
        .filter(|f| now.get(*f) != before.get(*f))
        .collect()
}

/// The agents a team can hold: teammates (not Zorel's own, not archived) that are global or in the team's project.
pub fn team_reach<'a>(agents: &'a [Agent], team_project: Option<&str>) -> Vec<&'a Agent> {
    agents
        .iter()
        .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
        .filter(|a| a.project_id.is_none() || a.project_id.as_deref() == team_project)
        .collect()
}

/// A member ticked or unticked: a new one joins at the end, so the order the person set stays.
pub fn toggle_member(ids: &[String], id: &str, on: bool) -> Vec<String> {
    let mut out: Vec<String> = ids.iter().filter(|x| x.as_str() != id).cloned().collect();
    if on {
        out.push(id.to_string());
    }
    out
}

/// A member moved one place up or down (None when it can't move that way).
pub fn move_member(ids: &[String], index: usize, up: bool) -> Option<Vec<String>> {
    let to = if up { index.checked_sub(1)? } else { index + 1 };
    if index >= ids.len() || to >= ids.len() {
        return None;
    }
    let mut out = ids.to_vec();
    out.swap(index, to);
    Some(out)
}

/// The agents a skill reaches, as the list shows them: everyone (no agents picked), nobody left (every picked agent is
/// gone), or these agents' names.
#[derive(Debug, PartialEq, Eq)]
pub enum UsedBy {
    All,
    None,
    Some(Vec<String>),
}

pub fn used_by(ids: &[String], team: &[Agent]) -> UsedBy {
    if ids.is_empty() {
        return UsedBy::All;
    }
    let names: Vec<String> = team
        .iter()
        .filter(|a| a.builtin.is_none() && a.archived_at.is_none() && ids.contains(&a.id))
        .map(|a| a.name.clone())
        .collect();
    if names.is_empty() {
        UsedBy::None
    } else {
        UsedBy::Some(names)
    }
}

/// A teammate: not built in and not archived (the web's isTeammate).
fn teammate(a: &Agent) -> bool {
    a.builtin.is_none() && a.archived_at.is_none()
}

/// The agents a skill names that are still teammates: what can be written back.
fn active(ids: &[String], team: &[Agent]) -> Vec<String> {
    ids.iter()
        .filter(|id| team.iter().any(|a| teammate(a) && &a.id == *id))
        .cloned()
        .collect()
}

/// The most agents a skill can name (the contract's limit).
const MAX_AGENTS: usize = 50;

/// The teammate that keeps a chat from learning: one that doesn't learn (its memory is "read") and shares a chat with
/// this agent. A chat learns only when every agent in it does (the web's notLearning; the engine's rule).
pub fn not_learning<'a>(agent: &str, team: &'a [Agent], chats: &[Chat]) -> Option<&'a Agent> {
    let agent_id = agent.to_owned();
    team.iter().filter(|a| teammate(a)).find(|other| {
        other.id != agent
            && other.memory == AgentMemory::Read
            && chats
                .iter()
                .any(|c| c.agent_ids.contains(&agent_id) && c.agent_ids.contains(&other.id))
    })
}

/// Whether an agent sees a skill: a skill that names no agent is everyone's (the web's `sees`).
pub fn sees(ids: &[String], agent: &str) -> bool {
    ids.is_empty() || ids.iter().any(|id| id == agent)
}

/// "Use it": the agent added to the teammates the skill already names (the web's withAgent).
pub fn with_agent(ids: &[String], agent: &str, team: &[Agent]) -> Vec<String> {
    let mut out = active(ids, team);
    if !out.iter().any(|id| id == agent) {
        out.push(agent.to_string());
    }
    out
}

/// "Stop using" for one agent: the others written out (the web's withoutAgent). None when nobody else would be left
/// (an empty list would mean everyone) or the list would pass the limit: the person edits the skill instead. A skill
/// that names no agent reaches the teammates its scope reaches (a project's: its own agents and the global ones).
pub fn without_agent(ids: &[String], agent: &str, team: &[Agent], scope: Option<&str>) -> Option<Vec<String>> {
    let project = scope.and_then(|s| s.strip_prefix("project:"));
    let rest: Vec<String> = if ids.is_empty() {
        team.iter()
            .filter(|a| {
                teammate(a) && (project.is_none() || a.project_id.is_none() || a.project_id.as_deref() == project)
            })
            .map(|a| a.id.clone())
            .collect()
    } else {
        active(ids, team)
    };
    let rest: Vec<String> = rest.into_iter().filter(|id| id != agent).collect();
    (!rest.is_empty() && rest.len() <= MAX_AGENTS).then_some(rest)
}

/// The picked agents that are no longer active (removed or archived): the engine refuses them, so they must be unticked.
pub fn gone(ids: &[String], team: &[Agent]) -> Vec<String> {
    ids.iter()
        .filter(|id| {
            !team
                .iter()
                .any(|a| a.builtin.is_none() && a.archived_at.is_none() && &a.id == *id)
        })
        .cloned()
        .collect()
}

/// What the permissions amount to on a card: web search and the own browser (one each) and the connectors not off.
pub fn powers_count(p: &AgentPermissions) -> usize {
    let connectors = p
        .grants
        .values()
        .filter(|g| !matches!(g, AgentPermissionsGrantsValue::None))
        .count();
    usize::from(p.web) + usize::from(p.browser) + connectors
}

/// A team's agents, in its order, that are in reach (the members a team keeps when saved).
pub fn team_members(team: &AgentTeam, reach: &[&Agent]) -> Vec<String> {
    team.agent_ids
        .iter()
        .filter(|id| reach.iter().any(|a| &a.id == *id))
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn target(model: &str, account: Option<&str>) -> Target {
        Target {
            model: model.into(),
            account_id: account.map(str::to_string),
        }
    }

    fn account(id: &str, provider: &str, default: bool) -> ProviderAccount {
        serde_json::from_value(json!({
            "id": id, "label": id, "kind": "subscription", "provider": provider, "isDefault": default,
            "installed": true, "loggedIn": true, "loggingIn": false, "identity": null, "limitedUntil": null,
            "usage": null, "createdAt": 0
        }))
        .expect("an account")
    }

    fn model(id: &str, available: bool) -> ModelInfo {
        serde_json::from_value(json!({
            "id": id, "provider": id.split('/').next().unwrap_or(""), "kind": "subscription",
            "available": available, "hint": "", "name": null, "note": null
        }))
        .expect("a model")
    }

    #[test]
    fn two_subscriptions_of_one_provider_need_the_terms() {
        let accounts = [account("work", "claude", false), account("home", "claude", true)];
        let primary = target("claude-cli/sonnet", None);
        // Same account (the default one, written out or not): no warning.
        assert!(!terms_pending(
            &primary,
            &[target("claude-cli/opus", Some("home"))],
            &accounts,
            false
        ));
        // Another account of the same provider: the warning, until accepted.
        let other = [target("claude-cli/opus", Some("work"))];
        assert!(terms_pending(&primary, &other, &accounts, false));
        assert!(!terms_pending(&primary, &other, &accounts, true));
        // A different provider is no conflict.
        assert!(!terms_pending(
            &primary,
            &[target("codex-cli/default", None)],
            &accounts,
            false
        ));
    }

    #[test]
    fn a_new_backup_is_the_first_model_no_target_uses_ready_ones_first() {
        let models = [
            model("claude-cli/sonnet", true),
            model("codex-cli/default", false),
            model("claude-cli/opus", true),
        ];
        assert_eq!(fresh_target("claude-cli/sonnet", &[], &models).model, "claude-cli/opus");
        // The ready ones are used up: the next model in the list, as the web's picker lists it.
        let used = [target("claude-cli/opus", None)];
        assert_eq!(
            fresh_target("claude-cli/sonnet", &used, &models).model,
            "codex-cli/default"
        );
        // Everything in use: the primary again (a copy is the least bad).
        let all = [target("claude-cli/opus", None), target("codex-cli/default", None)];
        assert_eq!(
            fresh_target("claude-cli/sonnet", &all, &models).model,
            "claude-cli/sonnet"
        );
    }

    #[test]
    fn chat_with_continues_the_latest_one_to_one_chat_that_is_not_a_task_or_routine() {
        let agent: Agent = serde_json::from_value(json!({
            "id": "a1", "projectId": null, "name": "Atlas", "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent");
        let chat = |id: &str, title: &str, agents: &[&str], last: f64| -> Chat {
            serde_json::from_value(json!({
                "id": id, "projectId": null, "agentIds": agents, "title": title, "parentId": null, "accountId": null,
                "effort": null, "access": null, "model": "claude-cli/sonnet", "modelPinned": false, "visibility": "private", "people": [], "summary": "", "summaryUntil": 0,
                "learnedUntil": 0, "failover": null, "position": null, "worktree": null, "agentWorktrees": {},
                "resumeAt": null, "preview": null, "lastAt": last, "createdAt": 0
            }))
            .expect("a chat")
        };
        let chats = [
            chat("task", "Atlas: review", &["a1"], 9.),
            chat("routine", "Daily (routine)", &["a1"], 8.),
            chat("team", "Plans", &["a1", "a2"], 7.),
            chat("mine", "Ideas", &["a1"], 5.),
            chat("older", "Old", &["a1"], 1.),
        ];
        assert_eq!(direct_chat(&chats, &agent).map(|c| c.id.as_str()), Some("mine"));
        assert!(direct_chat(&chats[..3], &agent).is_none());
    }

    #[test]
    fn a_version_lists_only_the_fields_that_changed() {
        let now = json!({ "name": "Atlas", "title": "Lead", "model": "claude-cli/opus" });
        let before = json!({ "name": "Atlas", "title": "Dev", "model": "claude-cli/sonnet" });
        assert_eq!(
            changed_fields(&now, &before, &["name", "title", "model", "access"]),
            ["title", "model"]
        );
        assert!(changed_fields(&now, &now, &["name", "title"]).is_empty());
    }

    #[test]
    fn members_move_and_toggle_without_losing_the_order() {
        let ids: Vec<String> = ["a", "b", "c"].iter().map(|s| s.to_string()).collect();
        assert_eq!(toggle_member(&ids, "d", true), ["a", "b", "c", "d"]);
        assert_eq!(toggle_member(&ids, "b", false), ["a", "c"]);
        assert_eq!(
            move_member(&ids, 2, true),
            Some(vec!["a".into(), "c".into(), "b".into()])
        );
        assert_eq!(move_member(&ids, 0, true), None);
        assert_eq!(move_member(&ids, 2, false), None);
    }

    #[test]
    fn a_skill_reads_as_everyone_nobody_or_its_agents() {
        let team: Vec<Agent> = vec![
            serde_json::from_value(json!({
                "id": "a1", "projectId": null, "name": "Atlas", "title": "", "description": "", "instructions": "",
                "model": "m", "accountId": null, "effort": null, "failover": [], "access": "ask",
                "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
                "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
            }))
            .expect("an agent"),
        ];
        assert_eq!(used_by(&[], &team), UsedBy::All);
        assert_eq!(used_by(&["gone".into()], &team), UsedBy::None);
        assert_eq!(used_by(&["a1".into()], &team), UsedBy::Some(vec!["Atlas".into()]));
        assert_eq!(gone(&["a1".into(), "gone".into()], &team), ["gone"]);
    }

    fn member(id: &str, project: Option<&str>) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": project, "name": id, "title": "", "description": "", "instructions": "",
            "model": "m", "accountId": null, "effort": null, "failover": [], "access": "ask",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    #[test]
    fn a_chat_learns_only_when_every_agent_in_it_does() {
        let mut quiet = member("b", None);
        quiet.memory = AgentMemory::Read;
        let team = vec![member("a", None), quiet, member("c", None)];
        let chat = |agents: &[&str]| -> Chat {
            serde_json::from_value(json!({
                "id": "x", "projectId": null, "agentIds": agents, "title": "", "parentId": null, "accountId": null,
                "effort": null, "access": null, "model": "m", "modelPinned": false, "visibility": "private", "people": [], "summary": "", "summaryUntil": 0, "learnedUntil": 0,
                "failover": null, "position": null, "worktree": null, "agentWorktrees": {}, "resumeAt": null,
                "preview": null, "lastAt": 0, "createdAt": 0
            }))
            .expect("a chat")
        };
        let chats = vec![chat(&["a", "b"]), chat(&["c"])];
        assert_eq!(
            not_learning("a", &team, &chats).map(|x| x.id.as_str()),
            Some("b"),
            "shared with a quiet one"
        );
        assert!(not_learning("c", &team, &chats).is_none(), "no chat with a quiet agent");
        assert!(
            not_learning("b", &team, &chats).is_none(),
            "the quiet agent itself is not the blocker"
        );
    }

    #[test]
    fn a_skill_is_used_and_stopped_one_agent_at_a_time() {
        let ids = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let team = vec![member("a", Some("p1")), member("b", Some("p2")), member("c", None)];
        assert!(sees(&[], "a") && sees(&ids(&["a"]), "a") && !sees(&ids(&["a"]), "b"));
        assert_eq!(
            with_agent(&ids(&["a", "gone"]), "b", &team),
            ids(&["a", "b"]),
            "removed agents are dropped"
        );
        assert_eq!(with_agent(&ids(&["a"]), "a", &team), ids(&["a"]), "no duplicate");
        assert_eq!(without_agent(&ids(&["a", "b"]), "a", &team, None), Some(ids(&["b"])));
        assert_eq!(
            without_agent(&ids(&["a"]), "a", &team, None),
            None,
            "nobody left: edit the skill instead"
        );
        assert_eq!(
            without_agent(&[], "a", &team, None),
            Some(ids(&["b", "c"])),
            "everyone is everyone but the agent"
        );
        assert_eq!(
            without_agent(&[], "a", &team, Some("project:p1")),
            Some(ids(&["c"])),
            "a project's skill reaches its agents and the global ones"
        );
    }
}
