// Memory › Facts (the owner-approved prototype, 2026-11-17): three tabs (All, About you, Forgotten, each with its count),
// on All an owner filter (a menu: All, then each project and each agent's notes that hold facts, with their counts) and
// the search; one muted line under them says who sees what is listed. When facts are not confirmed in 60 days, a calm
// strip offers Review, which asks about one fact at a time in a card (Still true / Edit / Forget). Then "Teach" (a
// line that adds a fact to the owner in view), and the lists: on All with no filter, one group per owner (pinned first,
// three at most, "See all (n)" sets the filter); on About you or a filtered owner, "Always in context" (pinned),
// "Learned today" (kept at once, with Undo) and "Others"; on Forgotten, the forgotten facts with their owner. Each fact:
// its text, one origin line (who wrote or kept it, or the chat it was learned in, and its age), and its actions (Undo,
// pin, ⋯ Edit / Move to / Forget; forgotten: Restore, Delete for good). The header stays where it is; the groups and
// their facts are one long list (ui/long_list): a group's title is a row, each fact a row drawn in its group's card.
use std::rc::Rc;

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
use serde_json::{Value, json};

use super::{DAY_MS, MemoryEvent, MemoryScreen, STALE_DAYS, is_fact, stale};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    format,
    i18n::tn,
    net::types::{Memory, MemoryOrigin, MemoryState},
    route::Route,
    state::store::{Method, Store},
    theme::{self, tokens, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        icon::{self, icon},
        layout,
        long_list::{CardEnds, card_row, keyed},
        menu::{self, Menu},
        motion,
        segmented::Segmented,
        space,
    },
};

/// How many facts an owner's group shows on All before "See all".
const GROUP_LIMIT: usize = 3;
/// The tabs, in order: All (and its owner filter), About you, Forgotten.
const TABS: [&str; 4] = ["all", "user", "projects", "forgotten"];

/// Whose a scope is, in words: about you, an agent's notes, a project.
pub(crate) fn owner_name(scope: &str, store: &Store) -> String {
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

/// Where a fact can go: you, a project or a teammate's notes, never where it is.
pub(crate) fn destinations(m: &Memory, store: &Store) -> Vec<String> {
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

/// Who sees an owner's facts, in words ("Every agent sees these", "The agents of zero see these", "Only Leo sees these").
fn who_sees(scope: &str, store: &Store) -> String {
    match scope.strip_prefix("agent:") {
        _ if scope == "user" => t!("memory.seenByAll").into_owned(),
        Some(id) => t!("memory.seenByAgent", name = store.agent_name(Some(id))).into_owned(),
        None => t!("memory.seenByProject", name = owner_name(scope, store)).into_owned(),
    }
}

/// A group's title on All: "About you", a project's name, or an agent's work notes.
fn group_title(scope: &str, store: &Store) -> String {
    match scope.strip_prefix("agent:") {
        Some(id) => t!("memory.workNotes", name = store.agent_name(Some(id))).into_owned(),
        None => owner_name(scope, store),
    }
}

/// The rule beside a group's title (who sees it).
fn group_rule(scope: &str, store: &Store) -> String {
    match scope.strip_prefix("agent:") {
        _ if scope == "user" => t!("memory.visibleToAll").into_owned(),
        Some(id) => t!("memory.onlyAgentSees", name = store.agent_name(Some(id))).into_owned(),
        None => who_sees(scope, store),
    }
}

/// Learned today: an agent kept it at once, less than a day ago. It has Undo, and its own group in an owner's view.
pub(super) fn just_learned(m: &Memory, now: f64) -> bool {
    matches!(m.origin, MemoryOrigin::Auto) && now - m.created_at < DAY_MS
}

/// Where Teach adds a fact: the owner in view, or you (on All with no filter).
pub(super) fn teach_scope(tab: &str) -> &str {
    if TABS.contains(&tab) { "user" } else { tab }
}

/// The owner filter set on All: a project's or an agent's scope (None: All, About you or Forgotten).
pub(super) fn owner_filter(tab: &str) -> Option<&str> {
    (!TABS.contains(&tab)).then_some(tab)
}

/// A fact as its row draws it: the fact, whether its owner is named (on Forgotten), its text while it is being edited,
/// and the note of a change that was refused.
struct Fact {
    m: Memory,
    show_scope: bool,
    now: f64,
    editing: Option<Entity<TextareaState>>,
    failed: Option<String>,
}

/// A row of the facts list: a group's title (with who sees it, and "See all (n)" that sets the filter when the group is
/// cut short), a fact in its group's card, or a note under the list. `before` is the space above a row.
enum FactsRow {
    Title {
        key: String,
        title: String,
        hint: String,
        more: Option<(String, usize)>,
        before: Option<Pixels>,
    },
    Fact {
        fact: Box<Fact>,
        ends: CardEnds,
        before: Option<Pixels>,
    },
    Note {
        text: String,
        before: Option<Pixels>,
    },
    /// The quiet link at the list's foot that opens the forgotten facts.
    Forgotten {
        count: usize,
        before: Option<Pixels>,
    },
}

/// One group of the list: its title, the hint beside it, its facts, and the filter its "See all" sets with how many
/// facts the owner has.
struct Group {
    key: String,
    title: String,
    hint: String,
    facts: Vec<Memory>,
    more: Option<(String, usize)>,
}

impl MemoryScreen {
    pub(super) fn facts_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.read(cx);
        if !store.loaded {
            let column = div()
                .flex()
                .flex_col()
                .gap(px(space::X6))
                .w_full()
                .max_w(px(layout::PAGE_W))
                .mx_auto()
                .px(px(space::X6))
                .py(px(space::X6));
            return div()
                .size_full()
                .child(column.child(crate::ui::skeleton::rows("memory-sk", 5, window, cx)))
                .into_any_element();
        }
        let now = format::now_ms();
        let facts: Vec<Memory> = store.memories.iter().filter(|m| is_fact(m)).cloned().collect();
        let failed = store.memories_failed;
        self.sync_teach_hint(window, cx);
        let top = self.facts_header(&facts, now, window, cx);
        let body = self.facts_list(&facts, now, window, cx);
        // A read that failed says so above the list, with Try again. With nothing kept, the list's empty note would read
        // "Nothing kept yet" as if the read had worked, so it is not drawn (parity 8.5).
        let (notice, body) = match (failed, facts.is_empty()) {
            (true, true) => (Some(self.memories_failed_row(window)), div().into_any_element()),
            (true, false) => (Some(self.memories_failed_row(window)), body),
            (false, _) => (None, body),
        };
        div()
            .relative()
            .size_full()
            .child(
                div()
                    .flex()
                    .flex_col()
                    .size_full()
                    .child(top)
                    .children(notice)
                    .child(div().flex_1().min_h_0().child(body)),
            )
            .children(self.receipt_bar(p, cx))
            .into_any_element()
    }

    /// The notice of a memories read that failed: why, and Try again, which reads the memories again (parity 8.5).
    fn memories_failed_row(&self, window: &mut Window) -> AnyElement {
        let p = theme::palette(window);
        let store = self.store.clone();
        div()
            .max_w(px(layout::PAGE_W))
            .mx_auto()
            .w_full()
            .px(px(space::X6))
            .pb(px(space::X3))
            .child(layout::retry_row(
                p,
                "memory-retry",
                t!("common.loadFailed").into_owned(),
                move |_, _, cx| store.update(cx, |s, cx| s.reload_memories(cx)),
            ))
            .into_any_element()
    }

    /// Teach's placeholder names the owner it adds to; it is set when the owner in view changes.
    fn sync_teach_hint(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.teach_for == teach_scope(&self.tab) {
            return;
        }
        self.teach_for = teach_scope(&self.tab).to_string();
        let hint = {
            let store = self.store.read(cx);
            match teach_scope(&self.tab) {
                "user" => t!("memory.teachYou").into_owned(),
                s if s.starts_with("agent:") => {
                    t!("memory.teachAgent", name = store.agent_name(s.strip_prefix("agent:"))).into_owned()
                }
                s => t!("memory.teachAbout", name = owner_name(s, store)).into_owned(),
            }
        };
        self.teach.update(cx, |i, cx| i.set_placeholder(hint, window, cx));
    }

    /// Teaches the agents what the field says, on the owner in view; the field empties once the engine keeps it (a
    /// refused one keeps its words to try again).
    pub(super) fn teach_now(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let text = self.teach.read(cx).value().trim().to_string();
        if text.is_empty() {
            return;
        }
        let scope = teach_scope(&self.tab).to_string();
        let sent = self.write(
            Method::Post,
            "/api/memories".into(),
            json!({ "scope": scope, "kind": "fact", "title": "", "text": text }),
            cx,
        );
        let input = self.teach.clone();
        cx.spawn_in(window, async move |_, cx| {
            if sent.await.is_some() {
                let _ = input.update_in(cx, |i, window, cx| i.set_value("", window, cx));
            }
        })
        .detach();
    }

    /// The header: the tabs, the owner filter and the search, the line of who sees these, then the review strip (or the
    /// review card) and Teach. It stays put over the list.
    fn facts_header(&mut self, facts: &[Memory], now: f64, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let tab = self.tab.clone();
        let on_forgotten = tab == "forgotten";
        // The forgotten view has no tab: it is the link at the list's foot, so no pill is raised there.
        // The prototype's two tabs: everything, and what is known about you; a project or an agent is picked in the owner menu.
        let selected = match tab.as_str() {
            "all" => 0,
            "user" => 1,
            _ => usize::MAX,
        };
        let kept = |scope: Option<&str>| {
            facts
                .iter()
                .filter(|m| matches!(m.state, MemoryState::Active) && scope.is_none_or(|s| m.scope == s))
                .count()
        };
        let view = cx.entity().downgrade();
        let tabs = Segmented::new(
            "memory-owners",
            t!("memory.title").into_owned(),
            vec![
                format!("{} · {}", t!("memory.tab.all"), kept(None)).into(),
                format!("{} · {}", t!("memory.tab.personal"), kept(Some("user"))).into(),
            ],
            selected,
            Rc::new(move |ix, _, cx| {
                let _ = view.update(cx, |this, cx| this.open_tab(TABS[ix].to_string(), cx));
            }),
        )
        .quiet();
        let filter = (!on_forgotten && tab != "user").then(|| self.owner_menu(facts, cx));
        let head = div()
            .flex()
            .items_center()
            .justify_between()
            .gap(px(space::X3))
            .child(div().flex_none().child(tabs))
            .children(filter);
        let audience = {
            let store = self.store.read(cx);
            match tab.as_str() {
                "all" | "projects" => t!("memory.intro").into_owned(),
                "forgotten" => t!("memory.forgottenSub").into_owned(),
                scope => who_sees(scope, store),
            }
        };
        let stale_facts: Vec<Memory> = facts.iter().filter(|m| stale(m, now)).cloned().collect();
        let review = self.review_card(&stale_facts, now, window, cx);
        let strip = (!stale_facts.is_empty() && review.is_none() && !on_forgotten)
            .then(|| self.review_strip(stale_facts.len(), p, cx));
        let teach = (!on_forgotten && review.is_none()).then(|| self.teach_field(p, cx));
        div()
            .w_full()
            .max_w(px(layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .pt(px(space::X6))
            .pb(px(space::X8))
            .flex()
            .flex_col()
            .gap(px(space::X5))
            .child(
                div().flex().flex_col().gap(px(space::X2)).child(head).child(
                    div()
                        .id("memory-audience")
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(audience),
                ),
            )
            .children(strip)
            .children(review)
            .children(teach)
            .into_any_element()
    }

    /// The search of the top bar (the prototype's capsule), over the facts list.
    pub fn top_search(screen: &Entity<Self>, window: &mut Window, cx: &mut App) -> AnyElement {
        let p = theme::palette(window);
        let query = screen.read(cx).query.clone();
        div()
            .id("memory-find")
            .w(px(crate::theme::tokens::TOP_SEARCH_W))
            .h(px(crate::theme::tokens::TOP_SEARCH_H))
            .flex()
            .flex_none()
            .items_center()
            .gap(px(space::X2_5))
            .px(px(space::X3_5))
            .rounded_full()
            .bg(p.bg_control)
            .child(crate::ui::icon::icon(IconName::Search, crate::ui::icon::MD).text_color(p.text_muted))
            .child(div().flex_1().min_w_0().child(Input::new(&query).appearance(false)))
            .child(
                div()
                    .px(px(space::X1_5))
                    .rounded(px(crate::theme::tokens::RADIUS_TAG))
                    .bg(p.bg_hover)
                    .type_size(Step::Label)
                    .text_color(p.text_muted)
                    .child("\u{2318}F"),
            )
            .into_any_element()
    }

    /// The owner filter (on All): a menu of All, then "Projects" and "Agents" with each owner that holds facts and its
    /// count. Set, the button takes the accent's soft tone and the owner's name.
    fn owner_menu(&self, facts: &[Memory], cx: &mut Context<Self>) -> AnyElement {
        let store = self.store.read(cx);
        let filter = owner_filter(&self.tab).map(str::to_string);
        let kept = |scope: &str| {
            facts
                .iter()
                .filter(|m| m.scope == scope && matches!(m.state, MemoryState::Active))
                .count()
        };
        let owners: Vec<(String, String, usize)> = owners_of(facts.iter())
            .into_iter()
            .map(|s| (owner_name(&s, store), kept(&s), s))
            .map(|(name, n, s)| (s, name, n))
            .collect();
        let label = filter
            .as_deref()
            .map_or_else(|| t!("memory.owners").into_owned(), |s| owner_name(s, store));
        let trigger = Button::new("memory-owner-filter", label)
            .icon(IconName::ListFilter)
            .trailing(IconName::ChevronDown)
            .size(Size::Sm)
            .variant(if filter.is_some() {
                Variant::Chosen
            } else {
                Variant::Secondary
            });
        let view = cx.entity().downgrade();
        let items: menu::Items = Rc::new(move || {
            let pick = |scope: String| {
                let view = view.clone();
                move |_: &mut Window, cx: &mut App| {
                    let _ = view.update(cx, |this, cx| this.open_tab(scope.clone(), cx));
                }
            };
            let mut menu = Menu::default()
                .item(t!("memory.everyone").into_owned(), pick("all".into()))
                .checked(filter.is_none());
            for (heading, prefix) in [("nav.projects", "project:"), ("nav.agents", "agent:")] {
                let mine: Vec<&(String, String, usize)> =
                    owners.iter().filter(|(s, ..)| s.starts_with(prefix)).collect();
                if mine.is_empty() {
                    continue;
                }
                menu = menu.heading(t!(heading).into_owned());
                for (scope, name, n) in mine {
                    menu = menu
                        .item(name.clone(), pick(scope.clone()))
                        .checked(filter.as_deref() == Some(scope.as_str()))
                        // The count sits where a shortcut would: on the right, quiet.
                        .shortcut(n.to_string());
                }
            }
            menu.build()
        });
        menu::dropdown("memory-owner-menu", trigger, items).into_any_element()
    }

    /// The strip that says facts wait for a decision, with Review.
    fn review_strip(&self, waiting: usize, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        div()
            .flex()
            .items_center()
            .gap(px(space::X3))
            .px(px(space::X4))
            .py(px(space::X3))
            .rounded(px(tokens::RADIUS_CARD))
            .border_1()
            .border_color(motion::fade(p.warning, 0.18))
            .bg(motion::fade(p.warning, 0.07))
            .child(icon(IconName::Clock, icon::MD).text_color(p.warning))
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .child(
                        div()
                            .font_weight(FontWeight::MEDIUM)
                            .child(tn("memory.waiting", waiting as i64)),
                    )
                    .child(
                        div()
                            .text_color(p.text_secondary)
                            .child(t!("memory.staleHint", days = STALE_DAYS).into_owned()),
                    ),
            )
            .child(
                Button::new("memory-review", t!("memory.review").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.review = true;
                        this.reviewed.clear();
                        cx.notify();
                    })),
            )
            .into_any_element()
    }

    /// Review: one stale fact at a time, the first not yet answered in this review ("Still true? · 1 of N"), its text,
    /// where it came from, and Still true / Edit / Forget. None when not reviewing or when every one is answered.
    fn review_card(
        &self,
        stale: &[Memory],
        now: f64,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Option<AnyElement> {
        if !self.review {
            return None;
        }
        let left: Vec<&Memory> = stale.iter().filter(|m| !self.reviewed.contains(&m.id)).collect();
        let m = (*left.first()?).clone();
        let (at, count) = (self.reviewed.len() + 1, self.reviewed.len() + left.len());
        let p = theme::palette(window);
        let editing = self
            .editing
            .as_ref()
            .filter(|(id, _)| *id == m.id)
            .map(|(_, a)| a.clone());
        let text = match &editing {
            Some(area) => crate::ui::field::area(Textarea::new(area), p)
                .border_color(p.accent_line)
                .into_any_element(),
            None => div()
                .id(SharedString::from(format!("review-fact-{}", m.id)))
                .test_support()
                .type_size(Step::Lead)
                .child(m.text.clone())
                .into_any_element(),
        };
        let (view, store) = (cx.entity().downgrade(), self.store.clone());
        let fact = Fact {
            m: m.clone(),
            show_scope: false,
            now,
            editing: editing.clone(),
            failed: None,
        };
        let origin = origin_line(&fact, &view, &store, window, cx);
        let answer = |m: &Memory, body: Value, receipt: Option<(String, Value)>| {
            let m = m.clone();
            cx.listener(move |this: &mut Self, _: &ClickEvent, _, cx| {
                this.reviewed.push(m.id.clone());
                this.patch(&m, body.clone(), receipt.clone(), cx);
            })
        };
        let still = answer(&m, json!({ "state": "active" }), None);
        let forget = answer(
            &m,
            json!({ "state": "forgotten" }),
            Some((t!("memory.forgot").into_owned(), json!({ "state": "active" }))),
        );
        let edit = {
            let m = m.clone();
            cx.listener(move |this: &mut Self, _: &ClickEvent, window, cx| this.start_edit(&m, window, cx))
        };
        let card = layout::card(p).border_color(motion::fade(p.warning, 0.25)).child(
            div()
                .id("review-card")
                .test_support()
                .flex()
                .flex_col()
                .gap(px(space::X3))
                .p(px(space::X3))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(
                            div()
                                .flex_1()
                                .type_size(Step::Small)
                                .font_weight(FontWeight::MEDIUM)
                                .text_color(p.warning)
                                .child(t!("memory.reviewAt", at = at, count = count).into_owned()),
                        )
                        .child(
                            Button::new("review-leave", t!("memory.leaveReview").into_owned())
                                .variant(Variant::Ghost)
                                .size(Size::Xs)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.review = false;
                                    cx.notify();
                                })),
                        ),
                )
                .child(text)
                .child(origin)
                .when(editing.is_none(), |d| {
                    d.child(
                        div()
                            .flex()
                            .flex_wrap()
                            .gap(px(space::X2))
                            .child(
                                Button::new("review-still", t!("memory.stillTrue").into_owned())
                                    .variant(Variant::Primary)
                                    .size(Size::Sm)
                                    .on_click(still),
                            )
                            .child(
                                Button::new("review-edit", t!("common.edit").into_owned())
                                    .size(Size::Sm)
                                    .on_click(edit),
                            )
                            .child(
                                Button::new("review-forget", t!("knowledge.forget").into_owned())
                                    .variant(Variant::DangerGhost)
                                    .size(Size::Sm)
                                    .on_click(forget),
                            ),
                    )
                }),
        );
        Some(card.into_any_element())
    }

    /// Teach: one line in the field's tone, a + before it; its button turns primary once there is something to teach.
    fn teach_field(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let ready = !self.teach.read(cx).value().trim().is_empty();
        crate::ui::field::frame(
            div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(icon(IconName::Plus, icon::MD).text_color(p.text_muted))
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .child(Input::new(&self.teach).appearance(false)),
                )
                .child(
                    Button::new("memory-teach", t!("memory.teachAction").into_owned())
                        .variant(if ready { Variant::Primary } else { Variant::Secondary })
                        .size(Size::Xs)
                        .disabled(!ready)
                        .on_click(cx.listener(|this, _, window, cx| this.teach_now(window, cx))),
                ),
            p,
        )
        .pr(px(space::X1_5))
        .into_any_element()
    }

    /// The groups of the tab in view (see the file's head), with the search applied.
    fn groups(&self, facts: &[Memory], q: &str, now: f64, store: &Store) -> Vec<Group> {
        let found = |m: &&Memory| q.is_empty() || m.text.to_lowercase().contains(q);
        let active: Vec<Memory> = facts
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Active))
            .filter(found)
            .cloned()
            .collect();
        match self.tab.as_str() {
            "forgotten" => {
                let gone: Vec<Memory> = facts
                    .iter()
                    .filter(|m| matches!(m.state, MemoryState::Forgotten))
                    .filter(found)
                    .cloned()
                    .collect();
                if gone.is_empty() {
                    return Vec::new();
                }
                vec![Group {
                    key: "forgotten".into(),
                    title: tn("memory.forgottenCount", gone.len() as i64),
                    hint: String::new(),
                    facts: gone,
                    more: None,
                }]
            }
            "all" | "projects" => (self.tab == "all")
                .then(|| "user".to_string())
                .into_iter()
                .chain(owners_of(facts.iter()))
                .filter_map(|scope| {
                    let mut mine: Vec<Memory> = active.iter().filter(|m| m.scope == scope).cloned().collect();
                    if mine.is_empty() {
                        return None;
                    }
                    mine.sort_by_key(|m| !m.essential.unwrap_or(false));
                    let total = mine.len();
                    mine.truncate(GROUP_LIMIT);
                    Some(Group {
                        key: scope.clone(),
                        title: group_title(&scope, store),
                        hint: group_rule(&scope, store),
                        facts: mine,
                        more: (total > GROUP_LIMIT).then_some((scope, total)),
                    })
                })
                .collect(),
            scope => {
                let mine: Vec<&Memory> = active.iter().filter(|m| m.scope == scope).collect();
                let (always, rest): (Vec<&Memory>, Vec<&Memory>) =
                    mine.into_iter().partition(|m| m.essential.unwrap_or(false));
                let (today, others): (Vec<&Memory>, Vec<&Memory>) =
                    rest.into_iter().partition(|m| just_learned(m, now));
                [
                    ("always", always, "memory.alwaysTitle", "memory.alwaysHint"),
                    ("today", today, "memory.todayTitle", "memory.todayHint"),
                    ("others", others, "memory.othersTitle", "memory.othersHint"),
                ]
                .into_iter()
                .filter(|(_, list, ..)| !list.is_empty())
                .map(|(key, list, title, hint)| Group {
                    key: key.into(),
                    title: t!(title).into_owned(),
                    hint: t!(hint).into_owned(),
                    facts: list.into_iter().cloned().collect(),
                    more: None,
                })
                .collect()
            }
        }
    }

    /// The list under the header: the groups as rows (a title, then its facts in one card), the forgotten tab's note, or
    /// the empty state.
    fn facts_list(&mut self, facts: &[Memory], now: f64, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let q = self.query.read(cx).value().trim().to_lowercase();
        let groups = self.groups(facts, &q, now, self.store.read(cx));
        let on_forgotten = self.tab == "forgotten";
        if groups.is_empty() {
            let (title, hint) = match (on_forgotten, q.is_empty(), facts.is_empty()) {
                (_, false, _) => (
                    t!("memory.noMatch", query = self.query.read(cx).value().trim()).into_owned(),
                    None,
                ),
                (true, true, _) => (
                    t!("memory.noneForgotten").into_owned(),
                    Some(t!("memory.forgottenHint").into_owned()),
                ),
                (false, true, true) => (
                    t!("memory.empty").into_owned(),
                    Some(t!("memory.emptyHint").into_owned()),
                ),
                (false, true, false) => (
                    t!("memory.noneHere").into_owned(),
                    Some(t!("memory.emptyHint").into_owned()),
                ),
            };
            return div()
                .id("memory-empty-state")
                .test_support()
                .max_w(px(layout::PAGE_W))
                .mx_auto()
                .px(px(space::X6))
                .pb(px(space::X6))
                .child(crate::ui::scene::inset(
                    "memory-empty",
                    crate::ui::scene::Moment::Notebook,
                    title,
                    hint.map(Into::into),
                    window,
                    cx,
                ))
                .into_any_element();
        }
        let mut rows: Vec<(String, FactsRow)> = Vec::new();
        for g in groups {
            let before = (!rows.is_empty()).then(|| px(space::X6));
            rows.push((
                keyed(&format!("group-{}", g.key), (&g.title, &g.hint, &g.more)),
                FactsRow::Title {
                    key: g.key,
                    title: g.title,
                    hint: g.hint,
                    more: g.more,
                    before,
                },
            ));
            let count = g.facts.len();
            for (i, m) in g.facts.iter().enumerate() {
                let ends = CardEnds {
                    first: i == 0,
                    last: i + 1 == count,
                };
                // The card sits close under its title (the frame: 4px).
                let before = (i == 0).then(|| px(space::X1));
                rows.push(self.fact_entry(m, on_forgotten, now, ends, before));
            }
        }
        if on_forgotten {
            rows.push((
                keyed("forgotten-hint", ()),
                FactsRow::Note {
                    text: t!("memory.forgottenHint").into_owned(),
                    before: Some(px(space::X3)),
                },
            ));
        }
        let gone = facts
            .iter()
            .filter(|m| matches!(m.state, MemoryState::Forgotten))
            .count();
        if !on_forgotten && gone > 0 {
            rows.push((
                keyed("forgotten-link", gone),
                FactsRow::Forgotten {
                    count: gone,
                    before: Some(px(space::X4)),
                },
            ));
        }
        let (view, store) = (cx.entity().downgrade(), self.store.clone());
        let list = self
            .facts_rows
            .list(rows, move |row, window, cx| facts_row(row, &view, &store, window, cx));
        motion::enter(
            list.size_full()
                .max_w(px(layout::PAGE_W))
                .mx_auto()
                .px(px(space::X6))
                .pb(px(space::X6)),
            SharedString::from(format!("memory-tab-{}", self.tab)),
            motion::PAGE_MS,
            4.,
        )
    }

    /// A fact as a list row: its key carries what its height depends on (its text, its state, its card's ends), so a
    /// change to the fact is measured again; the row itself is drawn later, from this data.
    fn fact_entry(
        &self,
        m: &Memory,
        show_scope: bool,
        now: f64,
        ends: CardEnds,
        before: Option<Pixels>,
    ) -> (String, FactsRow) {
        let editing = self
            .editing
            .as_ref()
            .filter(|(id, _)| *id == m.id)
            .map(|(_, a)| a.clone());
        let failed = self
            .failed
            .as_ref()
            .filter(|(id, _)| *id == m.id)
            .map(|(_, e)| e.clone());
        let shape = (
            m.text.as_str(),
            m.scope.as_str(),
            m.replaces.as_deref(),
            m.chat_id.as_deref(),
            m.agent_id.as_deref(),
            failed.as_deref(),
            ends,
            [
                m.essential.unwrap_or(false),
                matches!(m.state, MemoryState::Forgotten),
                matches!(m.origin, MemoryOrigin::Manual),
                just_learned(m, now),
                editing.is_some(),
                show_scope,
                before.is_some(),
            ],
        );
        let key = keyed(&format!("fact-{}", m.id), shape);
        let fact = Fact {
            m: m.clone(),
            show_scope,
            now,
            editing,
            failed,
        };
        (
            key,
            FactsRow::Fact {
                fact: Box::new(fact),
                ends,
                before,
            },
        )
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
                        .pl(px(space::X4))
                        .pr(px(space::X2))
                        .py(px(space::X2))
                        .rounded(px(tokens::RADIUS_CARD))
                        .border_1()
                        .border_color(p.border_strong)
                        .bg(p.bg_float)
                        .shadow_lg()
                        .type_size(Step::Body)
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

/// One row of the facts list, drawn: a group's title, a fact in its card, or the note under the list. A press reaches
/// the screen through the weak handle; what the row reads comes from the store.
fn facts_row(
    row: &FactsRow,
    view: &WeakEntity<MemoryScreen>,
    store: &Entity<Store>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let (before, element): (Option<Pixels>, AnyElement) = match row {
        FactsRow::Title {
            key,
            title,
            hint,
            more,
            before,
        } => {
            let see_all = more.clone().map(|(scope, count)| {
                let view = view.clone();
                Button::new(
                    SharedString::from(format!("see-all-{scope}")),
                    t!("memory.seeAll", count = count).into_owned(),
                )
                .variant(Variant::Ghost)
                .size(Size::Xs)
                .on_click(move |_, _, cx| {
                    let _ = view.update(cx, |this, cx| this.open_tab(scope.clone(), cx));
                })
            });
            let line = div()
                .id(SharedString::from(format!("group-{key}")))
                .test_support()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .px(px(space::X1))
                .child(
                    div()
                        .type_size(Step::Small)
                        .font_weight(FontWeight::SEMIBOLD)
                        .text_color(p.text)
                        .child(title.clone()),
                )
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .type_size(Step::Small)
                        .text_color(p.text_muted)
                        .child(if hint.is_empty() {
                            String::new()
                        } else {
                            format!("· {hint}")
                        }),
                )
                .children(see_all);
            (*before, line.into_any_element())
        }
        FactsRow::Fact { fact, ends, before } => {
            let line = fact_row(fact, view, store, window, cx);
            (*before, card_row(line, *ends, px(space::X3), p))
        }
        FactsRow::Forgotten { count, before } => {
            let view = view.clone();
            let link = Button::new(
                "memory-forgotten-link",
                t!("memory.forgotten.link", count = count).into_owned(),
            )
            .variant(Variant::Link)
            .on_click(move |_, _, cx| {
                let _ = view.update(cx, |this, cx| this.open_tab("forgotten".into(), cx));
            });
            (*before, div().px(px(space::X1)).child(link).into_any_element())
        }
        FactsRow::Note { text, before } => {
            let line = div()
                .px(px(space::X1))
                .type_size(Step::Small)
                .text_color(p.text_muted)
                .child(text.clone());
            (*before, line.into_any_element())
        }
    };
    div()
        .when_some(before, |d, b| d.pt(b))
        .child(element)
        .into_any_element()
}

/// Where a fact came from, in one small line: an 8px mark (a hollow accent ring: you wrote it; the agent's hue: an
/// agent kept it; a hollow muted ring: learned in a chat, which is a link), its age, and on Forgotten its owner.
fn origin_line(
    fact: &Fact,
    view: &WeakEntity<MemoryScreen>,
    store: &Entity<Store>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let m = &fact.m;
    if fact.editing.is_some() {
        return div()
            .type_size(Step::Small)
            .text_color(p.text_muted)
            .child(t!("memory.editKeys").into_owned())
            .into_any_element();
    }
    let store_ref = store.read(cx);
    let replaces = m
        .replaces
        .as_ref()
        .is_some_and(|r| store_ref.memories.iter().any(|x| &x.id == r));
    let chat = m
        .chat_id
        .as_ref()
        .and_then(|id| store_ref.chat(id))
        .map(|c| (c.id.clone(), crate::labels::chat_title(c)));
    // The frame's meta line: "You said on 12 nov", "Learned on 15 nov"; a chat it was learned in is a link before its date.
    let date = format::day_month(m.created_at, format::lang());
    let (who, link) = match (&m.origin, chat) {
        _ if replaces => (t!("knowledge.updatesFact").into_owned(), None),
        (MemoryOrigin::Manual, _) => (t!("memory.saidOn", date = date).into_owned(), None),
        (_, Some(chat)) => (t!("memory.learnedIn").into_owned(), Some(chat)),
        _ => (t!("memory.learnedOn", date = date).into_owned(), None),
    };
    let trailing = (replaces || link.is_some()).then(|| format!("· {date}"));
    // The chat it came from is a link (secondary, underlined on hover), not more of the line's words.
    let open_chat = link.map(|(id, title)| {
        let view = view.clone();
        Button::new(SharedString::from(format!("fact-chat-{}", m.id)), title)
            .variant(Variant::Link)
            .on_click(move |_, _, cx| {
                let _ = view.update(cx, |_, cx| {
                    cx.emit(MemoryEvent::Navigate(Route::Chat {
                        id: id.clone(),
                        at: None,
                    }))
                });
            })
    });
    let owner = fact.show_scope.then(|| {
        div()
            .ml(px(space::X1))
            .px(px(space::X2))
            .rounded_full()
            .bg(p.bg_control)
            .type_step(Step::Label)
            .text_color(p.text_muted)
            .child(owner_name(&m.scope, store_ref))
    });
    div()
        .flex()
        .flex_wrap()
        .items_center()
        .gap_x(px(space::X1_5))
        .type_size(Step::Small)
        .text_color(p.text_muted)
        .child(who)
        .children(open_chat)
        .children(trailing)
        .children(owner)
        .into_any_element()
}

/// One fact: its sentence (or its text being edited, or what it replaces and with what), its origin line, and its
/// actions on its first line.
fn fact_row(
    fact: &Fact,
    view: &WeakEntity<MemoryScreen>,
    store: &Entity<Store>,
    window: &mut Window,
    cx: &mut App,
) -> AnyElement {
    let p = theme::palette(window);
    let m = &fact.m;
    let target = m
        .replaces
        .as_ref()
        .and_then(|r| store.read(cx).memories.iter().find(|x| &x.id == r))
        .cloned();
    let forgotten = matches!(m.state, MemoryState::Forgotten);
    let text: AnyElement = match (&fact.editing, &target) {
        (Some(a), _) => crate::ui::field::area(Textarea::new(a), p)
            .border_color(p.accent_line)
            .into_any_element(),
        (None, Some(before)) => div()
            .flex()
            .flex_col()
            .gap(px(space::X0_5))
            .child(div().text_color(p.diff_del).line_through().child(before.text.clone()))
            .child(div().text_color(p.diff_add).child(m.text.clone()))
            .into_any_element(),
        // A forgotten fact stays readable: its tone says it is set aside (the tab already names the state).
        (None, None) => div()
            .type_size(Step::Body)
            .font_weight(FontWeight::MEDIUM)
            .text_color(if forgotten { p.text_muted } else { p.text })
            .child(m.text.clone())
            .into_any_element(),
    };
    let meta = origin_line(fact, view, store, window, cx);
    let actions = fact
        .editing
        .is_none()
        .then(|| fact_actions(view, store, m, fact.now, p, cx));
    div()
        .id(SharedString::from(format!("fact-row-{}", m.id)))
        .test_support()
        .flex()
        .flex_col()
        .gap(px(space::X1_5))
        .px(px(space::X3))
        .py(px(space::X1_5))
        .child(
            div()
                .flex()
                .items_start()
                .gap(px(space::X4))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .flex_1()
                        .min_w_0()
                        .gap(px(space::X0_5))
                        .child(text)
                        .child(meta),
                )
                // The actions sit on the fact's first line, whatever their height.
                .children(actions.map(|a| {
                    div()
                        .flex()
                        .flex_none()
                        .items_center()
                        .h(px(tokens::LEADING_BODY))
                        .child(a)
                })),
        )
        .when_some(fact.failed.clone(), |d, e| {
            d.child(div().type_size(Step::Body).text_color(p.danger).child(e))
        })
        .into_any_element()
}

/// A fact's actions by its state. A forgotten one comes back (Restore) or goes for good (Delete for good). An active
/// one has its pin (filled while it is always in context) and ⋯; one learned today has Undo first, which forgets it.
fn fact_actions(
    view: &WeakEntity<MemoryScreen>,
    store: &Entity<Store>,
    m: &Memory,
    now: f64,
    p: &Palette,
    cx: &mut App,
) -> AnyElement {
    // A change to the fact, made by the screen: `receipt` says what leaving the list reads, with the change that puts it back.
    let change = |body: Value, receipt: Option<(String, Value)>| {
        let (view, m) = (view.clone(), m.clone());
        move |_: &ClickEvent, _: &mut Window, cx: &mut App| {
            let _ = view.update(cx, |this, cx| this.patch(&m, body.clone(), receipt.clone(), cx));
        }
    };
    let row = div().flex().flex_none().items_center().gap(px(space::X0_5));
    if matches!(m.state, MemoryState::Forgotten) {
        let delete = {
            let (store, id) = (store.clone(), m.id.clone());
            move |_: &ClickEvent, window: &mut Window, cx: &mut App| delete_for_good(&store, id.clone(), window, cx)
        };
        // Restore is a real control (icon and wash); Delete for good a quiet trash icon, named by its tooltip, that
        // asks first.
        let restore = change(
            json!({ "state": "active" }),
            Some((t!("memory.restored").into_owned(), json!({ "state": "forgotten" }))),
        );
        return row
            .gap(px(space::X1))
            .child(
                Button::new(
                    SharedString::from(format!("fact-restore-{}", m.id)),
                    t!("knowledge.restore").into_owned(),
                )
                .icon(IconName::Undo2)
                .size(Size::Sm)
                .on_click(restore),
            )
            .child(
                Button::icon_only(
                    SharedString::from(format!("fact-delete-{}", m.id)),
                    IconName::Trash,
                    t!("memory.deleteForGood").into_owned(),
                )
                .size(Size::Sm)
                .on_click(delete),
            )
            .into_any_element();
    }
    let forget = || {
        change(
            json!({ "state": "forgotten" }),
            Some((t!("memory.forgot").into_owned(), json!({ "state": "active" }))),
        )
    };
    let pinned = m.essential.unwrap_or(false);
    let pin_id = SharedString::from(format!("fact-pin-{}", m.id));
    let pin = if pinned {
        Button::mark(
            pin_id,
            icon::pin_filled(icon::MD).text_color(p.text_secondary),
            t!("memory.unpin").into_owned(),
        )
    } else {
        Button::icon_only(pin_id, IconName::Pin, t!("knowledge.essential").into_owned())
    };
    let undo = just_learned(m, now).then(|| {
        Button::new(
            SharedString::from(format!("fact-undo-{}", m.id)),
            t!("memory.undo").into_owned(),
        )
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(forget())
    });
    // Forget lives in the ⋯ menu; a fact learned today also has Undo (the prototype shows only that).
    row.children(undo)
        .child(
            pin.size(Size::Sm)
                .on_click(change(json!({ "essential": !pinned }), None)),
        )
        .child(more_menu(view, store, m, cx))
        .into_any_element()
}

/// The ⋯ menu of a fact: Edit, Move to each place it can go, Forget.
fn more_menu(view: &WeakEntity<MemoryScreen>, store: &Entity<Store>, m: &Memory, cx: &mut App) -> AnyElement {
    menu::dropdown(
        SharedString::from(format!("fact-more-{}", m.id)),
        Button::icon_only(
            SharedString::from(format!("fact-more-btn-{}", m.id)),
            IconName::Ellipsis,
            t!("common.more").into_owned(),
        )
        .size(Size::Sm),
        move_items(view, store, m, cx),
    )
    .into_any_element()
}

/// The ⋯ menu's items: Edit, Move to each place the fact can go, and Forget (in the danger tone, after a line).
fn move_items(view: &WeakEntity<MemoryScreen>, store: &Entity<Store>, m: &Memory, cx: &mut App) -> menu::Items {
    let (view, m) = (view.clone(), m.clone());
    let places: Vec<(String, String)> = {
        let store = store.read(cx);
        destinations(&m, store)
            .into_iter()
            .map(|d| (owner_name(&d, store), d))
            .collect()
    };
    Rc::new(move || {
        let (edit_view, edit_m) = (view.clone(), m.clone());
        let mut menu = Menu::default().act("common.edit", move |window, cx| {
            let _ = edit_view.update(cx, |this, cx| this.start_edit(&edit_m, window, cx));
        });
        for (name, scope) in places.clone() {
            let (view, m) = (view.clone(), m.clone());
            let label = format!("{} {name}", t!("memory.moveTo"));
            menu = menu
                .item(label, move |_, cx| {
                    let undo = json!({ "scope": m.scope });
                    let receipt = (format!("{} {name}", t!("memory.movedTo")), undo);
                    let _ = view.update(cx, |this, cx| {
                        this.patch(&m, json!({ "scope": scope }), Some(receipt), cx)
                    });
                })
                .icon(IconName::CornerDownRight);
        }
        let (view, m) = (view.clone(), m.clone());
        menu = menu.separator().act_danger("knowledge.forget", move |_, cx| {
            let undo = json!({ "state": "active" });
            let receipt = (t!("memory.forgot").into_owned(), undo);
            let _ = view.update(cx, |this, cx| {
                this.patch(&m, json!({ "state": "forgotten" }), Some(receipt), cx)
            });
        });
        menu.build()
    })
}

/// The owners other than you that hold facts not forgotten: the projects, then the agents' notes, each sorted.
fn owners_of<'a>(facts: impl Iterator<Item = &'a Memory>) -> Vec<String> {
    let mut owners: Vec<String> = facts
        .filter(|m| !matches!(m.state, MemoryState::Forgotten) && m.scope != "user")
        .map(|m| m.scope.clone())
        .collect();
    owners.sort_by_key(|s| (s.starts_with("agent:"), s.clone()));
    owners.dedup();
    owners
}

/// The map's owner tabs: All, About you and each owner that holds facts (the map has no Forgotten; the Facts view has
/// its own tabs and an owner filter).
pub(super) fn map_owner_tabs(screen: &MemoryScreen, cx: &mut Context<MemoryScreen>) -> Segmented {
    let store = screen.store.read(cx);
    let facts: Vec<&Memory> = store.memories.iter().filter(|m| is_fact(m)).collect();
    let kept = |scope: &str| {
        facts
            .iter()
            .filter(|m| (scope == "all" || m.scope == scope) && matches!(m.state, MemoryState::Active))
            .count()
    };
    let keys: Vec<String> = ["all".to_string(), "user".to_string()]
        .into_iter()
        .chain(owners_of(facts.iter().copied()))
        .collect();
    let labels: Vec<SharedString> = keys
        .iter()
        .map(|k| match k.as_str() {
            "all" => t!("memory.all").into_owned(),
            s => owner_name(s, store),
        })
        .map(Into::into)
        .collect();
    let counts: Vec<SharedString> = keys.iter().map(|k| kept(k).to_string().into()).collect();
    let selected = keys.iter().position(|k| *k == screen.tab).unwrap_or(0);
    let view = cx.entity().downgrade();
    Segmented::new(
        "memory-owners-map",
        t!("memory.title").into_owned(),
        labels,
        selected,
        Rc::new(move |ix, _, cx| {
            let key = keys[ix].clone();
            let _ = view.update(cx, |this, cx| this.open_tab(key, cx));
        }),
    )
    .quiet()
    .counts(counts)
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
