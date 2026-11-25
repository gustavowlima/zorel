// Where the main area is (the web's Route, the web app's src/state.ts): only the screens the native client has.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Route {
    /// Home, for everything or one project.
    Home { project_id: Option<String> },
    /// Notificações: what waits on the person, then the day's history.
    Inbox,
    /// Tarefas: every task, by live state (spec 030).
    Tasks,
    /// Agenda: the person's own calendar with the routines as a lighter layer (spec 031).
    Agenda,
    /// A chat; `at` is the message it opens on (scrolled into view and marked, as the web's deep link does).
    Chat { id: String, at: Option<String> },
    /// The agents: every one, by project.
    Agents,
    /// Settings, on one section; `provider` opens that provider's page (its catalog id) and `skill` one skill.
    Settings {
        section: crate::screens::settings::Section,
        provider: Option<String>,
        skill: Option<SkillLanding>,
    },
    /// An agent's page, on one of its tabs.
    Agent { id: String },
    /// An agent's page on a given tab (the Agents row's gear opens its Profile).
    AgentTab {
        id: String,
        tab: crate::screens::agent_page::Tab,
    },
    /// A new agent by hand: the blank form, in a project (None: every project), joining a team when one is given.
    NewAgent {
        project_id: Option<String>,
        team_id: Option<String>,
    },
    /// Usage: what the agents consumed; `agent` limits it to one agent (parity 2.15).
    Usage { agent: Option<String> },
    /// Routines: what the agents do by themselves, as an agenda.
    Routines,
    /// Memory: what the agents know. `owner` opens its tab ("user", "project:<id>" or "agent:<id>"); `pages` opens Pages.
    Memory { owner: Option<String>, pages: bool },
    /// A new routine, made in the steps editor. From a week's empty slot, its weekday (as cron counts) and minute; from
    /// an agent's page, that agent is fixed (no Agent field).
    RoutineNew {
        slot: Option<(u32, u32)>,
        agent: Option<String>,
    },
    /// A routine's steps, to edit.
    RoutineFlow { id: String },
    /// One run of a routine, step by step.
    RoutineRun { id: String, run: String },
    /// A project's page: its team, chats and brief, its own agents.
    Project { id: String },
    /// Build with AI: a conversation with the Builder, for a project or for every project.
    Builder { project_id: Option<String> },
}

impl Default for Route {
    fn default() -> Self {
        Self::Home { project_id: None }
    }
}

/// A skill a link opens in Settings › Skills (its Zorel skill, or a file on this computer by path).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SkillLanding {
    Zorel(String),
    File(String),
}

impl Route {
    /// The chat this route opens, whatever message it is on.
    pub fn chat_id(&self) -> Option<&str> {
        match self {
            Route::Chat { id, .. } => Some(id),
            _ => None,
        }
    }
}

/// Where the person has been (title-bar Back and Forward): the screens before the current one, and the ones Back left.
/// The window holds it; it has no GPUI in it, so its rules are tested without a window.
#[derive(Default)]
pub struct History {
    back: Vec<Route>,
    forward: Vec<Route>,
}

impl History {
    /// A new screen: the one before goes on the Back stack and Forward is forgotten. The same screen again is no entry.
    pub fn visit(&mut self, from: &Route, to: &Route) {
        if from != to {
            self.back.push(from.clone());
            self.forward.clear();
        }
    }

    /// Back: the screen before, and the current one goes on Forward.
    pub fn back(&mut self, current: &Route) -> Option<Route> {
        let previous = self.back.pop()?;
        self.forward.push(current.clone());
        Some(previous)
    }

    /// Forward: the screen Back left, and the current one goes on Back.
    pub fn forward(&mut self, current: &Route) -> Option<Route> {
        let next = self.forward.pop()?;
        self.back.push(current.clone());
        Some(next)
    }

    /// The screen Back would show, without moving.
    pub fn next_back(&self) -> Option<&Route> {
        self.back.last()
    }

    /// The screen Forward would show, without moving.
    pub fn next_forward(&self) -> Option<&Route> {
        self.forward.last()
    }

    pub fn can_back(&self) -> bool {
        !self.back.is_empty()
    }

    pub fn can_forward(&self) -> bool {
        !self.forward.is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::{History, Route};

    #[test]
    fn back_and_forward_walk_the_visited_screens() {
        let (home, inbox, usage) = (Route::default(), Route::Inbox, Route::Usage { agent: None });
        let mut history = History::default();
        history.visit(&home, &inbox);
        history.visit(&inbox, &usage);
        history.visit(&usage, &usage); // the same screen is no new entry
        assert!(history.can_back() && !history.can_forward());
        assert_eq!(history.back(&usage), Some(inbox.clone()));
        assert_eq!(history.back(&inbox), Some(home.clone()));
        assert_eq!(history.back(&home), None);
        assert_eq!(history.forward(&home), Some(inbox.clone()));
        history.visit(&inbox, &Route::Agents); // a new screen forgets Forward
        assert!(!history.can_forward());
    }

    #[test]
    fn a_chat_is_the_same_chat_whatever_message_it_opens_on() {
        let on = Route::Chat {
            id: "c1".into(),
            at: Some("m4".into()),
        };
        assert_eq!(on.chat_id(), Some("c1"));
        assert_eq!(Route::Inbox.chat_id(), None);
    }

    #[test]
    fn the_screen_back_or_forward_would_show_is_seen_without_moving() {
        let (home, inbox) = (Route::default(), Route::Inbox);
        let mut history = History::default();
        history.visit(&home, &inbox);
        // Looking does not move: Back still names Home and Forward names nothing (the app asks before it leaves
        // a chat with unsaved files, and that decision reads these).
        assert_eq!(history.next_back(), Some(&home));
        assert_eq!(history.next_forward(), None);
        assert_eq!(history.back(&inbox), Some(home.clone()));
        assert_eq!(history.next_forward(), Some(&inbox));
        assert_eq!(history.next_back(), None);
    }
}
