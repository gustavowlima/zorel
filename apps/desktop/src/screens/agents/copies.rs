// Agents working in a copy of their own (the web app's src/features/agent-copies.tsx): an agent that edited the same git project
// at the same time got a worktree on its own branch. One quiet row each, above the message box: whose copy and its
// branch, Merge into the project (a conflict leaves the project as it was), or Discard after a confirm. A refusal's words
// (git's own message) are shown under the row. The chat screen mounts `Copies` above its composer.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;
use zorel_model::chats::agent_working;

use crate::net::types::Chat;
use crate::state::store::{Method, Store};
use crate::theme;
use crate::ui::button::{Button, Size, Variant};
use crate::ui::icon::{self, icon};
use crate::ui::type_scale::{Step, TypeStep};
use crate::ui::{layout, space};

use super::request;

/// The copies of one chat: a row per agent working in its own worktree (nothing when there are none).
#[derive(IntoElement)]
pub struct Copies {
    store: Entity<Store>,
    chat: Chat,
}

/// The chat's copies, for the chat screen to mount above its message box: None when none is to show now. An agent's
/// copy waits while that agent's turn runs in the chat, so the person is asked about it only once the work is done.
pub fn copies(store: Entity<Store>, chat: Chat, cx: &App) -> Option<Copies> {
    let status = store.read(cx).status(&chat.id);
    let shown = chat.agent_worktrees.keys().any(|agent| !agent_working(status, agent));
    shown.then(|| Copies { store, chat })
}

/// One row's state: busy while a merge or discard runs, and the refusal's words after one fails.
#[derive(Default)]
struct CopyState {
    busy: bool,
    error: Option<String>,
}

impl RenderOnce for Copies {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let status = self.store.read(cx).status(&self.chat.id);
        let mut copies: Vec<(String, String, String)> = self
            .chat
            .agent_worktrees
            .iter()
            .filter(|(agent, _)| !agent_working(status, agent))
            .map(|(agent, wt)| {
                (
                    agent.clone(),
                    self.store.read(cx).agent_name(Some(agent)),
                    wt.branch.clone(),
                )
            })
            .collect();
        copies.sort_by(|a, b| a.1.cmp(&b.1));
        div().flex().flex_col().gap(px(space::X2)).mb(px(space::X2)).children(
            copies
                .into_iter()
                .map(|(agent, name, branch)| copy_row(&self.store, &self.chat.id, agent, name, branch, window, cx)),
        )
    }
}

fn copy_row(
    store: &Entity<Store>,
    chat: &str,
    agent: String,
    name: String,
    branch: String,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let state = window.use_keyed_state(SharedString::from(format!("copy-{chat}-{agent}")), cx, |_, _| {
        CopyState::default()
    });
    let (busy, error) = {
        let s = state.read(cx);
        (s.busy, s.error.clone())
    };
    let merge_path = format!("/api/chats/{chat}/agents/{agent}/worktree/merge");
    let discard_path = format!("/api/chats/{chat}/agents/{agent}/worktree");
    let merge = {
        let (store, state, path) = (store.clone(), state.clone(), merge_path);
        move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
            send(&store, &state, Method::Post, path.clone(), cx);
        }
    };
    let discard = {
        let (store, state, path, name) = (store.clone(), state.clone(), discard_path, name.clone());
        move |_: &ClickEvent, window: &mut Window, cx: &mut App| {
            ask_discard(&store, &state, path.clone(), name.clone(), window, cx);
        }
    };
    let row = div()
        .flex()
        .flex_col()
        .gap(px(space::X1_5))
        .child(
            div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap(px(space::X3))
                .child(icon(IconName::GitBranch, icon::MD).flex_none().text_color(p.text_muted))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .child(
                            div()
                                .type_size(Step::Body)
                                .truncate()
                                .child(t!("copies.line", agent = name.clone()).into_owned()),
                        )
                        .child(
                            div()
                                .font_family(crate::ui::code::MONO)
                                .type_size(Step::Small)
                                .text_color(p.text_muted)
                                .truncate()
                                .child(branch),
                        ),
                )
                .child(
                    Button::new(
                        SharedString::from(format!("copy-discard-{agent}")),
                        t!("copies.discard").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .disabled(busy)
                    .on_click(discard),
                )
                .child(
                    Button::new(
                        SharedString::from(format!("copy-merge-{agent}")),
                        t!("copies.merge").into_owned(),
                    )
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .disabled(busy)
                    .on_click(merge),
                ),
        )
        .when_some(error, |d, e| {
            d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
        });
    layout::card(p).child(row).into_any_element()
}

/// Sends a merge (POST) or a discard (DELETE) and reads the chats again; a refusal's words stay on the row.
fn send(store: &Entity<Store>, state: &Entity<CopyState>, method: Method, path: String, cx: &mut App) {
    let http = store.read(cx).http.clone();
    let (store, state) = (store.clone(), state.clone());
    state.update(cx, |s, cx| {
        s.busy = true;
        s.error = None;
        cx.notify();
    });
    cx.spawn(async move |cx| {
        let answer = request(http, method, path, json!({})).await;
        state.update(cx, |s, cx| {
            s.busy = false;
            s.error = answer.err().map(|refused| {
                refused["message"]
                    .as_str()
                    .map_or_else(|| t!("copies.failed").into_owned(), str::to_string)
            });
            cx.notify();
        });
        store.update(cx, |s, cx| s.reload_chats(cx));
    })
    .detach();
}

/// Discard asks first: its branch and changes are deleted for good.
fn ask_discard(
    store: &Entity<Store>,
    state: &Entity<CopyState>,
    path: String,
    name: String,
    window: &mut Window,
    cx: &mut App,
) {
    let (store, state) = (store.clone(), state.clone());
    crate::screens::settings::confirm_text(
        window,
        cx,
        t!("copies.discardTitle", agent = name).into_owned(),
        t!("copies.discardBody").into_owned(),
        t!("copies.discard").into_owned(),
        move |cx| send(&store, &state, Method::Delete, path.clone(), cx),
    );
}

#[cfg(test)]
mod tests {
    use gpui_kit::{
        AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, TestAppContext, Window,
        WindowHandle, base::Root, div, test::TestWindowExt,
    };
    use serde_json::{Value, json};

    use super::copies;
    use crate::net::types::{Chat, ChatStatus};
    use crate::screens::home::harness;
    use crate::state::store::Store;

    /// A view that mounts the chat's copies the way the chat screen does, and draws again when the store changes.
    struct Host {
        store: Entity<Store>,
        chat: String,
    }

    impl Host {
        fn new(store: Entity<Store>, chat: &str, cx: &mut Context<Self>) -> Self {
            cx.observe(&store, |_, _, cx| cx.notify()).detach();
            Self {
                store,
                chat: chat.to_string(),
            }
        }
    }

    impl Render for Host {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let chat = self.store.read(cx).chat(&self.chat).cloned();
            div().children(chat.and_then(|chat| copies(self.store.clone(), chat, cx)))
        }
    }

    /// A chat whose agent has a copy of its own on `branch`.
    fn chat(agent: &str) -> Chat {
        harness::wire(json!({
            "id": "chat-1", "title": "Chat", "createdAt": 1000.0, "position": null, "lastAt": null, "parentId": null,
            "projectId": "project-1", "agentIds": [agent], "model": "a/b", "accountId": null, "effort": null,
            "access": null, "agentWorktrees": { agent: { "path": "/tmp/copy", "branch": "zorel/copy-1" } },
            "learnedUntil": 0, "preview": null, "resumeAt": null, "summary": "", "modelPinned": false,
            "visibility": "private", "people": [], "summaryUntil": 0, "worktree": null
        }))
    }

    /// The chat's status: `running` while `agent` takes its turn, `idle` once it ended.
    fn status(state: &str, agent: &str) -> ChatStatus {
        let value: Value = json!({
            "chatId": "chat-1", "state": state, "agentId": agent, "agentIds": [], "label": "", "unread": false,
            "updatedAt": 0, "waits": []
        });
        harness::wire(value)
    }

    fn open(cx: &mut TestAppContext, agent: &str, state: &str, working: &str) -> (Entity<Store>, WindowHandle<Root>) {
        harness::globals(cx);
        let store = harness::store(cx);
        store.update(cx, |s, cx| {
            s.chats.chats = vec![chat(agent)];
            s.chats.statuses.insert("chat-1".to_string(), status(state, working));
            s.loaded = true;
            cx.notify();
        });
        let window = cx.update(|cx| {
            let (window, _) = gpui_kit::open_window(harness::options(), cx, {
                let store = store.clone();
                move |_, cx| cx.new(|cx| Host::new(store, "chat-1", cx))
            })
            .expect("the window opens");
            window.downcast::<Root>().expect("the root")
        });
        (store, window)
    }

    /// Whether the copy's row is drawn (its merge button is in the frame).
    fn shown(cx: &mut TestAppContext, window: WindowHandle<Root>) -> bool {
        harness::frame(cx, window, |window| window.try_find("copy-merge-agent-1").is_some())
    }

    fn set_status(cx: &mut TestAppContext, store: &Entity<Store>, state: &str, working: &str) {
        store.update(cx, |s, cx| {
            s.chats.statuses.insert("chat-1".to_string(), status(state, working));
            cx.notify();
        });
    }

    #[gpui_kit::test]
    async fn a_copy_waits_while_its_owner_works_in_the_chat_and_shows_after(cx: &mut TestAppContext) {
        let (store, window) = open(cx, "agent-1", "running", "agent-1");
        assert!(
            !shown(cx, window),
            "the owner is at work here: the copy is not offered yet"
        );
        set_status(cx, &store, "idle", "agent-1");
        assert!(shown(cx, window), "the owner's turn has ended: the copy is offered");
    }

    #[gpui_kit::test]
    async fn another_agent_at_work_does_not_hide_the_copy(cx: &mut TestAppContext) {
        let (_store, window) = open(cx, "agent-1", "running", "agent-2");
        assert!(shown(cx, window), "only the owner's turn holds the copy back");
    }
}
