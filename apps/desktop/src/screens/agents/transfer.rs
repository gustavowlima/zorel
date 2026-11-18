// An agent's file (parity 7.3 and 7.4; the web's exportAgent and importedAgent): the profile without the account, as
// zorel_model::agent_file writes and reads it. Export is an item of an agent's ⋯ (the list row and the page); Import is an
// item of "New agent" and creates the agent in the project it started from, then opens it. A file that doesn't work says
// why, in a dialog; the engine's words are shown when it refuses the agent.
use std::path::Path;

use gpui_kit::{assets::IconName, component::WindowExt as _, *};
use rust_i18n::t;
use serde_json::Value;
use zorel_model::agent_file::{self, Refusal};

use super::{Go, request};
use crate::{
    net::types::Agent,
    route::Route,
    state::store::{Method, Store},
    ui::{button::Button, dialog, menu::Menu},
};

/// A file bigger than this is not an agent's: the cap keeps a wrong pick from being read whole.
const MAX_BYTES: u64 = 1 << 20;

/// The ⋯ item that saves the agent's file (the list row and the agent page share it).
pub(crate) fn export_item(menu: Menu, agent: &Agent) -> Menu {
    let file = agent_file::export(&serde_json::to_value(agent).unwrap_or_default());
    menu.item(t!("agent.export").into_owned(), move |window, cx| {
        export(&file, window, cx)
    })
    .icon(IconName::Download)
}

/// The "New agent" item that makes an agent from a file, in `project` (None: every project), and opens it.
pub(crate) fn import_item(menu: Menu, store: Entity<Store>, project: Option<String>, go: Go) -> Menu {
    menu.item(t!("agents.importFile").into_owned(), move |window, cx| {
        import(store.clone(), project.clone(), go.clone(), window, cx)
    })
    .icon(IconName::Upload)
}

/// Asks where to save the file (the web's name: the agent's name, lower case and dashed, then .agent.json), and writes it.
fn export(file: &Value, window: &mut Window, cx: &mut App) {
    let suggested = format!("{}.agent.json", slug(file["name"].as_str().unwrap_or_default()));
    let picked = cx.prompt_for_new_path(&dirs::download_dir().unwrap_or_default(), Some(&suggested));
    let text = format!("{}\n", serde_json::to_string_pretty(file).unwrap_or_default());
    let shown = window.window_handle();
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(path))) = picked.await else { return };
        if let Err(e) = std::fs::write(&path, text) {
            eprintln!("export agent: {e}");
            let _ = shown.update(cx, |_, window, cx| {
                notice(window, cx, t!("agent.exportFailed").into_owned(), None)
            });
        }
    })
    .detach();
}

/// Asks for a file, reads it and makes the agent. The new agent opens; a refused file or refused agent says why.
fn import(store: Entity<Store>, project: Option<String>, go: Go, window: &mut Window, cx: &mut App) {
    let picked = cx.prompt_for_paths(PathPromptOptions {
        files: true,
        directories: false,
        multiple: false,
        prompt: None,
    });
    let http = store.read(cx).http.clone();
    let shown = window.window_handle();
    cx.spawn(async move |cx| {
        let Ok(Ok(Some(paths))) = picked.await else { return };
        let Some(path) = paths.into_iter().next() else { return };
        let payload = match read(&path).and_then(|text| agent_file::import(&text, project.as_deref())) {
            Ok(payload) => payload,
            Err(refusal) => {
                let why = (refusal == Refusal::NotAnAgent).then(|| t!("agent.importNotAgent").into_owned());
                let _ = shown.update(cx, |_, window, cx| {
                    notice(window, cx, t!("agent.importFailed").into_owned(), why)
                });
                return;
            }
        };
        match request(http, Method::Post, "/api/agents".to_string(), payload).await {
            Ok(made) => {
                store.update(cx, |s, cx| s.load(cx));
                if let Some(id) = made["id"].as_str() {
                    let route = Route::Agent { id: id.to_string() };
                    let _ = shown.update(cx, |_, window, cx| go(route, window, cx));
                }
            }
            Err(refused) => {
                let why = refused["message"]
                    .as_str()
                    .filter(|m| !m.is_empty())
                    .map(str::to_string);
                let _ = shown.update(cx, |_, window, cx| {
                    notice(window, cx, t!("agent.importFailed").into_owned(), why)
                });
            }
        }
    })
    .detach();
}

/// The file's text, when it is small enough to be an agent's.
fn read(path: &Path) -> Result<String, Refusal> {
    if !std::fs::metadata(path).is_ok_and(|m| m.len() <= MAX_BYTES) {
        return Err(Refusal::Unreadable);
    }
    std::fs::read_to_string(path).map_err(|_| Refusal::Unreadable)
}

/// The file name's part of the agent's name: lower case, each run of other characters a dash, never a dash at an end.
fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.to_lowercase().chars() {
        if c.is_ascii_alphanumeric() {
            out.push(c);
        } else if !out.ends_with('-') {
            out.push('-');
        }
    }
    let out = out.trim_matches('-');
    if out.is_empty() {
        "agent".to_string()
    } else {
        out.to_string()
    }
}

/// A dialog with a title, the reason when there is one, and Close.
fn notice(window: &mut Window, cx: &mut App, title: String, reason: Option<String>) {
    window.open_dialog(cx, move |dialog_, window, _| {
        let (title, reason) = (title.clone(), reason.clone());
        dialog::sheet(
            dialog_,
            window,
            dialog::Width::Sm,
            dialog::Sheet {
                title,
                description: reason,
                body: None,
                actions: vec![
                    Button::new("notice-close", t!("common.close").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                ],
            },
        )
    });
}

#[cfg(test)]
mod tests {
    use rust_i18n::t;
    use serde_json::json;

    use super::{MAX_BYTES, export_item, read, slug};
    use crate::{
        net::types::Agent,
        ui::menu::{Entry, Menu},
    };
    use zorel_model::agent_file::Refusal;

    fn agent() -> Agent {
        serde_json::from_value(json!({
            "id": "a1", "projectId": null, "name": "Mira", "title": "", "description": "", "instructions": "Be brief.",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    // Export is an item of the ⋯ of the row and the page; the item is the menu's first.
    #[test]
    fn export_is_the_first_item_of_the_menu_it_joins() {
        let entries = export_item(Menu::default(), &agent()).build();
        let expected = t!("agent.export").into_owned();
        assert!(matches!(&entries[0], Entry::Item { label, .. } if label.as_ref() == expected.as_str()));
    }

    #[test]
    fn the_file_name_is_the_agents_name_dashed() {
        assert_eq!(slug("Mira, the Editor!"), "mira-the-editor");
        assert_eq!(slug("!!!"), "agent", "no letters at all: the web's default name");
    }

    #[test]
    fn a_file_too_big_to_be_an_agent_is_not_read() {
        let big = std::env::temp_dir().join(format!("zorel-agent-big-{}.json", std::process::id()));
        std::fs::write(&big, vec![b' '; MAX_BYTES as usize + 1]).expect("a big file");
        assert_eq!(read(&big), Err(Refusal::Unreadable));
        let missing = big.with_extension("gone");
        assert_eq!(read(&missing), Err(Refusal::Unreadable));
    }
}
