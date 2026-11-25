// An agent's own computer and its computer apps (the web app's src/features/own-computer.tsx, computer-apps.tsx): the rules
// the screens decide with, without GPUI. The choice, the lent folders and the apps are the agent's permissions (what its
// Tools tab edits and saves); the state and the container engine are the engine's computer routes.
use std::collections::BTreeMap;

use crate::types::{
    AgentPermissionsComputer, DesktopApp, DesktopAppLevel, DesktopAppName, SettingsComputerStateSuccessState as State,
    SettingsComputerSuccess as EngineStatus,
};

/// Most folders of this computer lent to one agent's computer (the contract's limit).
pub const MAX_LENT: usize = 10;

/// Whether the choice needs a warning: this computer with no sandbox, or a container with no engine to run it. The
/// engine's answer decides the second; until it has answered (`None`) a container is not called wrong.
pub fn own_warns(own: AgentPermissionsComputer, engine: Option<&EngineStatus>) -> bool {
    match own {
        AgentPermissionsComputer::Host => true,
        AgentPermissionsComputer::Container => engine.is_some_and(|e| e.engine.is_none()),
        AgentPermissionsComputer::None => false,
    }
}

/// Start is offered when the computer is off or stopped.
pub fn can_start(state: State) -> bool {
    matches!(state, State::Off | State::Stopped)
}

/// Restart is offered when it runs or is stopped (an off one is started instead).
pub fn can_restart(state: State) -> bool {
    matches!(state, State::Running | State::Stopped)
}

/// Erase is offered for anything that exists.
pub fn can_erase(state: State) -> bool {
    state != State::Off
}

/// It is changing by itself (getting its system, starting): the screen looks again every few seconds, and only then.
pub fn is_changing(state: State) -> bool {
    matches!(state, State::Pulling | State::Starting)
}

/// `lent` with `path` added. None when the path is blank, already lent, or the limit is reached: nothing changes.
pub fn with_lent(lent: &[String], path: &str) -> Option<Vec<String>> {
    let path = path.trim();
    if path.is_empty() || lent.len() >= MAX_LENT || lent.iter().any(|p| p == path) {
        return None;
    }
    Some(lent.iter().cloned().chain([path.to_string()]).collect())
}

/// `lent` without `path`.
pub fn without_lent(lent: &[String], path: &str) -> Vec<String> {
    lent.iter().filter(|p| p.as_str() != path).cloned().collect()
}

/// Two app names are the same app: case and the spaces at the ends don't count.
pub fn same_app(a: &str, b: &str) -> bool {
    a.trim().eq_ignore_ascii_case(b.trim())
}

/// Whether the agent may use or read this app.
pub fn has_app(apps: &[DesktopApp], name: &str) -> bool {
    apps.iter().any(|a| same_app(&a.name, name))
}

/// The apps with `name` toggled: taken out when chosen, added (read only) when not. None when a new name isn't a valid
/// app name (the contract's rule: 1 to 100 characters), so nothing changes.
pub fn toggle_app(apps: &[DesktopApp], name: &str) -> Option<Vec<DesktopApp>> {
    if has_app(apps, name) {
        return Some(apps.iter().filter(|a| !same_app(&a.name, name)).cloned().collect());
    }
    let name = DesktopAppName::try_from(name.trim().to_string()).ok()?;
    Some(
        apps.iter()
            .cloned()
            .chain([DesktopApp {
                level: DesktopAppLevel::Read,
                name,
            }])
            .collect(),
    )
}

/// The apps with the one named set to `level`; the others stay as they are.
pub fn set_level(apps: &[DesktopApp], name: &str, level: DesktopAppLevel) -> Vec<DesktopApp> {
    apps.iter()
        .map(|a| {
            if same_app(&a.name, name) {
                DesktopApp {
                    level,
                    name: a.name.clone(),
                }
            } else {
                a.clone()
            }
        })
        .collect()
}

/// One app the picker lists: its name as the app shows it, whether it is open now, and whether the agent may use it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PickerRow {
    pub name: String,
    pub open: bool,
    pub chosen: bool,
}

/// What the picker shows for a search: the matching apps, and the search itself when no app is listed under that name
/// (it can be added as it is).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Picker {
    pub rows: Vec<PickerRow>,
    pub typed: Option<String>,
}

/// The picker's apps: the open ones first, then by name, each once (the installed spelling wins over a running one),
/// filtered by `query` (case does not count).
pub fn picker(running: &[String], installed: &[String], chosen: &[DesktopApp], query: &str) -> Picker {
    let open = |name: &str| running.iter().any(|r| same_app(r, name));
    let mut by_key: BTreeMap<String, String> = BTreeMap::new();
    for name in running.iter().chain(installed) {
        by_key.insert(name.trim().to_lowercase(), name.trim().to_string());
    }
    let mut apps: Vec<String> = by_key.into_values().collect();
    apps.sort_by_key(|name| (!open(name), name.to_lowercase()));
    let query = query.trim();
    let needle = query.to_lowercase();
    let rows = apps
        .iter()
        .filter(|name| needle.is_empty() || name.to_lowercase().contains(&needle))
        .map(|name| PickerRow {
            name: name.clone(),
            open: open(name),
            chosen: has_app(chosen, name),
        })
        .collect();
    let unlisted = !query.is_empty() && !apps.iter().any(|name| same_app(name, query));
    let typed = (unlisted && DesktopAppName::try_from(query.to_string()).is_ok()).then(|| query.to_string());
    Picker { rows, typed }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::SettingsComputerSuccessEngine as Engine;

    fn app(name: &str, level: DesktopAppLevel) -> DesktopApp {
        DesktopApp {
            level,
            name: DesktopAppName::try_from(name.to_string()).expect("a name"),
        }
    }

    /// The apps as (name, level): the wire type compares by its fields only.
    fn shape(apps: &[DesktopApp]) -> Vec<(String, DesktopAppLevel)> {
        apps.iter().map(|a| (a.name.to_string(), a.level)).collect()
    }

    fn engine(engine: Option<Engine>) -> EngineStatus {
        EngineStatus { engine, problem: None }
    }

    #[test]
    fn a_host_or_a_container_without_an_engine_is_warned_about() {
        let podman = engine(Some(Engine::Podman));
        let none = engine(None);
        assert!(
            own_warns(AgentPermissionsComputer::Host, None),
            "this computer, unsandboxed, always warns"
        );
        assert!(
            !own_warns(AgentPermissionsComputer::Container, None),
            "not checked yet: not called wrong"
        );
        assert!(!own_warns(AgentPermissionsComputer::Container, Some(&podman)));
        assert!(own_warns(AgentPermissionsComputer::Container, Some(&none)));
        assert!(!own_warns(AgentPermissionsComputer::None, Some(&none)));
    }

    #[test]
    fn each_state_offers_only_what_it_can_do() {
        assert!(can_start(State::Off) && can_start(State::Stopped) && !can_start(State::Running));
        assert!(can_restart(State::Running) && can_restart(State::Stopped) && !can_restart(State::Off));
        assert!(!can_erase(State::Off) && can_erase(State::Unavailable) && can_erase(State::Pulling));
        assert!(is_changing(State::Pulling) && is_changing(State::Starting));
        assert!(
            !is_changing(State::Running) && !is_changing(State::Off),
            "an idle computer is not polled"
        );
    }

    #[test]
    fn folders_are_added_once_trimmed_and_up_to_the_limit() {
        let lent = vec!["/Users/me/site".to_string()];
        assert_eq!(
            with_lent(&lent, "  /Users/me/notes "),
            Some(vec!["/Users/me/site".to_string(), "/Users/me/notes".to_string()])
        );
        assert_eq!(with_lent(&lent, "/Users/me/site"), None, "already lent");
        assert_eq!(with_lent(&lent, "   "), None, "blank");
        let full: Vec<String> = (0..MAX_LENT).map(|i| format!("/p/{i}")).collect();
        assert_eq!(with_lent(&full, "/p/new"), None, "the limit is the contract's");
        assert_eq!(without_lent(&lent, "/Users/me/site"), Vec::<String>::new());
    }

    #[test]
    fn an_app_is_toggled_read_only_by_name_without_case() {
        let apps = vec![app("Notes", DesktopAppLevel::Use)];
        let added = toggle_app(&apps, "calendar").expect("a valid name");
        assert_eq!(
            shape(&added),
            [
                ("Notes".to_string(), DesktopAppLevel::Use),
                ("calendar".to_string(), DesktopAppLevel::Read)
            ]
        );
        let removed = toggle_app(&apps, " notes ").expect("a chosen app");
        assert!(removed.is_empty(), "removed whatever the case");
        assert!(toggle_app(&apps, &"x".repeat(101)).is_none(), "not a valid app name");
        assert!(toggle_app(&apps, "  ").is_none(), "blank is not a name");
    }

    #[test]
    fn a_level_changes_only_the_app_named() {
        let apps = vec![app("Notes", DesktopAppLevel::Read), app("Mail", DesktopAppLevel::Read)];
        let changed = set_level(&apps, "MAIL", DesktopAppLevel::Use);
        assert_eq!(
            shape(&changed),
            [
                ("Notes".to_string(), DesktopAppLevel::Read),
                ("Mail".to_string(), DesktopAppLevel::Use)
            ]
        );
        assert!(has_app(&changed, "notes"));
    }

    #[test]
    fn the_picker_lists_open_apps_first_once_and_offers_an_unlisted_name() {
        let running = vec!["Spotify".to_string(), "notes".to_string()];
        let installed = vec!["Notes".to_string(), "Calendar".to_string(), "Spotify".to_string()];
        let chosen = vec![app("calendar", DesktopAppLevel::Read)];
        let all = picker(&running, &installed, &chosen, "");
        let names: Vec<&str> = all.rows.iter().map(|r| r.name.as_str()).collect();
        assert_eq!(
            names,
            ["Notes", "Spotify", "Calendar"],
            "open first, then by name, each once, the installed spelling"
        );
        assert!(all.rows[0].open && all.rows[1].open && !all.rows[2].open);
        assert!(all.rows[2].chosen && !all.rows[0].chosen);
        assert_eq!(all.typed, None);

        let searched = picker(&running, &installed, &chosen, "  CAL ");
        assert_eq!(searched.rows.len(), 1);
        assert_eq!(
            searched.typed.as_deref(),
            Some("CAL"),
            "a part of a name, not listed as it is, can be added as typed"
        );
        let exact = picker(&running, &installed, &chosen, "calendar");
        assert_eq!(exact.typed, None, "Calendar is listed under that name");

        let typed = picker(&running, &installed, &chosen, "Figma");
        assert!(typed.rows.is_empty());
        assert_eq!(typed.typed.as_deref(), Some("Figma"));
    }
}
