// What waits for the person (the web app's src/features/inbox.tsx, labels.ts): which approvals are questions and which are a
// routine's "Ask me" step, how a card is worded in the interface language (a proposal from its data, since the engine's
// summary is English), and where a card says it lives (chat, project, age).
use std::borrow::Cow;

use rust_i18n::t;
use zorel_wire::types::{Approval, ApprovalKind, Phrase, ProposalOf, ProposedAgent};

/// A question in words (zorel_ask_user). A routine's "Ask me" step is not one: it is a yes or no.
pub fn is_question(a: &Approval) -> bool {
    matches!(a.kind, ApprovalKind::Question) && a.run_step_id.is_none()
}

/// A routine's "Ask me" step: a yes or no on the text the next steps get, which can be edited before it is approved.
pub fn is_ask_me(a: &Approval) -> bool {
    matches!(a.kind, ApprovalKind::Question) && a.run_step_id.is_some()
}

/// The names of a proposal's agents, as the cards list them.
fn names(agents: &[ProposedAgent]) -> String {
    agents.iter().map(|x| x.name.as_str()).collect::<Vec<_>>().join(", ")
}

/// A server phrase (an approval's title or consequence) in the interface language.
pub fn action_of(phrase: &Phrase) -> String {
    let params: Vec<(String, String)> = phrase
        .params
        .iter()
        .flatten()
        .map(|(name, value)| (name.clone(), value.as_str().to_string()))
        .collect();
    crate::i18n::phrase(phrase.key.as_str(), &params)
}

/// A card's title: a proposal worded from its data, else the server's own words for the request (`title`, in the
/// interface language), else the engine's summary, else "<agent> wants to use <tool>".
pub fn title(a: &Approval, by: &str) -> String {
    match &a.proposal {
        Some(ProposalOf::Create { agents }) if agents.len() == 1 => {
            t!("approval.proposesAgent", agent = by, name = names(agents)).into_owned()
        }
        Some(ProposalOf::Create { agents }) => t!(
            "approval.proposesTeam",
            agent = by,
            count = agents.len(),
            names = names(agents)
        )
        .into_owned(),
        Some(ProposalOf::Update { name }) => t!("approval.proposesChanges", agent = by, name = name).into_owned(),
        None if a.title.is_some() => {
            let action = action_of(a.title.as_ref().expect("checked by the guard"));
            t!("approval.wantsAction", agent = by, title = action).into_owned()
        }
        None if !a.summary.is_empty() => a.summary.clone(),
        None => t!("approval.wantsTo", agent = by, tool = a.tool).into_owned(),
    }
}

/// A decided card's short title: a proposal as "New agent: Rex" or "Changes to Rex", else the summary, else the tool.
pub fn receipt_title(a: &Approval) -> String {
    let short: Option<Cow<str>> = match (&a.proposal, a.tool.as_str()) {
        (Some(ProposalOf::Create { agents }), "zorel_create_agent") if agents.len() > 1 => {
            Some(t!("approval.newTeam", names = names(agents)))
        }
        (Some(ProposalOf::Create { agents }), "zorel_create_agent") => {
            Some(t!("approval.newAgent", name = names(agents)))
        }
        (Some(ProposalOf::Update { name }), "zorel_update_agent") => Some(t!("approval.changesTo", name = name)),
        _ => None,
    };
    match short {
        Some(text) => text.into_owned(),
        None if !a.summary.is_empty() => a.summary.clone(),
        None => a.tool.clone(),
    }
}

/// The line under a card's name: the chat's title, the project and the age, the ones known, joined with a dot.
pub fn context(chat: Option<&str>, project: Option<&str>, age: &str) -> String {
    [chat, project, Some(age)]
        .into_iter()
        .flatten()
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join(" · ")
}

/// What each Needs you tab counts. All is every waiting card; Approvals counts the Check cards too (a routine's write
/// that may have gone out is a yes-or-no for the person, as the web's inbox.tsx counts it); Questions is the questions.
#[derive(Debug, PartialEq, Eq)]
pub struct Counts {
    pub all: usize,
    pub approvals: usize,
    pub questions: usize,
}

/// The tab counts for the approvals and questions open now, and the Check cards that wait with them.
pub fn counts(approvals: &[Approval], checks: usize) -> Counts {
    let questions = approvals.iter().filter(|a| is_question(a)).count();
    Counts {
        all: approvals.len() + checks,
        approvals: approvals.len() - questions + checks,
        questions,
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;
    use zorel_wire::types::Approval;

    use super::{Counts, context, counts, is_ask_me, is_question, receipt_title, title};

    fn approval(kind: &str, step: Option<&str>, proposal: serde_json::Value, summary: &str, tool: &str) -> Approval {
        serde_json::from_value(json!({
            "actionLabel": null, "agentId": "agent-1", "alwaysKey": null, "args": "{\"options\":[\"Yes\"]}",
            "chatId": "chat-1", "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null,
            "expiresAt": 2.0, "id": "approval-1", "kind": kind, "outcome": null, "preview": null,
            "proposal": proposal, "runStepId": step, "stepId": null, "summary": summary, "title": null,
            "tool": tool, "turnId": null
        }))
        .expect("an approval as the engine sends it")
    }

    fn agent(name: &str) -> serde_json::Value {
        json!({
            "access": "workspace", "description": "", "instructions": "", "model": "claude-cli/sonnet", "name": name,
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "reason": "",
            "scope": "project", "title": ""
        })
    }

    #[test]
    fn a_routine_s_ask_me_step_is_not_a_question_in_words() {
        let words = approval("question", None, json!(null), "Which folder?", "zorel_ask_user");
        let ask_me = approval("question", Some("step-1"), json!(null), "Send it?", "routine");
        assert!(is_question(&words) && !is_ask_me(&words));
        assert!(!is_question(&ask_me) && is_ask_me(&ask_me));
    }

    #[test]
    fn a_proposal_is_worded_from_its_data_and_other_cards_from_the_summary() {
        let one = approval(
            "tool",
            None,
            json!({ "kind": "create", "agents": [agent("Rex")] }),
            "",
            "zorel_create_agent",
        );
        assert_eq!(
            title(&one, "Ana"),
            rust_i18n::t!("approval.proposesAgent", agent = "Ana", name = "Rex")
        );

        let team = approval(
            "tool",
            None,
            json!({ "kind": "create", "agents": [agent("Rex"), agent("Bia")] }),
            "English summary",
            "zorel_create_agent",
        );
        assert_eq!(
            title(&team, "Ana"),
            rust_i18n::t!("approval.proposesTeam", agent = "Ana", count = 2, names = "Rex, Bia")
        );

        let plain = approval("tool", None, json!(null), "Open the page", "browser");
        assert_eq!(title(&plain, "Ana"), "Open the page");
        let bare = approval("tool", None, json!(null), "", "browser");
        assert_eq!(
            title(&bare, "Ana"),
            rust_i18n::t!("approval.wantsTo", agent = "Ana", tool = "browser")
        );
    }

    #[test]
    fn a_decided_proposal_reads_as_its_short_title() {
        let new = approval(
            "tool",
            None,
            json!({ "kind": "create", "agents": [agent("Rex")] }),
            "",
            "zorel_create_agent",
        );
        assert_eq!(receipt_title(&new), rust_i18n::t!("approval.newAgent", name = "Rex"));
        let update = approval(
            "tool",
            None,
            json!({ "kind": "update", "name": "Rex" }),
            "",
            "zorel_update_agent",
        );
        assert_eq!(
            receipt_title(&update),
            rust_i18n::t!("approval.changesTo", name = "Rex")
        );
    }

    #[test]
    fn the_context_line_holds_only_what_is_known() {
        assert_eq!(
            context(Some("Plan"), Some("Zorel"), "2 min ago"),
            "Plan · Zorel · 2 min ago"
        );
        assert_eq!(context(Some("Plan"), None, "2 min ago"), "Plan · 2 min ago");
        assert_eq!(context(None, Some(""), ""), "");
    }

    #[test]
    fn the_tabs_count_the_checks_with_the_approvals_but_not_with_the_questions() {
        let ask = approval("tool", None, json!(null), "Read a note", "Read");
        let question = approval("question", None, json!(null), "Which one?", "zorel_ask_user");
        let open = [ask, question];
        assert_eq!(
            counts(&open, 0),
            Counts {
                all: 2,
                approvals: 1,
                questions: 1
            }
        );
        // A Check card is a write to decide, so it joins All and Approvals, never Questions.
        assert_eq!(
            counts(&open, 2),
            Counts {
                all: 4,
                approvals: 3,
                questions: 1
            }
        );
        assert_eq!(
            counts(&[], 1),
            Counts {
                all: 1,
                approvals: 1,
                questions: 0
            }
        );
    }

    #[test]
    fn a_request_card_is_worded_by_the_server_in_the_interface_language() {
        // The engine's summary is English; the server's own title for the request is translated here.
        let mut access = approval(
            "tool",
            None,
            json!(null),
            "Frontend asks to use full access",
            "zorel_request_access",
        );
        access.title = serde_json::from_value(json!({
            "key": "approval.titles.accessHosts",
            "params": { "sites": "registry.npmjs.org" }
        }))
        .expect("a phrase");
        // The card is the whole sentence with the agent's name, in the current language (no global switch here).
        let action = rust_i18n::t!("approval.titles.accessHosts", sites = "registry.npmjs.org").into_owned();
        let expected = rust_i18n::t!("approval.wantsAction", agent = "Frontend", title = action).into_owned();
        assert_eq!(title(&access, "Frontend"), expected);
        assert!(
            expected.starts_with("Frontend "),
            "the agent's name leads the card: {expected}"
        );
        assert!(expected.contains("registry.npmjs.org"));
    }
}
