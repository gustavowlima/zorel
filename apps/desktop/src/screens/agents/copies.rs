// Agents working in a copy of their own (the web app's src/features/agent-copies.tsx): an agent that edited the same git project
// at the same time got a worktree on its own branch. One quiet row each, above the message box: whose copy and its
// branch, Merge into the project (a conflict leaves the project as it was), or Discard after a confirm. A refusal's words
// (git's own message) are shown under the row. The chat screen mounts `Copies` above its composer.
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde_json::json;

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

/// The chat's copies, for the chat screen to mount above its message box.
pub fn copies(store: Entity<Store>, chat: Chat) -> Copies {
    Copies { store, chat }
}

/// One row's state: busy while a merge or discard runs, and the refusal's words after one fails.
#[derive(Default)]
struct CopyState {
    busy: bool,
    error: Option<String>,
}

impl RenderOnce for Copies {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let mut copies: Vec<(String, String, String)> = self
            .chat
            .agent_worktrees
            .iter()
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
