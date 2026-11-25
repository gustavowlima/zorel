// People and shared channels (spec 030): who is on a team server, who owns a channel, and the edits the members panel
// and the Novo canal dialog make to a channel's people. Pure: no GPUI, tested here.
use serde_json::{Value, json};

use crate::types::{Approval, Chat, ChatPerson, ChatPersonRole, ChatVisibility};

/// One person of a team server (`GET /api/team`).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Person {
    pub id: String,
    pub name: String,
}

/// The team's answer read: the caller's id and the people, in the server's order. Anything else is None / empty.
pub fn parse_team(team: &Value) -> (Option<String>, Vec<Person>) {
    let me = team["me"]["id"].as_str().map(str::to_string);
    let people = team["members"]
        .as_array()
        .map(|all| {
            all.iter()
                .filter_map(|m| {
                    Some(Person {
                        id: m["userId"].as_str()?.to_string(),
                        name: m["name"].as_str().unwrap_or_default().to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    (me, people)
}

/// A person's initials for their avatar: the first letters of the first and last words, upper case ("Ana Souza" → "AS").
pub fn initials(name: &str) -> String {
    let words: Vec<&str> = name.split_whitespace().collect();
    let letter = |w: Option<&&str>| w.and_then(|w| w.chars().next()).map(|c| c.to_uppercase().to_string());
    match words.len() {
        0 => String::new(),
        1 => words[0].chars().take(2).flat_map(char::to_uppercase).collect(),
        _ => [letter(words.first()), letter(words.last())]
            .into_iter()
            .flatten()
            .collect(),
    }
}

/// Whether the chat is a shared channel.
pub fn is_shared(chat: &Chat) -> bool {
    matches!(chat.visibility, ChatVisibility::Shared)
}

/// Whether `me` owns the channel: a shared channel's owners, and anyone in a private one that is theirs (the engine only
/// lists a private channel to its creator).
pub fn owns(chat: &Chat, me: Option<&str>) -> bool {
    let Some(me) = me else { return false };
    if !is_shared(chat) {
        return true;
    }
    chat.people
        .iter()
        .any(|p| p.person_id == me && p.role == ChatPersonRole::Owner)
}

/// Whether `me` may decide an approval asked by `requester`: its requester; a routine's (none) goes to the channel's
/// owners (`people`; none listed: a private channel, mine). Without a person (one computer), everything is mine.
pub fn may_decide(requester: Option<&str>, me: Option<&str>, people: &[ChatPerson]) -> bool {
    let Some(me) = me else { return true };
    if let Some(r) = requester {
        return r == me;
    }
    let mut owners = people.iter().filter(|p| p.role == ChatPersonRole::Owner).peekable();
    owners.peek().is_none() || owners.any(|p| p.person_id == me)
}

/// A team person's name by id (None: not on the team list).
pub fn name_of<'a>(people: &'a [Person], id: &str) -> Option<&'a str> {
    people.iter().find(|p| p.id == id).map(|p| p.name.as_str())
}

/// A chat's open approvals split for `me`: the ones I decide (`may_decide` against the channel's `chat_people`), and the
/// names of the people the others wait on, once each, in order (None: a person the team list doesn't know).
pub fn split_waiting(
    approvals: Vec<Approval>,
    me: Option<&str>,
    chat_people: &[ChatPerson],
    people: &[Person],
) -> (Vec<Approval>, Vec<Option<String>>) {
    let (mine, others): (Vec<_>, Vec<_>) = approvals
        .into_iter()
        .partition(|a| may_decide(a.person_id.as_deref(), me, chat_people));
    let mut names: Vec<Option<String>> = Vec::new();
    for a in &others {
        let name = a
            .person_id
            .as_deref()
            .and_then(|id| name_of(people, id))
            .map(str::to_string);
        if !names.contains(&name) {
            names.push(name);
        }
    }
    (mine, names)
}

/// The people list after `person` is ticked (joins as a member) or unticked (leaves). Owners are never dropped by an
/// unticked row: the creator stays an owner, as the engine keeps it.
pub fn with_member(people: &[ChatPerson], person: &str, on: bool) -> Vec<ChatPerson> {
    let mut out: Vec<ChatPerson> = people.to_vec();
    let at = out.iter().position(|p| p.person_id == person);
    match (on, at) {
        (true, None) => out.push(ChatPerson {
            person_id: person.to_string(),
            role: ChatPersonRole::Member,
        }),
        (false, Some(i)) if out[i].role != ChatPersonRole::Owner => {
            out.remove(i);
        }
        _ => {}
    }
    out
}

/// The people list with `person`'s role changed (an owner or a member).
pub fn with_role(people: &[ChatPerson], person: &str, role: ChatPersonRole) -> Vec<ChatPerson> {
    people
        .iter()
        .map(|p| ChatPerson {
            person_id: p.person_id.clone(),
            role: if p.person_id == person { role } else { p.role },
        })
        .collect()
}

/// The body of PUT /api/chats/:id/people.
pub fn put_body(people: &[ChatPerson]) -> Value {
    json!({ "people": people })
}

#[cfg(test)]
mod tests {
    use super::*;
    use core::prelude::v1::test;

    fn person(id: &str, role: ChatPersonRole) -> ChatPerson {
        ChatPerson {
            person_id: id.to_string(),
            role,
        }
    }

    #[test]
    fn the_team_reads_me_and_the_people() {
        let team = json!({ "me": { "id": "u1", "role": "owner" }, "members": [
            { "userId": "u1", "name": "Gustavo Lima", "role": "owner" }, { "userId": "u2", "name": "Ana", "role": "member" }] });
        let (me, people) = parse_team(&team);
        assert_eq!(me.as_deref(), Some("u1"));
        assert_eq!(people.len(), 2);
        assert_eq!(people[1].name, "Ana");
        assert_eq!(parse_team(&json!({})), (None, Vec::new()), "a local engine has no team");
    }

    #[test]
    fn initials_take_the_first_and_last_word() {
        assert_eq!(initials("Ana Souza"), "AS");
        assert_eq!(initials("rui de Lima"), "RL");
        assert_eq!(initials("Bia"), "BI", "one word: its first two letters");
        assert_eq!(initials(""), "");
    }

    #[test]
    fn ticking_adds_a_member_and_unticking_never_drops_an_owner() {
        let people = vec![
            person("me", ChatPersonRole::Owner),
            person("ana", ChatPersonRole::Member),
        ];
        let added = with_member(&people, "rui", true);
        assert_eq!(added.len(), 3);
        assert_eq!(added[2].role, ChatPersonRole::Member);
        assert_eq!(with_member(&added, "ana", false).len(), 2, "a member leaves");
        assert_eq!(with_member(&people, "me", false).len(), 2, "an owner stays");
        assert_eq!(with_member(&people, "ana", true).len(), 2, "already in: no duplicate");
    }

    #[test]
    fn an_approval_is_decided_by_its_requester_and_a_routines_by_the_owners() {
        let people = vec![
            person("ana", ChatPersonRole::Owner),
            person("bia", ChatPersonRole::Member),
        ];
        assert!(may_decide(Some("ana"), Some("ana"), &people));
        assert!(!may_decide(Some("ana"), Some("bia"), &people));
        assert!(
            may_decide(Some("ana"), None, &people),
            "one computer: everything is mine"
        );
        assert!(may_decide(None, Some("ana"), &people));
        assert!(
            !may_decide(None, Some("bia"), &people),
            "a routine's ask goes to the owners"
        );
        assert!(may_decide(None, Some("bia"), &[]), "a private channel: mine");
    }

    #[test]
    fn what_waits_on_others_reads_as_their_names_once() {
        let ask = |id: &str, person: Option<&str>| {
            let mut a: Approval = serde_json::from_value(json!({
                "actionLabel": null, "agentId": "a", "alwaysKey": null, "args": "{}", "chatId": "c",
                "consequence": null, "createdAt": 1.0, "cwd": null, "decidedAt": null, "expiresAt": 2.0, "id": id,
                "kind": "tool", "outcome": null, "preview": null, "proposal": null, "runStepId": null, "stepId": null,
                "summary": "", "title": null, "tool": "t", "turnId": null
            }))
            .unwrap_or_else(|e| panic!("approval: {e}"));
            a.person_id = person.map(str::to_string);
            a
        };
        let team = vec![Person {
            id: "ana".into(),
            name: "Ana".into(),
        }];
        let (mine, names) = split_waiting(
            vec![
                ask("1", Some("me")),
                ask("2", Some("ana")),
                ask("3", Some("ana")),
                ask("4", Some("x")),
                ask("5", Some("y")),
            ],
            Some("me"),
            &[],
            &team,
        );
        assert_eq!(mine.iter().map(|a| a.id.as_str()).collect::<Vec<_>>(), ["1"]);
        assert_eq!(
            names,
            [Some("Ana".to_string()), None],
            "Ana once; the unknown ones as one"
        );
    }

    #[test]
    fn a_role_changes_for_one_person_only() {
        let people = vec![
            person("me", ChatPersonRole::Owner),
            person("ana", ChatPersonRole::Member),
        ];
        let next = with_role(&people, "ana", ChatPersonRole::Owner);
        assert!(next.iter().all(|p| p.role == ChatPersonRole::Owner));
        assert_eq!(
            put_body(&next),
            json!({ "people": [{ "personId": "me", "role": "owner" }, { "personId": "ana", "role": "owner" }] })
        );
    }
}
