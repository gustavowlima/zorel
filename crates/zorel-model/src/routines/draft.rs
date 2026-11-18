// A new routine's checklist and what its delivery still waits for (the web app's src/features/flow-editor.tsx todoOf and
// flow-delivery.ts missingPick): the first thing the routine still misses, in the order the checklist names it. The
// words belong to the screen; this decides which thing comes first and where its fix is.
use super::flow::model::Problem;

/// What the delivery waits for before Save or Create: a page to keep up to date, or the chat the runs happen in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Pick {
    Page,
    Chat,
}

/// The pick Save waits for (the page first); None when nothing is waited for.
pub fn missing_pick(channels: &[String], page: Option<&str>, run_in: &str, run_chat: Option<&str>) -> Option<Pick> {
    let has = |s: Option<&str>| s.is_some_and(|s| !s.is_empty());
    if channels.iter().any(|c| c == "page") && !has(page) {
        return Some(Pick::Page);
    }
    if run_in == "chat" && !has(run_chat) {
        return Some(Pick::Chat);
    }
    None
}

/// The first thing a new routine still misses. `Destination`, `Pick` and `Past` point at a card or the trigger; a
/// `Step` names its node (the trigger included) and the field that is missing, if the model names one.
#[derive(Clone, Debug, PartialEq)]
pub enum Todo {
    /// A destination is being added: finish it first.
    Destination,
    /// No name yet (above the steps).
    Name,
    /// No agent picked (above the steps).
    Agent,
    /// A once time that is already gone (the trigger).
    Past,
    /// Save waits for this (the delivery card).
    Pick(Pick),
    /// A weekly schedule with no day picked (the trigger).
    PickDay,
    /// A step's or the trigger's field, or what a step's problem says.
    Step {
        node: String,
        field: Option<String>,
        message: String,
    },
    /// A problem that belongs to no step.
    Other(String),
}

/// What the checklist reads: the draft's name, agent, trigger, delivery and steps, as the screen holds them.
pub struct Checklist<'a> {
    pub adding: bool,
    pub name: &'a str,
    pub agent: &'a str,
    pub trigger_on: &'a str,
    /// A once trigger whose time is already gone (see `once_passed`).
    pub past: bool,
    pub pick: Option<Pick>,
    /// The first problem the steps' rules find (`Graph::validate`), if any.
    pub problem: Option<&'a Problem>,
}

pub fn first_todo(c: &Checklist) -> Option<Todo> {
    if c.adding {
        return Some(Todo::Destination);
    }
    if c.name.trim().is_empty() {
        return Some(Todo::Name);
    }
    if c.agent.is_empty() {
        return Some(Todo::Agent);
    }
    if c.past {
        return Some(Todo::Past);
    }
    if let Some(pick) = c.pick {
        return Some(Todo::Pick(pick));
    }
    let problem = c.problem?;
    match (problem.node.as_deref(), problem.field.as_deref()) {
        (Some("trigger"), Some("cron")) if c.trigger_on == "schedule" => Some(Todo::PickDay),
        (Some(node), field) => Some(Todo::Step {
            node: node.to_string(),
            field: field.map(str::to_string),
            message: problem.message.clone(),
        }),
        (None, _) => Some(Todo::Other(problem.message.clone())),
    }
}

#[cfg(test)]
mod tests {
    use super::{Checklist, Pick, Todo, first_todo, missing_pick};
    use crate::routines::flow::model::Problem;

    fn ready<'a>() -> Checklist<'a> {
        Checklist {
            adding: false,
            name: "Morning",
            agent: "a1",
            trigger_on: "schedule",
            past: false,
            pick: None,
            problem: None,
        }
    }

    #[test]
    fn the_checklist_names_the_first_thing_missing() {
        assert_eq!(first_todo(&ready()), None);
        assert_eq!(
            first_todo(&Checklist {
                adding: true,
                ..ready()
            }),
            Some(Todo::Destination)
        );
        assert_eq!(first_todo(&Checklist { name: "  ", ..ready() }), Some(Todo::Name));
        assert_eq!(first_todo(&Checklist { agent: "", ..ready() }), Some(Todo::Agent));
        assert_eq!(first_todo(&Checklist { past: true, ..ready() }), Some(Todo::Past));
        assert_eq!(
            first_todo(&Checklist {
                pick: Some(Pick::Chat),
                ..ready()
            }),
            Some(Todo::Pick(Pick::Chat))
        );
    }

    #[test]
    fn a_schedule_without_a_day_asks_for_a_day_and_a_field_names_its_step() {
        let no_day = Problem {
            node: Some("trigger".into()),
            field: Some("cron".into()),
            message: "cron".into(),
        };
        assert_eq!(
            first_todo(&Checklist {
                problem: Some(&no_day),
                ..ready()
            }),
            Some(Todo::PickDay)
        );
        let no_connector = Problem {
            node: Some("trigger".into()),
            field: Some("serverId".into()),
            message: "x".into(),
        };
        assert_eq!(
            first_todo(&Checklist {
                problem: Some(&no_connector),
                trigger_on: "watch",
                ..ready()
            }),
            Some(Todo::Step {
                node: "trigger".into(),
                field: Some("serverId".into()),
                message: "x".into()
            })
        );
        let no_prompt = Problem {
            node: Some("agent1".into()),
            field: Some("prompt".into()),
            message: "y".into(),
        };
        assert_eq!(
            first_todo(&Checklist {
                problem: Some(&no_prompt),
                ..ready()
            }),
            Some(Todo::Step {
                node: "agent1".into(),
                field: Some("prompt".into()),
                message: "y".into()
            })
        );
        let loose = Problem {
            node: None,
            field: None,
            message: "no trigger".into(),
        };
        assert_eq!(
            first_todo(&Checklist {
                problem: Some(&loose),
                ..ready()
            }),
            Some(Todo::Other("no trigger".into()))
        );
    }

    #[test]
    fn save_waits_for_a_page_then_a_chat_as_the_delivery_asks() {
        let page = ["page".to_string()];
        assert_eq!(missing_pick(&page, None, "own", None), Some(Pick::Page));
        assert_eq!(missing_pick(&page, Some("p1"), "own", None), None);
        assert_eq!(missing_pick(&[], None, "chat", None), Some(Pick::Chat));
        assert_eq!(missing_pick(&[], None, "chat", Some("c1")), None);
        assert_eq!(
            missing_pick(&page, None, "chat", None),
            Some(Pick::Page),
            "the page is asked first"
        );
        assert_eq!(
            missing_pick(&[], None, "chat", Some("")),
            Some(Pick::Chat),
            "an empty chat is no chat"
        );
    }
}
