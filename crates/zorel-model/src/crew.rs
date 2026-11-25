// Who a new chat starts with (the web app's src/features/agent-options.ts): the agents that can be called here, a
// project's crew, the agent used last, and who a message names with "@handle" (they join the chat before it is sent).
// Works on ids and names so the rules are tested without whole agents.
use crate::types::{Agent, AgentBuiltin, AgentTeam, Chat};

/// A chat holds 8 agents (NewChat/ChatPatch agentIds).
pub const CHAT_MEMBERS_MAX: usize = 8;

/// A project holds 8 agents it adds from the global list (ProjectPatch agentIds).
pub const PROJECT_AGENTS_MAX: usize = 8;

/// Zorel, the built-in teammate (always there; builds and tunes the team).
pub fn is_zorel(a: &Agent) -> bool {
    matches!(a.builtin, Some(AgentBuiltin::Zorel))
}

/// Agents that can be picked for a chat in a project: teammates only (not Zorel, which is not selectable, and not the
/// hidden Installer), not archived, global or this project's.
pub fn callable<'a>(agents: &'a [Agent], project_id: Option<&str>) -> Vec<&'a Agent> {
    agents
        .iter()
        .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
        .filter(|a| a.project_id.is_none() || a.project_id.as_deref() == project_id)
        .collect()
}

/// Teams in reach of a project: global or its own.
pub fn teams_in<'a>(teams: &'a [AgentTeam], project_id: Option<&str>) -> Vec<&'a AgentTeam> {
    teams
        .iter()
        .filter(|t| t.project_id.is_none() || t.project_id.as_deref() == project_id)
        .collect()
}

/// A project's crew: the agents whose project it is, then the agents the project adds (its `agentIds`, in their order),
/// then the members of the teams whose project it is, once each. Built-in agents (Zorel, the Installer) and archived ones
/// never take part, and an added or team member must be global or this project's, as `callable` requires. Not capped:
/// a chat starts with at most CHAT_MEMBERS_MAX.
pub fn project_crew(
    project_id: &str,
    project_agent_ids: &[String],
    agents: &[Agent],
    teams: &[AgentTeam],
) -> Vec<String> {
    let takes_part = |a: &Agent| a.builtin.is_none() && a.archived_at.is_none();
    let reachable = |id: &str| {
        agents
            .iter()
            .any(|a| a.id == id && takes_part(a) && a.project_id.as_deref().is_none_or(|p| p == project_id))
    };
    let mut out: Vec<String> = agents
        .iter()
        .filter(|a| takes_part(a) && a.project_id.as_deref() == Some(project_id))
        .map(|a| a.id.clone())
        .collect();
    for id in project_agent_ids {
        if reachable(id) && !out.contains(id) {
            out.push(id.clone());
        }
    }
    for team in teams.iter().filter(|t| t.project_id.as_deref() == Some(project_id)) {
        for id in &team.agent_ids {
            if reachable(id) && !out.contains(id) {
                out.push(id.clone());
            }
        }
    }
    out
}

/// The project's agentIds with one more agent added, or None when it is there already or the list is full (8, the
/// engine's limit on a project's agents).
pub fn with_project_agent(current: &[String], id: &str) -> Option<Vec<String>> {
    if current.iter().any(|c| c == id) || current.len() >= PROJECT_AGENTS_MAX {
        return None;
    }
    Some(current.iter().cloned().chain(std::iter::once(id.to_string())).collect())
}

/// The project's agentIds without this agent.
pub fn without_project_agent(current: &[String], id: &str) -> Vec<String> {
    current.iter().filter(|c| c.as_str() != id).cloned().collect()
}

/// Who answers a new chat when nobody was picked and no crew is set: the agent used last outside a project. Inside a
/// project nobody is picked for it: a project's chat starts with its crew, or with an agent someone chose here.
pub fn default_answer(project_id: Option<&str>, chats: &[&Chat], callable: &[&str]) -> Option<String> {
    if project_id.is_some() {
        return None;
    }
    last_used(chats, callable)
}

/// The agent used last: the first callable agent of the most recent chat that has one, else the first callable.
pub fn last_used(chats: &[&Chat], callable: &[&str]) -> Option<String> {
    let mut recent: Vec<&&Chat> = chats.iter().collect();
    recent.sort_by(|a, b| {
        b.last_at
            .unwrap_or(b.created_at)
            .total_cmp(&a.last_at.unwrap_or(a.created_at))
    });
    recent
        .iter()
        .flat_map(|c| c.agent_ids.iter())
        .find(|id| callable.contains(&id.as_str()))
        .cloned()
        .or_else(|| callable.first().map(|s| s.to_string()))
}

/// How a message names an agent or a team: its name without accents, lowercased, runs of other characters as "-".
pub fn handle_of(name: &str) -> String {
    let plain = crate::search::fold(name);
    let mut out = String::new();
    for c in plain.chars() {
        if c.is_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    out.trim_matches('-').to_string()
}

/// The "@handle"s a message names, in order (contracts MENTION_RE), leaving out code in backticks.
pub fn mentions(text: &str) -> Vec<String> {
    let prose = strip_code(text);
    let chars: Vec<char> = prose.chars().collect();
    let mut out = Vec::new();
    let word = |c: char| c.is_alphanumeric() || c == '_' || c == '-';
    for (i, &c) in chars.iter().enumerate() {
        let after_word = i > 0 && (chars[i - 1].is_alphanumeric() || matches!(chars[i - 1], '_' | '.' | '-'));
        if c != '@' || after_word || !chars.get(i + 1).is_some_and(|c| c.is_alphanumeric()) {
            continue;
        }
        let handle: String = chars[i + 1..].iter().take_while(|c| word(**c)).collect();
        out.push(handle);
    }
    out
}

fn strip_code(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('`') {
        out.push_str(&rest[..start]);
        let fence = rest[start..].starts_with("```");
        let open = if fence { 3 } else { 1 };
        let close = if fence { "```" } else { "`" };
        match rest[start + open..].find(close) {
            Some(end) => {
                out.push(' ');
                rest = &rest[start + open + end + close.len()..];
            }
            None => {
                out.push_str(&rest[start..]);
                rest = "";
            }
        }
    }
    out.push_str(rest);
    out
}

/// Who a message names that must join the chat first: callable agents (by handle) and teams' callable members, not
/// members yet, once each, in the order named.
pub fn to_join(text: &str, members: &[String], callable: &[(&str, &str)], teams: &[(&str, &[String])]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for handle in mentions(text) {
        let key = crate::search::fold(&handle);
        let named: Vec<&str> = match callable.iter().find(|(_, name)| handle_of(name) == key) {
            Some((id, _)) => vec![*id],
            None => teams
                .iter()
                .find(|(name, _)| handle_of(name) == key)
                .map(|(_, ids)| {
                    ids.iter()
                        .map(String::as_str)
                        .filter(|id| callable.iter().any(|(c, _)| c == id))
                        .collect()
                })
                .unwrap_or_default(),
        };
        for id in named {
            if !members.iter().any(|m| m == id) && !out.iter().any(|o| o == id) {
                out.push(id.to_string());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(v: &[&str]) -> Vec<String> {
        v.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn handles_drop_accents_and_join_words() {
        assert_eq!(handle_of("Atlas"), "atlas");
        assert_eq!(handle_of("Revisão de Código!"), "revisao-de-codigo");
    }

    #[test]
    fn mentions_skip_code_and_emails() {
        assert_eq!(
            mentions("@atlas look `@nova` and gus@mail.com, ```@x``` @Órion"),
            ["atlas", "Órion"]
        );
    }

    fn agent_in(id: &str, project: Option<&str>, builtin: Option<&str>) -> Agent {
        let mut a = agent(id, builtin);
        a.project_id = project.map(String::from);
        a
    }

    fn team_in(id: &str, project: Option<&str>, members: &[&str]) -> AgentTeam {
        serde_json::from_value(serde_json::json!({
            "id": id, "projectId": project, "name": id, "handle": id, "agentIds": members,
            "createdAt": 0.0, "updatedAt": 0.0
        }))
        .expect("a team as the engine sends it")
    }

    #[test]
    fn a_crew_is_the_projects_agents_then_its_teams_members_once() {
        let agents = [
            agent_in("a", Some("p"), None),
            agent_in("b", Some("p"), None),
            agent_in("g", None, None),
            agent_in("z", Some("p"), Some("zorel")),
            agent_in("c", Some("other"), None),
        ];
        let teams = [
            team_in("t1", Some("p"), &["b", "g", "z", "c"]),
            team_in("t2", Some("other"), &["a"]),
        ];
        assert_eq!(project_crew("p", &[], &agents, &teams), ["a", "b", "g"]);
    }

    #[test]
    fn a_crew_takes_the_agents_the_project_adds_after_its_own_and_before_the_teams() {
        let agents = [
            agent_in("a", Some("p"), None),
            agent_in("g", None, None),
            agent_in("o", Some("other"), None),
            agent_in("t", None, None),
            agent_in("z", None, Some("zorel")),
        ];
        let teams = [team_in("t1", Some("p"), &["t", "a"])];
        let added = ids(&["z", "o", "missing", "g", "g"]);
        // Zorel, another project's agent and an unknown id never join; a global one joins once.
        assert_eq!(project_crew("p", &added, &agents, &teams), ["a", "g", "t"]);
    }

    #[test]
    fn an_added_agent_is_listed_once_and_the_list_holds_eight() {
        let current = ids(&["a", "b"]);
        assert_eq!(with_project_agent(&current, "c"), Some(ids(&["a", "b", "c"])));
        assert_eq!(with_project_agent(&current, "a"), None, "already there");
        let full: Vec<String> = (0..PROJECT_AGENTS_MAX).map(|i| format!("x{i}")).collect();
        assert_eq!(with_project_agent(&full, "new"), None, "a ninth does not fit");
        assert_eq!(without_project_agent(&current, "a"), ids(&["b"]));
    }

    #[test]
    fn a_project_without_a_crew_starts_with_nobody_but_outside_one_the_last_agent_used() {
        let callable = ["a1", "n1"];
        assert_eq!(
            default_answer(Some("p"), &[], &callable),
            None,
            "no pick inside a project"
        );
        assert_eq!(
            default_answer(None, &[], &callable),
            Some("a1".into()),
            "the first callable when none was used"
        );
        assert_eq!(default_answer(None, &[], &[]), None, "no agents at all");
    }

    #[test]
    fn named_agents_and_teams_join_once() {
        let callable = [("a1", "Atlas"), ("n1", "Nova"), ("r1", "Rosa")];
        let team = ids(&["n1", "r1", "gone"]);
        let teams = [("Reviewers", team.as_slice())];
        let joined = to_join("@nova and @reviewers, @atlas", &ids(&["a1"]), &callable, &teams);
        assert_eq!(joined, ["n1", "r1"]);
    }

    fn agent(id: &str, builtin: Option<&str>) -> Agent {
        serde_json::from_value(serde_json::json!({
            "id": id, "projectId": null, "name": id, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "ask",
            "permissions": { "web": false, "browser": false, "grants": {}, "always": [] }, "builtin": builtin,
            "archivedAt": null, "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "none",
            "createdAt": 0.0
        }))
        .expect("an agent as the engine sends it")
    }

    #[test]
    fn zorel_and_the_installer_are_not_selectable() {
        let agents = [
            agent("ana", None),
            agent("zorel", Some("zorel")),
            agent("installer", Some("installer")),
        ];
        let ids: Vec<&str> = callable(&agents, None).iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["ana"]);
        let mut store = crate::store::StoreData::default();
        store.agents = agents.to_vec();
        assert_eq!(store.tone(Some("zorel")), crate::store::ZOREL_TONE);
        assert_ne!(store.tone(Some("ana")), crate::store::ZOREL_TONE);
    }
}
