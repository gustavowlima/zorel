// Where the main area is (the web's Route, apps/web/src/state.ts): only the screens the native client has.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Route {
    /// Home, for everything or one project.
    Home {
        project_id: Option<String>,
    },
    /// Needs you.
    Inbox,
    Chat {
        id: String,
    },
    /// The agents: every one, by project.
    Agents,
    /// Settings, on one section.
    Settings {
        section: crate::screens::settings::Section,
    },
    /// An agent's page, on one of its tabs.
    Agent {
        id: String,
    },
    /// Usage: what the agents consumed.
    Usage,
    /// Routines: what the agents do by themselves, as an agenda.
    Routines,
    /// Memory: what the agents know (facts, map, pages).
    Memory,
    /// A routine's steps, to edit.
    RoutineFlow {
        id: String,
    },
    /// One run of a routine, step by step.
    RoutineRun {
        id: String,
        run: String,
    },
    /// A project's page: its team, chats and brief, its own agents.
    Project {
        id: String,
    },
    /// Build with AI: a conversation with the Builder, for a project or for every project.
    Builder {
        project_id: Option<String>,
    },
}

impl Default for Route {
    fn default() -> Self {
        Self::Home { project_id: None }
    }
}
