// Local workspaces (spec 023, stage 1): the registry (zorel_model::workspaces) as a GPUI global, read with
// `Workspaces::get` and changed only with `Workspaces::update`, which saves. Each workspace is a place (its id is the
// place id) served by its own engine started with its data folder as ZOREL_HOME; every one starts with the app and
// stops with it (shell/quit.rs). The places in order are the workspaces, then the team servers (⌘1…9 follow it).
use std::ops::Deref;

use gpui_kit::*;

use crate::state::{connection::Target, prefs::config_dir};
pub use zorel_model::workspaces::{FIRST, Refusal, Workspace, owns_folder};

#[derive(Clone, Default, PartialEq, Debug)]
pub struct Workspaces(zorel_model::workspaces::Workspaces);

impl Global for Workspaces {}

impl Deref for Workspaces {
    type Target = zorel_model::workspaces::Workspaces;

    fn deref(&self) -> &Self::Target {
        &self.0
    }
}

impl Workspaces {
    /// From disk, once at start. The first run after this feature registers the data folder the engine used until now
    /// (ZOREL_HOME, or ~/.zorel) as the first workspace: nothing in it is touched.
    pub fn load() -> Self {
        let user_home = dirs::home_dir().unwrap_or_default();
        let home = zorel_model::workspaces::legacy_home(std::env::var_os("ZOREL_HOME").map(Into::into), &user_home);
        let name = rust_i18n::t!("workspaces.firstName").into_owned();
        let Some(config) = config_dir() else {
            return Self(zorel_model::workspaces::Workspaces {
                workspaces: vec![Workspace {
                    id: FIRST.into(),
                    name,
                    color: 0,
                    home,
                    created_at: crate::format::now_ms(),
                }],
            });
        };
        crate::state::prefs::guard_writes();
        Self(zorel_model::workspaces::Workspaces::load_or_migrate(
            &config,
            home,
            &name,
            crate::format::now_ms(),
        ))
    }

    /// A list as given (tests install one without disk).
    #[cfg(test)]
    pub fn of(list: zorel_model::workspaces::Workspaces) -> Self {
        Self(list)
    }

    /// The list (empty before the app installed it: a test's window without one).
    pub fn get(cx: &App) -> &Self {
        static NONE: Workspaces = Workspaces(zorel_model::workspaces::Workspaces { workspaces: Vec::new() });
        cx.try_global().unwrap_or(&NONE)
    }

    /// Changes the list and saves it; what the change returns is handed back.
    pub fn update<R>(cx: &mut App, change: impl FnOnce(&mut zorel_model::workspaces::Workspaces) -> R) -> R {
        crate::state::prefs::guard_writes();
        cx.update_global(|w: &mut Self, _| {
            let out = change(&mut w.0);
            if let Some(config) = config_dir() {
                w.0.save_in(&config);
            }
            out
        })
    }
}

/// Whether a place is on this computer (a workspace), not a team server (an origin).
pub fn is_local(place: &str) -> bool {
    !place.contains("://")
}

/// Every place in order: the workspaces, then the team servers.
pub fn places(cx: &App) -> Vec<String> {
    let mut places = cx
        .try_global::<Workspaces>()
        .map(|w| w.ids())
        .unwrap_or_else(|| vec![FIRST.into()]);
    places.extend(
        cx.global::<crate::shell::servers::Servers>()
            .servers
            .iter()
            .map(|s| s.origin.clone()),
    );
    places
}

/// The first workspace: where a failed or forgotten place falls back to.
pub fn first(cx: &App) -> String {
    cx.try_global::<Workspaces>()
        .and_then(|w| w.workspaces.first().map(|w| w.id.clone()))
        .unwrap_or_else(|| FIRST.into())
}

/// A workspace's record, when `place` is one.
pub fn workspace(place: &str, cx: &App) -> Option<Workspace> {
    cx.try_global::<Workspaces>().and_then(|w| w.get(place).cloned())
}

/// How a workspace's engine starts: the packaged engine (or this checkout's server), with its data folder.
pub fn launch(home: std::path::PathBuf) -> Target {
    let mut launch = crate::engine::Launch::packaged().unwrap_or_else(|| {
        crate::engine::Launch::dev(std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../.."))
    });
    launch.home = Some(home);
    Target::Start(launch)
}

/// The app's data folder, where new workspaces' folders go.
pub fn data_dir() -> Option<std::path::PathBuf> {
    crate::state::prefs::guard_writes();
    zorel_model::prefs::data_dir()
}

#[cfg(test)]
mod tests {
    use gpui_kit::TestAppContext;

    use super::{FIRST, Workspaces, is_local, places};
    use crate::shell::servers::Servers;

    /// ⌘1…9 and the switcher follow one order: the workspaces, then the team servers.
    #[gpui_kit::test]
    fn the_places_are_the_workspaces_then_the_servers(cx: &mut TestAppContext) {
        cx.update(|cx| {
            let mut servers = Servers::default();
            servers.add("https://team.example.com");
            cx.set_global(servers);
            let mut list = zorel_model::workspaces::Workspaces {
                workspaces: vec![super::Workspace {
                    id: FIRST.into(),
                    name: "Local".into(),
                    color: 0,
                    home: std::env::temp_dir().join("zorel-places-test"),
                    created_at: 1.,
                }],
            };
            let work = list
                .create(
                    "Trabalho",
                    zorel_model::hue::Hue::Named(1),
                    &std::env::temp_dir().join("zorel-places-data"),
                    2.,
                )
                .expect("made");
            cx.set_global(Workspaces(list));
            assert_eq!(
                places(cx),
                vec![FIRST.to_string(), work.id.clone(), "https://team.example.com".into()]
            );
            assert_eq!(crate::app::place_name(&work.id, cx), "Trabalho");
            assert!(is_local(&work.id) && !is_local("https://team.example.com"));
        });
    }
}
