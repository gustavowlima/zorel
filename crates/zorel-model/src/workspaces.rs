// Local workspaces (spec 023, stage 1): each one is a data folder (ZOREL_HOME) on this computer with its own engine. The
// list lives in `workspaces.json` in the app's config folder, in the person's order (⌘1…9 follow it). The first run
// after this feature registers today's data folder (~/.zorel) as the first workspace, with no data moved or changed.
// New workspaces get a folder under the app's data folder (`<data>/workspaces/<id>/`), never inside another workspace.
// Pure: the app holds the list as a global and does the I/O around it (starting engines, deleting a folder).
use std::path::{Path, PathBuf};

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::hue::{self, Hue};

/// The first workspace keeps the place id this computer always had ("local"): what was saved per place before
/// workspaces (the place opened last) still finds it.
pub const FIRST: &str = "local";

/// The first workspace's names before it was asked in onboarding (en, pt-BR): a list still holding only that one is
/// renamed to the current default once.
const OLD_DEFAULTS: [&str; 2] = ["Personal", "Pessoal"];

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Workspace {
    pub id: String,
    pub name: String,
    /// Its colour, as an agent's, held as the tone the screens draw with (`hue::Hue::tone`; 0 is the first hue) and
    /// saved as a named hue's key or `#rrggbb`. A list saved before keys held an index into the six hues: it reads as
    /// that hue.
    #[serde(serialize_with = "save_color", deserialize_with = "read_color")]
    pub color: usize,
    /// The data folder (the engine's ZOREL_HOME), absolute.
    pub home: PathBuf,
    /// Unix milliseconds.
    pub created_at: f64,
}

fn save_color<S: Serializer>(tone: &usize, s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(&Hue::of_tone(*tone).key())
}

/// A saved colour: a key or `#rrggbb`, or an old index (its hue); anything unreadable is the first hue.
fn read_color<'de, D: Deserializer<'de>>(d: D) -> Result<usize, D::Error> {
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Stored {
        Index(usize),
        Value(String),
    }
    let value = match Stored::deserialize(d)? {
        Stored::Index(i) => hue::from_index(i),
        Stored::Value(v) => v,
    };
    Ok(Hue::parse(&value).unwrap_or(Hue::Named(0)).tone())
}

impl Workspace {
    /// The tone its swatch draws with (`face::hue`).
    pub fn tone(&self) -> usize {
        self.color
    }

    /// Its colour as the picker holds it.
    pub fn hue(&self) -> Hue {
        Hue::of_tone(self.color)
    }

    /// The swatch's letter: the name's first character, upper case.
    pub fn initial(&self) -> String {
        self.name
            .chars()
            .next()
            .map(|c| c.to_uppercase().collect())
            .unwrap_or_default()
    }
}

#[derive(Serialize, Deserialize, Clone, PartialEq, Debug, Default)]
pub struct Workspaces {
    pub workspaces: Vec<Workspace>,
}

/// Why a change was refused.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// A workspace needs a name.
    NoName,
    /// The last workspace can't be removed.
    Last,
    /// No workspace has that id.
    Unknown,
    /// The new folder would sit inside another workspace's folder (or hold one).
    Nested,
}

/// The data folder the engine used before workspaces, as the server picks it (apps/server main.ts `defaultDataDir`):
/// ZOREL_HOME when set, else ~/.zero when only that exists (before the rename), else ~/.zorel.
pub fn legacy_home(env: Option<PathBuf>, user_home: &Path) -> PathBuf {
    if let Some(home) = env.filter(|h| !h.as_os_str().is_empty()) {
        return home;
    }
    let (legacy, current) = (user_home.join(".zero"), user_home.join(".zorel"));
    if legacy.exists() && !current.exists() {
        legacy
    } else {
        current
    }
}

fn file_in(config: &Path) -> PathBuf {
    config.join("workspaces.json")
}

/// One folder inside the other (or the same).
fn nested(a: &Path, b: &Path) -> bool {
    a.starts_with(b) || b.starts_with(a)
}

impl Workspaces {
    /// The list in `config`. None registered yet (the first run after this feature, or a list emptied by hand): today's
    /// data folder `home` becomes the first workspace, named `name`, and the list is saved. Nothing in `home` is read,
    /// moved or written. An unreadable list is used as that one workspace too, but not saved over (the person's file
    /// stays as it is).
    pub fn load_or_migrate(config: &Path, home: PathBuf, name: &str, now: f64) -> Self {
        let read = std::fs::read_to_string(file_in(config));
        let parsed = read.as_ref().ok().map(|s| serde_json::from_str::<Self>(s));
        match parsed {
            Some(Ok(mut list)) if !list.workspaces.is_empty() => {
                if list.retire_old_default(name) {
                    list.save_in(config);
                }
                list
            }
            Some(Err(e)) => {
                eprintln!("workspaces: unreadable list, kept as it is: {e}");
                Self::first(home, name, now)
            }
            _ => {
                let list = Self::first(home, name, now);
                list.save_in(config);
                list
            }
        }
    }

    fn first(home: PathBuf, name: &str, now: f64) -> Self {
        Self {
            workspaces: vec![Workspace {
                id: FIRST.into(),
                name: name.into(),
                color: Hue::Named(0).tone(),
                home,
                created_at: now,
            }],
        }
    }

    /// A list made before the first workspace's name was asked (only the first workspace, still named the old
    /// default) takes `name`. Anything else is left alone. Whether it changed.
    pub fn retire_old_default(&mut self, name: &str) -> bool {
        match self.workspaces.as_mut_slice() {
            [w] if w.id == FIRST && OLD_DEFAULTS.contains(&w.name.as_str()) && w.name != name => {
                w.name = name.into();
                true
            }
            _ => false,
        }
    }

    /// Writes the list to `config`; a failure only logs.
    pub fn save_in(&self, config: &Path) {
        crate::prefs::save_json(Some(file_in(config)), self, "workspaces");
    }

    pub fn get(&self, id: &str) -> Option<&Workspace> {
        self.workspaces.iter().find(|w| w.id == id)
    }

    pub fn ids(&self) -> Vec<String> {
        self.workspaces.iter().map(|w| w.id.clone()).collect()
    }

    /// Adds a workspace with its folder under `<data>/workspaces/<id>/` (the folder itself is made by its engine).
    pub fn create(&mut self, name: &str, color: Hue, data: &Path, now: f64) -> Result<Workspace, Refusal> {
        let name = name.trim();
        if name.is_empty() {
            return Err(Refusal::NoName);
        }
        // An id from the clock, made unique against the list.
        let base = format!("ws-{:x}", now.max(0.) as u64);
        let id = (0..)
            .map(|n| if n == 0 { base.clone() } else { format!("{base}-{n}") })
            .find(|id| self.get(id).is_none() && !data.join("workspaces").join(id).exists())
            .unwrap_or(base);
        let home = data.join("workspaces").join(&id);
        if self.workspaces.iter().any(|w| nested(&home, &w.home)) {
            return Err(Refusal::Nested);
        }
        let workspace = Workspace {
            id,
            name: name.into(),
            color: color.tone(),
            home,
            created_at: now,
        };
        self.workspaces.push(workspace.clone());
        Ok(workspace)
    }

    pub fn rename(&mut self, id: &str, name: &str) -> Result<(), Refusal> {
        let name = name.trim();
        if name.is_empty() {
            return Err(Refusal::NoName);
        }
        let w = self
            .workspaces
            .iter_mut()
            .find(|w| w.id == id)
            .ok_or(Refusal::Unknown)?;
        w.name = name.into();
        Ok(())
    }

    pub fn recolor(&mut self, id: &str, color: Hue) -> Result<(), Refusal> {
        let w = self
            .workspaces
            .iter_mut()
            .find(|w| w.id == id)
            .ok_or(Refusal::Unknown)?;
        w.color = color.tone();
        Ok(())
    }

    /// Takes a workspace off the list (its folder is the caller's, after the person confirmed). Never the last.
    pub fn remove(&mut self, id: &str) -> Result<Workspace, Refusal> {
        let at = self
            .workspaces
            .iter()
            .position(|w| w.id == id)
            .ok_or(Refusal::Unknown)?;
        if self.workspaces.len() == 1 {
            return Err(Refusal::Last);
        }
        Ok(self.workspaces.remove(at))
    }
}

/// Whether removing `workspace` may delete its folder: only a folder this app made, under `<data>/workspaces/`. A
/// folder that was there before (the first run's ~/.zorel) is left on disk.
pub fn owns_folder(workspace: &Workspace, data: &Path) -> bool {
    let root = data.join("workspaces");
    workspace.home.starts_with(&root) && workspace.home != root
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("zorel-ws-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("a temp folder");
        dir
    }

    #[test]
    fn the_first_run_registers_todays_folder_and_touches_nothing_in_it() {
        let root = temp("migrate");
        let (config, home) = (root.join("config"), root.join("dot-zorel"));
        std::fs::create_dir_all(&home).expect("home");
        std::fs::write(home.join("zorel.db"), b"data").expect("a db");
        let list = Workspaces::load_or_migrate(&config, home.clone(), "Casa", 1.0);
        assert_eq!(list.workspaces.len(), 1);
        let first = &list.workspaces[0];
        assert_eq!(
            (first.id.as_str(), first.name.as_str(), &first.home),
            (FIRST, "Casa", &home)
        );
        assert!(config.join("workspaces.json").is_file(), "the list is saved");
        // The data folder holds what it held, unchanged.
        let entries: Vec<_> = std::fs::read_dir(&home)
            .expect("home")
            .flatten()
            .map(|e| e.file_name())
            .collect();
        assert_eq!(entries, vec![std::ffi::OsString::from("zorel.db")]);
        assert_eq!(std::fs::read(home.join("zorel.db")).expect("db"), b"data");
        // A second start reads the list (the name chosen in another language stays).
        let again = Workspaces::load_or_migrate(&config, home.clone(), "Home", 2.0);
        assert_eq!(again, list);
    }

    #[test]
    fn the_old_default_name_becomes_local_once_and_nothing_else_changes() {
        let mut list = Workspaces::first(PathBuf::from("/h"), "Pessoal", 1.0);
        assert!(list.retire_old_default("Local"));
        assert_eq!(list.workspaces[0].name, "Local");
        assert!(!list.retire_old_default("Local"), "idempotent");
        let mut named = Workspaces::first(PathBuf::from("/h"), "Casa", 1.0);
        assert!(!named.retire_old_default("Local"), "a name the person chose stays");
        let mut two = Workspaces::first(PathBuf::from("/h"), "Personal", 1.0);
        two.create("Trabalho", Hue::Named(1), Path::new("/data"), 2.)
            .expect("made");
        assert!(
            !two.retire_old_default("Local"),
            "a list with more than the first stays"
        );
        let config = temp("retire");
        Workspaces::first(PathBuf::from("/h"), "Personal", 1.0).save_in(&config);
        let loaded = Workspaces::load_or_migrate(&config, PathBuf::from("/other"), "Local", 2.0);
        assert_eq!(
            (loaded.workspaces[0].name.as_str(), loaded.workspaces[0].home.as_path()),
            ("Local", Path::new("/h"))
        );
        assert_eq!(
            Workspaces::load_or_migrate(&config, PathBuf::from("/other"), "Local", 3.0),
            loaded,
            "saved"
        );
    }

    #[test]
    fn a_list_saved_with_colour_indexes_reads_them_as_keys() {
        let old = r##"{"workspaces":[
            {"id":"local","name":"Pessoal","color":0,"home":"/h","createdAt":1},
            {"id":"ws-1","name":"Work","color":4,"home":"/w","createdAt":2},
            {"id":"ws-2","name":"Mine","color":"#3a7bd5","home":"/m","createdAt":3}]}"##;
        let list: Workspaces = serde_json::from_str(old).expect("an old list reads");
        let keys: Vec<String> = list.workspaces.iter().map(|w| w.hue().key()).collect();
        assert_eq!(
            keys,
            ["lavender", "orchid", &Hue::parse("#3a7bd5").expect("a colour").key()]
        );
        assert_eq!(list.workspaces[1].hue(), Hue::Named(4), "it keeps the hue it had");
        let saved = serde_json::to_string(&list).expect("saves");
        assert!(saved.contains(r#""color":"orchid""#), "saved back as the key");
        let again: Workspaces = serde_json::from_str(&saved).expect("reads back");
        assert_eq!(again, list);
    }

    #[test]
    fn an_unreadable_list_is_not_written_over() {
        let root = temp("corrupt");
        std::fs::write(root.join("workspaces.json"), b"{nope").expect("a broken file");
        let list = Workspaces::load_or_migrate(&root, root.join("h"), "Personal", 1.0);
        assert_eq!(list.ids(), vec![FIRST]);
        assert_eq!(std::fs::read(root.join("workspaces.json")).expect("file"), b"{nope");
    }

    #[test]
    fn the_folder_before_workspaces_is_the_servers_default() {
        let root = temp("legacy");
        assert_eq!(legacy_home(Some(root.join("env")), &root), root.join("env"));
        assert_eq!(legacy_home(None, &root), root.join(".zorel"));
        std::fs::create_dir_all(root.join(".zero")).expect("old folder");
        assert_eq!(legacy_home(None, &root), root.join(".zero"), "only the old one exists");
        std::fs::create_dir_all(root.join(".zorel")).expect("new folder");
        assert_eq!(legacy_home(Some(PathBuf::new()), &root), root.join(".zorel"));
    }

    #[test]
    fn new_workspaces_live_under_the_data_folder_in_order_and_the_last_stays() {
        let root = temp("create");
        let data = root.join("data");
        let mut list = Workspaces::first(root.join(".zorel"), "Pessoal", 1.0);
        assert_eq!(list.create("  ", Hue::Named(1), &data, 2.0), Err(Refusal::NoName));
        let work = list.create(" Trabalho ", Hue::Named(7), &data, 2.0).expect("made");
        assert_eq!(work.name, "Trabalho");
        assert_eq!(work.hue(), Hue::Named(7));
        assert_eq!(work.home, data.join("workspaces").join(&work.id));
        assert!(owns_folder(&work, &data));
        assert!(
            !owns_folder(&list.workspaces[0], &data),
            "~/.zorel is never deleted by a removal"
        );
        let other = list.create("Estudos", Hue::Named(2), &data, 2.0).expect("made");
        assert_ne!(other.id, work.id, "the same instant still gives another id");
        assert_eq!(list.ids(), vec![FIRST.to_string(), work.id.clone(), other.id.clone()]);
        list.rename(&work.id, "Empresa").expect("renamed");
        list.recolor(&work.id, Hue::parse("#3a7bd5").expect("a colour"))
            .expect("recoloured");
        let work_now = list.get(&work.id).expect("there");
        assert_eq!((work_now.name.as_str(), work_now.initial()), ("Empresa", "E".into()));
        assert!(
            matches!(work_now.hue(), Hue::Custom(_)),
            "a colour of one's own (fitted)"
        );
        assert_eq!(list.rename("nope", "x"), Err(Refusal::Unknown));
        list.remove(FIRST).expect("not the last");
        list.remove(&other.id).expect("not the last");
        assert_eq!(list.remove(&work.id), Err(Refusal::Last));
    }

    #[test]
    fn a_folder_inside_another_workspace_is_refused() {
        let root = temp("nested");
        // The app's data folder inside the first workspace's folder (an odd setup): a new folder would nest.
        let mut list = Workspaces::first(root.clone(), "Pessoal", 1.0);
        assert_eq!(
            list.create("Trabalho", Hue::Named(0), &root.join("data"), 2.0),
            Err(Refusal::Nested)
        );
    }
}
