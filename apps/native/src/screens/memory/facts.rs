// Memory › Facts: the owners' tabs and the search, the strip when something waits (Review), "Teach", each owner's
// facts in a card (in All: the pinned first, eight at most, "See all" opens the owner), and each fact's actions by
// its state: a new one (Keep, Edit, Move, Discard), one not confirmed in 60 days (Still true, Edit, Forget), an
// active one (pin, ⋯ Edit / Move to / Forget), a forgotten one (Restore, Delete for good).
use gpui_kit::{
    assets::IconName,
    base::input::{Textarea, TextareaState},
    component::{
        WindowExt as _,
        input::{Input, InputEvent},
    },
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde_json::json;

use super::{MemoryEvent, MemoryScreen, is_fact, stale};
use crate::{
    format,
    i18n::tn,
    net::types::{Memory, MemoryOrigin, MemoryState},
    route::Route,
    screens::settings::{heading, list, row},
    state::store::{Method, Store},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        face::AgentFace,
        icon::icon,
        menu::{self, Menu},
        motion,
        segmented::Segmented,
        space,
    },
};

const GROUP_LIMIT: usize = 8;

/// Whose a scope is, in words: about you, an agent's notes, a project.
pub(super) fn owner_name(scope: &str, store: &Store) -> String {
    if scope == "user" {
        return t!("memory.aboutYou").into_owned();
    }
    if let Some(id) = scope.strip_prefix("agent:") {
        return store.agents.iter().find(|a| a.id == id).map_or_else(
            || t!("scope.unknown").into_owned(),
            |a| t!("memory.notesOf", name = a.name).into_owned(),
        );
    }
    let id = scope.strip_prefix("project:").unwrap_or(scope);
    store
        .projects
        .iter()
        .find(|p| p.id == id)
        .map_or_else(|| scope.to_string(), |p| p.name.clone())
}

/// A scope's mark: the agent's face, a folder for a project, a person for "about you".
pub(super) fn scope_mark(scope: &str, store: &Store, p: &Palette) -> AnyElement {
    match scope.strip_prefix("agent:") {
        Some(id) => AgentFace::new(SharedString::from(format!("scope-{scope}")), store.tone(Some(id)))
            .size(16.)
            .into_any_element(),
        None if scope.starts_with("project:") => {
            icon(IconName::Folder, 14.).text_color(p.text_muted).into_any_element()
        }
        None => icon(IconName::Users, 14.).text_color(p.text_muted).into_any_element(),
    }
}

/// Where a fact can go: you, a project or a teammate's notes, never where it is.
fn destinations(m: &Memory, store: &Store) -> Vec<String> {
    std::iter::once("user".to_string())
        .chain(store.projects.iter().map(|p| format!("project:{}", p.id)))
        .chain(
            store
                .agents
                .iter()
                .filter(|a| a.builtin.is_none() && a.archived_at.is_none())
                .map(|a| format!("agent:{}", a.id)),
        )
        .filter(|s| *s != m.scope)
        .collect()
}

impl MemoryScreen {
    pub(super) fn facts_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        let column = div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .w_full()
            .max_w(px(760.))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6));
        if !store.loaded {
            return div()
                .size_full()
                .child(column.child(crate::ui::skeleton::rows("memory-sk", 5, window, cx)))
                .into_any_element();
        }
        let now = format::now_ms();
        let q = self.query.read(cx).value().trim().to_lowercase();
        let facts: Vec<Memory> = store.memories.iter().filter(|m| is_fact(m)).cloned().collect();
        let found: Vec<Memory> = facts
            .iter()
            .filter(|m| q.is_empty() || m.text.to_lowercase().contains(&q))
            .cloned()
            .collect();
        let waiting = facts
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Pending) || stale(m, now))
            .count();
        let body = if self.review {
            self.review_view(&found, now, window, cx)
        } else {
            self.owners_view(&facts, &found, waiting, now, window, cx)
        };
        let column = column.child(body);
        div()
            .relative()
            .size_full()
            .child(div().id("memory-facts").size_full().overflow_y_scroll().child(column))
            .children(self.receipt_bar(p, cx))
            .into_any_element()
    }

    fn owners_view(
        &mut self,
        facts: &[Memory],
        found: &[Memory],
        waiting: usize,
        now: f64,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let (tab, q_empty) = (self.tab.clone(), self.query.read(cx).value().trim().is_empty());
        let store = self.store.read(cx);
        let mut owners: Vec<String> = facts
            .iter()
            .filter(|m| !matches!(m.state, MemoryState::Forgotten) && m.scope != "user")
            .map(|m| m.scope.clone())
            .collect();
        owners.sort();
        owners.dedup();
        let any_forgotten = facts.iter().any(|m| matches!(m.state, MemoryState::Forgotten));
        let kept = |scope: &str| {
            facts
                .iter()
                .filter(|m| m.scope == scope && matches!(m.state, MemoryState::Active))
                .count()
        };
        // The tabs: All, About you, each owner, Forgotten.
        let mut tabs: Vec<(String, String)> = vec![
            ("all".into(), t!("memory.all").into_owned()),
            (
                "user".into(),
                with_count(t!("memory.aboutYou").into_owned(), kept("user")),
            ),
        ];
        tabs.extend(
            owners
                .iter()
                .map(|s| (s.clone(), with_count(owner_name(s, store), kept(s)))),
        );
        if any_forgotten {
            tabs.push(("forgotten".into(), t!("memory.forgotten").into_owned()));
        }
        let selected = tabs.iter().position(|(k, _)| *k == tab).unwrap_or(0);
        let keys: Vec<String> = tabs.iter().map(|(k, _)| k.clone()).collect();
        let view = cx.entity().downgrade();
        let switch = Segmented::new(
            "memory-owners",
            t!("memory.title").into_owned(),
            tabs.into_iter().map(|(_, l)| l.into()).collect(),
            selected,
            std::rc::Rc::new(move |ix, _, cx| {
                let key = keys[ix].clone();
                let _ = view.update(cx, |this, cx| this.open_tab(key, cx));
            }),
        )
        .quiet();
        let shown: Vec<Memory> = found
            .iter()
            .filter(|m| match tab.as_str() {
                "forgotten" => matches!(m.state, MemoryState::Forgotten),
                "all" => matches!(m.state, MemoryState::Active),
                scope => matches!(m.state, MemoryState::Active) && m.scope == scope,
            })
            .cloned()
            .collect();
        let groups: Vec<String> = match tab.as_str() {
            "all" => std::iter::once("user".to_string())
                .chain(owners.iter().cloned())
                .filter(|s| shown.iter().any(|m| &m.scope == s))
                .collect(),
            other => vec![other.to_string()],
        };
        let search = div()
            .w(px(220.))
            .px(px(space::X2_5))
            .py(px(space::X1))
            .rounded(px(theme::tokens::RADIUS_CONTROL))
            .border_1()
            .border_color(p.border)
            .bg(p.bg_field)
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(icon(IconName::Search, 14.).text_color(p.text_dim))
            .child(div().flex_1().child(Input::new(&self.query).appearance(false)));
        let head = div()
            .flex()
            .items_center()
            .gap(px(space::X4))
            .child(div().flex_1().min_w_0().overflow_hidden().child(switch))
            .child(search);
        let strip = (waiting > 0 && tab != "forgotten").then(|| {
            let fresh = facts.iter().filter(|m| matches!(m.state, MemoryState::Pending)).count();
            div()
                .flex()
                .items_center()
                .gap(px(space::X3))
                .px(px(space::X4))
                .py(px(space::X3))
                .rounded(px(theme::tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border)
                .bg(p.bg_surface)
                .child(icon(IconName::Inbox, 16.).text_color(p.text_muted))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .child(
                            div()
                                .font_weight(FontWeight::MEDIUM)
                                .child(tn("memory.waiting", waiting as i64)),
                        )
                        .child(
                            div()
                                .text_sm()
                                .text_color(p.text_muted)
                                .child(t!("memory.waitingParts", fresh = fresh, old = waiting - fresh).into_owned()),
                        ),
                )
                .child(
                    Button::new("memory-review", t!("memory.review").into_owned())
                        .variant(Variant::Primary)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.review = true;
                            cx.notify();
                        })),
                )
        });
        let teach = (tab == "all" || tab == "user").then(|| {
            div()
                .flex()
                .items_center()
                .gap(px(space::X2_5))
                .px(px(space::X3))
                .py(px(space::X2))
                .rounded(px(theme::tokens::RADIUS_CARD))
                .border_1()
                .border_color(p.border_strong)
                .bg(p.bg_field)
                .child(icon(IconName::Plus, 15.).text_color(p.text_dim))
                .child(div().flex_1().child(Input::new(&self.teach).appearance(false)))
        });
        let mut blocks: Vec<AnyElement> = Vec::new();
        for scope in &groups {
            let mine: Vec<Memory> = shown
                .iter()
                .filter(|m| &m.scope == scope || tab == "forgotten")
                .cloned()
                .collect();
            blocks.push(self.owner_group(scope, &mine, tab == "all" && q_empty, tab == "all", now, window, cx));
        }
        if shown.is_empty() {
            let (title, hint) = match (tab.as_str(), facts.is_empty()) {
                ("forgotten", _) => (t!("memory.noneForgotten"), t!("memory.forgottenHint")),
                (_, true) => (t!("memory.empty"), t!("memory.emptyHint")),
                _ => (t!("memory.noneHere"), t!("memory.emptyHint")),
            };
            blocks.push(
                crate::ui::scene::inset(
                    "memory-empty",
                    crate::ui::scene::Moment::Notebook,
                    title.into_owned(),
                    Some(hint.into_owned().into()),
                    window,
                    cx,
                )
                .into_any_element(),
            );
        } else if tab == "forgotten" {
            blocks.push(
                div()
                    .text_sm()
                    .text_color(p.text_dim)
                    .child(t!("memory.forgottenHint").into_owned())
                    .into_any_element(),
            );
        }
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(head)
            .child(motion::enter(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X8))
                    .children(strip)
                    .children(teach)
                    .children(blocks),
                SharedString::from(format!("memory-tab-{tab}")),
                motion::PAGE_MS,
                4.,
            ))
            .into_any_element()
    }

    #[allow(clippy::too_many_arguments)]
    fn owner_group(
        &mut self,
        scope: &str,
        facts: &[Memory],
        limited: bool,
        titled: bool,
        now: f64,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let mut ordered = facts.to_vec();
        if limited {
            ordered.sort_by_key(|m| !m.essential.unwrap_or(false));
            ordered.truncate(GROUP_LIMIT);
        }
        let rows: Vec<AnyElement> = ordered
            .iter()
            .map(|m| self.fact_row(m, false, false, now, window, cx))
            .collect();
        let more = ordered.len() < facts.len();
        let card = list(String::new(), rows, space::X3, p);
        if !titled {
            return card.into_any_element();
        }
        let store = self.store.read(cx);
        let name = owner_name(scope, store);
        let audience = match scope {
            "user" => t!("memory.seenByAll").into_owned(),
            s if s.starts_with("agent:") => {
                t!("memory.seenByAgent", name = store.agent_name(s.strip_prefix("agent:"))).into_owned()
            }
            _ => t!("memory.seenByProject", name = name).into_owned(),
        };
        let mark = scope_mark(scope, store, p);
        let open = scope.to_string();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X2))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .child(mark)
                    .child(heading(name, p))
                    .child(div().text_sm().text_color(p.text_dim).child(format!("· {audience}"))),
            )
            .child(card)
            .when(more, |d| {
                d.child(
                    div().flex().child(
                        Button::new(
                            SharedString::from(format!("see-all-{scope}")),
                            t!("memory.seeAll", count = facts.len()).into_owned(),
                        )
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| this.open_tab(open.clone(), cx))),
                    ),
                )
            })
            .into_any_element()
    }

    fn review_view(&mut self, found: &[Memory], now: f64, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let pending: Vec<Memory> = found
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Pending))
            .cloned()
            .collect();
        let old: Vec<Memory> = found.iter().filter(|m| stale(m, now)).cloned().collect();
        let fresh_rows: Vec<AnyElement> = if pending.is_empty() {
            vec![crate::screens::settings::note(t!("memory.nothingNew").into_owned(), p)]
        } else {
            pending
                .iter()
                .map(|m| self.fact_row(m, true, false, now, window, cx))
                .collect()
        };
        let old_rows: Vec<AnyElement> = if old.is_empty() {
            vec![crate::screens::settings::note(
                t!("memory.allConfirmed").into_owned(),
                p,
            )]
        } else {
            old.iter()
                .map(|m| self.fact_row(m, true, true, now, window, cx))
                .collect()
        };
        let approval = self.store.read(cx).memory_approval.clone();
        let store = self.store.clone();
        let pick: crate::ui::select::OnPick = std::rc::Rc::new(move |v, _, cx| {
            let body = json!({ "approval": v });
            store.update(cx, |s, cx| {
                s.write(Method::Put, "/api/preferences/memory-approval".to_string(), body, cx)
                    .detach()
            });
        });
        let select = crate::ui::select::Select::new(
            "memory-approval",
            t!("memory.approval").into_owned(),
            ["review", "undo"]
                .iter()
                .map(|k| crate::ui::select::SelectOption {
                    id: k.to_string(),
                    label: t!(if *k == "review" {
                        "memory.approvalReview"
                    } else {
                        "memory.approvalUndo"
                    })
                    .into_owned()
                    .into(),
                    mark: crate::ui::select::Mark::None,
                })
                .collect(),
            approval,
            pick,
        )
        .filled();
        div()
            .flex()
            .flex_col()
            .gap(px(space::X6))
            .child(
                div().flex().child(
                    Button::new("memory-back", t!("memory.title").into_owned())
                        .icon(IconName::ChevronLeft)
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.review = false;
                            cx.notify();
                        })),
                ),
            )
            .child(list(t!("memory.newTitle").into_owned(), fresh_rows, space::X3, p))
            .child(list(t!("memory.staleTitle").into_owned(), old_rows, space::X3, p))
            .child(list(
                t!("memory.approval").into_owned(),
                vec![row(
                    t!("memory.approvalTitle").into_owned(),
                    t!("memory.approvalHint").into_owned(),
                    select.into_any_element(),
                    p,
                )],
                space::X3,
                p,
            ))
            .into_any_element()
    }

    /// One fact: its sentence (or its text being edited), who and where it came from, and its actions.
    fn fact_row(
        &mut self,
        m: &Memory,
        show_scope: bool,
        old: bool,
        now: f64,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let editing = self
            .editing
            .as_ref()
            .filter(|(id, _)| *id == m.id)
            .map(|(_, a)| a.clone());
        let store = self.store.read(cx);
        let target = m
            .replaces
            .as_ref()
            .and_then(|r| store.memories.iter().find(|x| &x.id == r))
            .cloned();
        let owner = m
            .scope
            .strip_prefix("agent:")
            .and_then(|id| store.agents.iter().find(|a| a.id == id));
        let who = match (&m.origin, owner, &m.state) {
            (MemoryOrigin::Manual, _, _) => t!("memory.youWrote").into_owned(),
            (_, Some(a), MemoryState::Pending) => t!("memory.wantsToKeep", name = a.name).into_owned(),
            (_, Some(a), _) => t!("memory.kept", name = a.name).into_owned(),
            _ => t!("memory.learned").into_owned(),
        };
        let chat = m
            .chat_id
            .as_ref()
            .and_then(|id| store.chat(id))
            .map(|c| (c.id.clone(), crate::labels::chat_title(c)));
        let scope_line = show_scope.then(|| (scope_mark(&m.scope, store, p), owner_name(&m.scope, store)));
        let forgotten = matches!(m.state, MemoryState::Forgotten);
        let text: AnyElement = match (&editing, &target) {
            (Some(a), _) => div()
                .px(px(space::X2_5))
                .py(px(space::X1_5))
                .rounded(px(theme::tokens::RADIUS_CONTROL))
                .border_1()
                .border_color(p.accent_line)
                .bg(p.bg_field)
                .child(Textarea::new(a))
                .into_any_element(),
            (None, Some(before)) => div()
                .flex()
                .flex_col()
                .gap(px(space::X0_5))
                .child(div().text_color(p.diff_del).line_through().child(before.text.clone()))
                .child(div().text_color(p.diff_add).child(m.text.clone()))
                .into_any_element(),
            (None, None) => div()
                .when(forgotten, |d| d.text_color(p.text_muted).line_through())
                .child(m.text.clone())
                .into_any_element(),
        };
        let meta = if editing.is_some() {
            div()
                .text_sm()
                .text_color(p.text_dim)
                .child(t!("memory.editKeys").into_owned())
                .into_any_element()
        } else {
            let open_chat = chat.clone().map(|(id, title)| {
                Button::new(SharedString::from(format!("fact-chat-{}", m.id)), title)
                    .variant(Variant::Ghost)
                    .size(Size::Xs)
                    .on_click(
                        cx.listener(move |_, _, _, cx| cx.emit(MemoryEvent::Navigate(Route::Chat { id: id.clone() }))),
                    )
            });
            div()
                .flex()
                .flex_wrap()
                .items_center()
                .gap_x(px(space::X1_5))
                .text_sm()
                .text_color(p.text_dim)
                .when_some(scope_line, |d, (mark, name)| d.child(mark).child(name).child("·"))
                .child(if target.is_some() {
                    t!("knowledge.updatesFact").into_owned()
                } else {
                    who
                })
                .when_some(open_chat, |d, b| d.child(t!("memory.in").into_owned()).child(b))
                .child("·")
                .child(format::age(m.created_at, now, format::lang()))
                .when(m.essential.unwrap_or(false), |d| {
                    d.child("·").child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1))
                            .text_color(p.text_secondary)
                            .child(icon(IconName::Pin, 11.))
                            .child(t!("knowledge.essential").into_owned()),
                    )
                })
                .into_any_element()
        };
        let failed = self
            .failed
            .as_ref()
            .filter(|(id, _)| *id == m.id)
            .map(|(_, e)| e.clone());
        let actions = (editing.is_none()).then(|| self.fact_actions(m, old, target.is_some(), cx));
        div()
            .flex()
            .flex_col()
            .gap(px(space::X1_5))
            .px(px(space::X3))
            .py(px(space::X3))
            .child(
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X3))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .gap(px(space::X1))
                            .child(text)
                            .child(meta),
                    )
                    .children(actions),
            )
            .when_some(failed, |d, e| d.child(div().text_sm().text_color(p.danger).child(e)))
            .into_any_element()
    }

    fn fact_actions(&mut self, m: &Memory, old: bool, correction: bool, cx: &mut Context<Self>) -> AnyElement {
        let button = |key: &str, label: String, variant: Variant| {
            Button::new(SharedString::from(format!("fact-{key}-{}", m.id)), label)
                .variant(variant)
                .size(Size::Sm)
        };
        let mem = m.clone();
        let act = move |f: fn(&mut MemoryScreen, &Memory, &mut Context<MemoryScreen>)| {
            let mem = mem.clone();
            move |this: &mut MemoryScreen, _: &ClickEvent, _: &mut Window, cx: &mut Context<MemoryScreen>| {
                f(this, &mem, cx)
            }
        };
        let em = m.clone();
        let edit = move || {
            let m = em.clone();
            move |this: &mut MemoryScreen, _: &ClickEvent, window: &mut Window, cx: &mut Context<MemoryScreen>| {
                this.start_edit(&m, window, cx)
            }
        };
        let row = div().flex().flex_none().items_center().gap(px(space::X0_5));
        let forget = |label: &'static str| -> fn(&mut MemoryScreen, &Memory, &mut Context<MemoryScreen>) {
            match label {
                "discard" => |this, m, cx| {
                    let undo = json!({ "state": state_key(&m.state) });
                    this.patch(
                        m,
                        json!({ "state": "forgotten" }),
                        Some((t!("memory.discarded").into_owned(), undo)),
                        cx,
                    )
                },
                _ => |this, m, cx| {
                    let undo = json!({ "state": state_key(&m.state) });
                    this.patch(
                        m,
                        json!({ "state": "forgotten" }),
                        Some((t!("memory.forgot").into_owned(), undo)),
                        cx,
                    )
                },
            }
        };
        let keep: fn(&mut MemoryScreen, &Memory, &mut Context<MemoryScreen>) =
            |this, m, cx| this.patch(m, json!({ "state": "active" }), None, cx);

        match (&m.state, old) {
            (MemoryState::Pending, _) => row
                .child(
                    button(
                        "keep",
                        if correction {
                            t!("knowledge.applyImprovement")
                        } else {
                            t!("memory.keep")
                        }
                        .into_owned(),
                        Variant::Secondary,
                    )
                    .on_click(cx.listener(act(keep))),
                )
                .when(!correction, |r| {
                    r.child(
                        button("edit", t!("common.edit").into_owned(), Variant::Ghost).on_click(cx.listener(edit())),
                    )
                    .child(self.move_menu(m, cx))
                })
                .child(
                    button("discard", t!("inbox.discard").into_owned(), Variant::Ghost)
                        .on_click(cx.listener(act(forget("discard")))),
                )
                .into_any_element(),
            (MemoryState::Active, true) => row
                .child(
                    button("still", t!("memory.stillTrue").into_owned(), Variant::Secondary)
                        .on_click(cx.listener(act(keep))),
                )
                .child(button("edit", t!("common.edit").into_owned(), Variant::Ghost).on_click(cx.listener(edit())))
                .child(
                    button("forget", t!("knowledge.forget").into_owned(), Variant::Ghost)
                        .on_click(cx.listener(act(forget("forget")))),
                )
                .into_any_element(),
            (MemoryState::Active, false) => {
                let pinned = m.essential.unwrap_or(false);
                let pin: fn(&mut MemoryScreen, &Memory, &mut Context<MemoryScreen>) =
                    |this, m, cx| this.patch(m, json!({ "essential": !m.essential.unwrap_or(false) }), None, cx);
                row.child(
                    Button::icon_only(
                        SharedString::from(format!("fact-pin-{}", m.id)),
                        if pinned { IconName::PinOff } else { IconName::Pin },
                        if pinned {
                            t!("knowledge.notEssential")
                        } else {
                            t!("knowledge.essential")
                        }
                        .into_owned(),
                    )
                    .tooltip(t!("knowledge.essentialHint").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(act(pin))),
                )
                .child(self.more_menu(m, cx))
                .into_any_element()
            }
            (MemoryState::Forgotten, _) => {
                let restore: fn(&mut MemoryScreen, &Memory, &mut Context<MemoryScreen>) =
                    |this, m, cx| this.patch(m, json!({ "state": "active" }), None, cx);
                let store = self.store.clone();
                let id = m.id.clone();
                row.child(
                    button("restore", t!("knowledge.restore").into_owned(), Variant::Ghost)
                        .on_click(cx.listener(act(restore))),
                )
                .child(
                    button("delete", t!("memory.deleteForGood").into_owned(), Variant::Ghost)
                        .on_click(move |_, window, cx| delete_for_good(&store, id.clone(), window, cx)),
                )
                .into_any_element()
            }
        }
    }

    /// Edits a fact in place: Enter saves, leaving the field cancels.
    fn start_edit(&mut self, m: &Memory, window: &mut Window, cx: &mut Context<Self>) {
        let area = cx.new(|cx| {
            let mut s = TextareaState::new(window, cx);
            s.set_auto_grow(2, 6, cx);
            s.set_value(m.text.clone(), window, cx);
            s
        });
        area.focus_handle(cx).focus(window, cx);
        let mem = m.clone();
        cx.subscribe(&area, move |this, area, e: &InputEvent, cx| match e {
            InputEvent::PressEnter { shift: false, .. } => {
                let text = area.read(cx).value().trim().to_string();
                this.editing = None;
                if !text.is_empty() && text != mem.text {
                    this.patch(&mem, json!({ "text": text }), None, cx);
                }
                cx.notify();
            }
            InputEvent::Blur => {
                this.editing = None;
                cx.notify();
            }
            _ => {}
        })
        .detach();
        self.editing = Some((m.id.clone(), area));
        cx.notify();
    }

    fn move_menu(&self, m: &Memory, cx: &mut Context<Self>) -> AnyElement {
        menu::dropdown(
            SharedString::from(format!("fact-move-{}", m.id)),
            Button::new(
                SharedString::from(format!("fact-move-btn-{}", m.id)),
                t!("memory.move").into_owned(),
            )
            .variant(Variant::Ghost)
            .size(Size::Sm),
            self.move_items(m, false, cx),
        )
        .into_any_element()
    }

    fn more_menu(&self, m: &Memory, cx: &mut Context<Self>) -> AnyElement {
        menu::dropdown(
            SharedString::from(format!("fact-more-{}", m.id)),
            Button::icon_only(
                SharedString::from(format!("fact-more-btn-{}", m.id)),
                IconName::Ellipsis,
                t!("common.more").into_owned(),
            )
            .size(Size::Sm),
            self.move_items(m, true, cx),
        )
        .into_any_element()
    }

    /// Move to each place a fact can go; with `full`, Edit before and Forget after (an active fact's ⋯).
    fn move_items(&self, m: &Memory, full: bool, cx: &mut Context<Self>) -> menu::Items {
        let (view, m) = (cx.entity().downgrade(), m.clone());
        let store = self.store.read(cx);
        let places: Vec<(String, String)> = destinations(&m, store)
            .into_iter()
            .map(|d| (owner_name(&d, store), d))
            .collect();
        std::rc::Rc::new(move || {
            let mut menu = Menu::default();
            if full {
                let (view, m) = (view.clone(), m.clone());
                menu = menu
                    .item(t!("common.edit").into_owned(), move |window, cx| {
                        let _ = view.update(cx, |this, cx| this.start_edit(&m, window, cx));
                    })
                    .separator();
            }
            for (name, scope) in places.clone() {
                let (view, m) = (view.clone(), m.clone());
                let label = if full {
                    format!("{} {name}", t!("memory.moveTo"))
                } else {
                    name.clone()
                };
                menu = menu.item(label, move |_, cx| {
                    let undo = json!({ "scope": m.scope });
                    let receipt = (format!("{} {name}", t!("memory.movedTo")), undo);
                    let _ = view.update(cx, |this, cx| {
                        this.patch(&m, json!({ "scope": scope }), Some(receipt), cx)
                    });
                });
            }
            if full {
                let (view, m) = (view.clone(), m.clone());
                menu = menu
                    .separator()
                    .item(t!("knowledge.forget").into_owned(), move |_, cx| {
                        let undo = json!({ "state": "active" });
                        let receipt = (t!("memory.forgot").into_owned(), undo);
                        let _ = view.update(cx, |this, cx| {
                            this.patch(&m, json!({ "state": "forgotten" }), Some(receipt), cx)
                        });
                    });
            }
            menu.build()
        })
    }

    /// The receipt: what just left the list, and Undo puts it back; it rises in.
    fn receipt_bar(&self, p: &Palette, cx: &mut Context<Self>) -> Option<AnyElement> {
        let r = self.receipt.clone()?;
        Some(
            div()
                .absolute()
                .bottom(px(space::X5))
                .left_0()
                .right_0()
                .flex()
                .justify_center()
                .child(motion::enter(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .max_w(px(520.))
                        .px(px(space::X3))
                        .py(px(space::X2))
                        .rounded(px(theme::tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(p.border_strong)
                        .bg(p.bg_raised)
                        .shadow_lg()
                        .text_sm()
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .text_color(p.text_secondary)
                                .child(format!("{} · {}", r.label, r.text)),
                        )
                        .child(
                            Button::new("memory-undo", t!("memory.undo").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Sm)
                                .on_click(cx.listener(|this, _, _, cx| this.undo(cx))),
                        ),
                    SharedString::from(format!("receipt-{}", r.generation)),
                    motion::ENTER_MS,
                    8.,
                ))
                .into_any_element(),
        )
    }
}

fn with_count(label: String, n: usize) -> String {
    if n > 0 { format!("{label} {n}") } else { label }
}

fn state_key(s: &MemoryState) -> &'static str {
    match s {
        MemoryState::Pending => "pending",
        MemoryState::Active => "active",
        MemoryState::Forgotten => "forgotten",
    }
}

fn delete_for_good(store: &Entity<Store>, id: String, window: &mut Window, cx: &mut App) {
    let store = store.clone();
    window.open_dialog(cx, move |dialog, window, _| {
        let (store, id) = (store.clone(), id.clone());
        crate::ui::dialog::sheet(
            dialog,
            window,
            crate::ui::dialog::Width::Sm,
            crate::ui::dialog::Sheet {
                title: t!("memory.deleteTitle").into_owned(),
                description: Some(t!("memory.deleteBody").into_owned()),
                body: None,
                actions: vec![
                    Button::new("cancel", t!("common.cancel").into_owned())
                        .on_click(|_, window, cx| window.close_dialog(cx))
                        .into_any_element(),
                    Button::new("delete", t!("memory.deleteForGood").into_owned())
                        .variant(Variant::Destructive)
                        .on_click(move |_, window, cx| {
                            window.close_dialog(cx);
                            store.update(cx, |s, cx| {
                                s.memories.retain(|m| m.id != id);
                                cx.notify();
                            });
                            let path = format!("/api/memories/{id}");
                            store.update(cx, |s, cx| {
                                s.write(Method::Delete, path, serde_json::Value::Null, cx).detach()
                            });
                        })
                        .into_any_element(),
                ],
            },
        )
    });
}
