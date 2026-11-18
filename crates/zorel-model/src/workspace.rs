// The chat workspace's memory on this computer (the web keeps it in localStorage): the side tabs and the shells pinned
// to the chat's title row, and each chat's Terminal layout (which shells share a tab, and how the tab splits). A small
// JSON file in the config folder, like the preferences; missing or unreadable means nothing pinned and no layout.
use std::{collections::BTreeMap, path::PathBuf};

use serde::{Deserialize, Serialize};

use crate::prefs::{config_dir, load_json, save_json};

/// A shell pinned to a chat's title row: its session and the label the row shows.
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct ShellPin {
    pub session: String,
    pub label: String,
}

/// How a tab's panes sit: side by side ("row") or stacked ("col").
#[derive(Default, Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Split {
    #[default]
    Row,
    Col,
}

/// One Terminal tab as remembered: how its panes sit and the sessions in them, first to last.
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct TabLayout {
    pub split: Split,
    pub sessions: Vec<String>,
}

/// Everything the workspace keeps on this computer.
#[derive(Default, Serialize, Deserialize, Clone, PartialEq, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Workspace {
    /// The side tabs pinned to the title row ("changes", "git", "files", "browser", "terminal"), in pin order.
    pub side_pins: Vec<String>,
    /// The shells pinned to the title row, per chat (a shell lives in one chat).
    pub shell_pins: BTreeMap<String, Vec<ShellPin>>,
    /// Each chat's Terminal tabs, as they were left.
    pub layouts: BTreeMap<String, Vec<TabLayout>>,
}

fn file() -> Option<PathBuf> {
    config_dir().map(|d| d.join("native-workspace.json"))
}

impl Workspace {
    /// From disk: once, when a chat first needs it.
    pub fn load() -> Self {
        load_json(file())
    }

    /// Writes it to disk; a failure only logs.
    pub fn save(&self) {
        save_json(file(), self, "workspace");
    }

    pub fn side_pinned(&self, tab: &str) -> bool {
        self.side_pins.iter().any(|t| t == tab)
    }

    /// Pins the tab, or unpins it when it is pinned. Returns whether it is pinned now.
    pub fn toggle_side_pin(&mut self, tab: &str) -> bool {
        if let Some(at) = self.side_pins.iter().position(|t| t == tab) {
            self.side_pins.remove(at);
            false
        } else {
            self.side_pins.push(tab.to_string());
            true
        }
    }

    /// The chat's pinned shells, in pin order (none: an empty slice).
    pub fn shell_pins(&self, chat: &str) -> &[ShellPin] {
        self.shell_pins.get(chat).map_or(&[], Vec::as_slice)
    }

    pub fn shell_pinned(&self, chat: &str, session: &str) -> bool {
        self.shell_pins(chat).iter().any(|p| p.session == session)
    }

    /// Pins the shell, or unpins it when it is pinned.
    pub fn toggle_shell_pin(&mut self, chat: &str, pin: ShellPin) {
        let pins = self.shell_pins.entry(chat.to_string()).or_default();
        if let Some(at) = pins.iter().position(|p| p.session == pin.session) {
            pins.remove(at);
        } else {
            pins.push(pin);
        }
        if self.shell_pins.get(chat).is_some_and(Vec::is_empty) {
            self.shell_pins.remove(chat);
        }
    }

    /// A shell that closed leaves the title row.
    pub fn drop_shell_pin(&mut self, chat: &str, session: &str) {
        if let Some(pins) = self.shell_pins.get_mut(chat) {
            pins.retain(|p| p.session != session);
            if pins.is_empty() {
                self.shell_pins.remove(chat);
            }
        }
    }

    /// The chat's Terminal tabs as they were left (none: an empty slice).
    pub fn layout(&self, chat: &str) -> &[TabLayout] {
        self.layouts.get(chat).map_or(&[], Vec::as_slice)
    }

    /// Remembers the chat's Terminal tabs (an empty list forgets them).
    pub fn set_layout(&mut self, chat: &str, tabs: Vec<TabLayout>) {
        if tabs.is_empty() {
            self.layouts.remove(chat);
        } else {
            self.layouts.insert(chat.to_string(), tabs);
        }
    }
}

/// The Terminal tabs a chat opens with: the remembered tabs, keeping only the shells the engine still has (each
/// once, in the first tab that names it), then one tab for each shell no remembered tab holds, in the engine's order.
pub fn restore(saved: &[TabLayout], alive: &[String]) -> Vec<TabLayout> {
    let mut placed: Vec<String> = Vec::new();
    let mut tabs: Vec<TabLayout> = Vec::new();
    for tab in saved {
        let sessions: Vec<String> = tab
            .sessions
            .iter()
            .filter(|id| alive.contains(id) && !placed.contains(id))
            .cloned()
            .collect();
        placed.extend(sessions.iter().cloned());
        if !sessions.is_empty() {
            tabs.push(TabLayout {
                split: tab.split,
                sessions,
            });
        }
    }
    for id in alive.iter().filter(|id| !placed.contains(id)) {
        tabs.push(TabLayout {
            split: Split::Row,
            sessions: vec![id.clone()],
        });
    }
    tabs
}

#[cfg(test)]
mod tests {
    use super::{ShellPin, Split, TabLayout, Workspace, restore};

    fn ids(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn side_pins_toggle_in_pin_order() {
        let mut w = Workspace::default();
        assert!(w.toggle_side_pin("git"));
        assert!(w.toggle_side_pin("files"));
        assert_eq!(w.side_pins, ids(&["git", "files"]));
        assert!(!w.toggle_side_pin("git"), "a second press unpins");
        assert!(w.side_pinned("files") && !w.side_pinned("git"));
    }

    #[test]
    fn shell_pins_belong_to_their_chat_and_drop_with_their_shell() {
        let mut w = Workspace::default();
        let pin = |s: &str| ShellPin {
            session: s.into(),
            label: format!("Shell {s}"),
        };
        w.toggle_shell_pin("chat-a", pin("s1"));
        w.toggle_shell_pin("chat-a", pin("s2"));
        w.toggle_shell_pin("chat-b", pin("s3"));
        assert!(w.shell_pinned("chat-a", "s1") && !w.shell_pinned("chat-b", "s1"));
        w.drop_shell_pin("chat-a", "s1");
        assert_eq!(w.shell_pins("chat-a"), &[pin("s2")]);
        w.drop_shell_pin("chat-a", "s2");
        assert!(w.shell_pins("chat-a").is_empty());
        assert!(!w.shell_pins.contains_key("chat-a"), "an empty chat is forgotten");
    }

    #[test]
    fn a_remembered_layout_keeps_only_the_shells_still_alive_each_once() {
        let saved = vec![
            TabLayout {
                split: Split::Col,
                sessions: ids(&["a", "gone", "b"]),
            },
            TabLayout {
                split: Split::Row,
                sessions: ids(&["b", "c"]),
            },
            TabLayout {
                split: Split::Row,
                sessions: ids(&["gone"]),
            },
        ];
        let got = restore(&saved, &ids(&["a", "b", "c", "d"]));
        assert_eq!(
            got,
            vec![
                TabLayout {
                    split: Split::Col,
                    sessions: ids(&["a", "b"]),
                },
                TabLayout {
                    split: Split::Row,
                    sessions: ids(&["c"]),
                },
                TabLayout {
                    split: Split::Row,
                    sessions: ids(&["d"]),
                },
            ],
            "b stays in its first tab; the shell no tab names gets one of its own"
        );
    }

    #[test]
    fn a_layout_round_trips_in_the_file_with_camel_case_names() {
        let mut w = Workspace::default();
        w.set_layout(
            "chat-a",
            vec![TabLayout {
                split: Split::Col,
                sessions: ids(&["s1"]),
            }],
        );
        let text = serde_json::to_string(&w).expect("json");
        assert!(
            text.contains("\"sidePins\"") && text.contains("\"shellPins\""),
            "camelCase keys"
        );
        assert!(text.contains("\"split\":\"col\""));
        let back: Workspace = serde_json::from_str(&text).expect("back");
        assert_eq!(back, w);
        assert!(
            serde_json::from_str::<Workspace>("{\"unknown\":1}").is_ok(),
            "missing fields fall back"
        );
    }
}
