// What the routines screen keeps between visits and restarts (the web keeps these in localStorage): a new routine's
// draft per agent, the unsaved steps and delivery of a saved routine with the version they were made on, and whether
// the tools' arguments are edited as JSON. One small file in the config folder; a file that can't be read keeps nothing.
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::flow::model::Graph;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Kept {
    /// A new routine's draft, by agent id ("" when no agent was picked).
    pub new: BTreeMap<String, NewDraft>,
    /// A saved routine's unsaved steps and delivery, by routine id.
    pub edits: BTreeMap<String, EditDraft>,
    /// Tools' arguments edited as JSON rather than as a form (one choice for every step).
    pub args_json: bool,
}

/// A new routine not created yet: its agent, name, steps and delivery (the delivery as the screen holds it).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewDraft {
    pub agent_id: String,
    pub name: String,
    pub steps: Graph,
    pub delivery: Value,
}

/// A saved routine's unsaved edits: offered back only while the routine is still at the version they were made on.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditDraft {
    pub base: Option<f64>,
    pub graph: Graph,
    pub delivery: Value,
}

/// The file: `routines-kept.json` in the config folder (ZOREL_CONFIG_DIR moves it, as for the preferences).
pub fn file() -> Option<PathBuf> {
    crate::prefs::config_dir().map(|dir| dir.join("routines-kept.json"))
}

/// What is kept in `path`; a missing or unreadable file keeps nothing.
pub fn load_from(path: &Path) -> Kept {
    crate::prefs::read_json(path)
}

/// Writes `kept` to `path`, creating its folder; a failure is for the caller to log.
pub fn save_to(path: &Path, kept: &Kept) -> std::io::Result<()> {
    crate::prefs::write_json(path, kept)
}

pub fn load() -> Kept {
    crate::prefs::load_json(file())
}

pub fn save(kept: &Kept) -> std::io::Result<()> {
    file().map_or(Ok(()), |path| save_to(&path, kept))
}

#[cfg(test)]
mod tests {
    use super::{EditDraft, Kept, NewDraft, load_from, save_to};
    use crate::routines::flow::model::Graph;

    #[test]
    fn what_is_kept_comes_back_as_it_was_left() {
        let path = std::env::temp_dir().join(format!("zorel-kept-{}.json", std::process::id()));
        let mut kept = Kept {
            args_json: true,
            ..Kept::default()
        };
        kept.new.insert(
            "a1".into(),
            NewDraft {
                agent_id: "a1".into(),
                name: "Morning".into(),
                steps: Graph::default(),
                delivery: serde_json::json!({ "tell": "brief" }),
            },
        );
        kept.edits.insert(
            "r1".into(),
            EditDraft {
                base: Some(3.0),
                graph: Graph::default(),
                delivery: serde_json::json!({}),
            },
        );
        save_to(&path, &kept).expect("written");
        assert_eq!(load_from(&path), kept);
        let _ = std::fs::remove_file(&path);
        assert_eq!(load_from(&path), Kept::default(), "a missing file keeps nothing");
    }

    #[test]
    fn a_file_that_does_not_read_keeps_nothing() {
        let path = std::env::temp_dir().join(format!("zorel-kept-bad-{}.json", std::process::id()));
        std::fs::write(&path, "{ not json").expect("written");
        assert_eq!(load_from(&path), Kept::default());
        let _ = std::fs::remove_file(&path);
    }
}
