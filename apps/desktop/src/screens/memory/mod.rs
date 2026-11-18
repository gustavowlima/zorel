// Memory (the web app's src/features/memory.tsx): what the agents know about you and your work, three ways — its facts as
// a list, the same facts as a map, and its pages — switched in the window strip. Facts (facts.rs, the owner-approved
// prototype of 2026-11-17): tabs All / About you / Forgotten with an owner filter on All, a strip when some facts are not
// confirmed in 60 days (Review: one at a time, Still true / Edit / Forget), a field to teach the owner in view, and each
// fact with where it came from and what can be done with it. The agents keep what they learn at once, so a fact learned
// today has Undo. What leaves the list (forgotten, restored, moved) leaves a receipt with Undo.
use std::rc::Rc;

use gpui_kit::{
    base::input::TextareaState,
    component::input::{InputEvent, InputState},
    *,
};
use rust_i18n::t;
use serde_json::Value;

use crate::{
    net::types::{Memory, MemoryKind, MemoryState},
    route::Route,
    state::{
        prefs::Prefs,
        store::{Method, Store},
    },
    ui::{
        long_list::LongList,
        segmented::{self, Segmented},
    },
};

pub(crate) mod facts;
mod map;
mod pages;
#[cfg(test)]
mod tests;

pub enum MemoryEvent {
    Navigate(Route),
}

impl EventEmitter<MemoryEvent> for MemoryScreen {}

pub(super) const STALE_DAYS: f64 = 60.;
pub(super) const DAY_MS: f64 = 86_400_000.;
const RECEIPT_MS: u64 = 8000;

/// The three ways to see what the agents know, in the strip's order.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum View {
    Facts,
    Map,
    Pages,
}

const VIEWS: [View; 3] = [View::Facts, View::Map, View::Pages];

/// What just left the list, and how to put it back.
#[derive(Clone)]
pub(super) struct Receipt {
    id: String,
    label: String,
    text: String,
    undo: Value,
    generation: u64,
}

pub struct MemoryScreen {
    pub(super) store: Entity<Store>,
    view: View,
    /// The tab: "all", "user" or "forgotten"; a project's or an agent's scope is All filtered to that owner (the map
    /// reads the same field as its owner tab).
    pub(super) tab: String,
    pub(super) review: bool,
    /// The facts answered in this review (Still true, Forget): the card moves on to the next one at once.
    pub(super) reviewed: Vec<String>,
    pub(super) query: Entity<InputState>,
    pub(super) teach: Entity<InputState>,
    /// The owner Teach's placeholder names (it adds there).
    pub(super) teach_for: String,
    /// The fact being edited, and its text.
    pub(super) editing: Option<(String, Entity<TextareaState>)>,
    pub(super) receipt: Option<Receipt>,
    receipts: u64,
    /// Why the last change didn't go through, on its fact.
    pub(super) failed: Option<(String, String)>,
    pub(super) pages: pages::Pages,
    pub(super) map: map::MapState,
    /// The facts (the owners' groups, Review's facts), as a long list (ui/long_list): only the rows in view are built.
    facts_rows: LongList,
}

pub(super) fn stale(m: &Memory, now: f64) -> bool {
    matches!(m.state, MemoryState::Active) && now - m.confirmed_at > STALE_DAYS * DAY_MS
}

pub(super) fn is_fact(m: &Memory) -> bool {
    matches!(m.kind, MemoryKind::Fact)
}

impl MemoryScreen {
    pub fn new(store: Entity<Store>, window: &mut Window, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let query = cx.new(|cx| InputState::new(window, cx).placeholder(t!("common.search").into_owned()));
        cx.subscribe(&query, |_, _, _: &InputEvent, cx| cx.notify()).detach();
        let teach = cx.new(|cx| InputState::new(window, cx).placeholder(t!("memory.teachYou").into_owned()));
        // Enter teaches; any change redraws, so Teach's button turns primary with the first word.
        cx.subscribe_in(&teach, window, |this, _, e: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = e {
                this.teach_now(window, cx);
            }
            cx.notify();
        })
        .detach();
        let pages = pages::Pages::new(window, cx);
        let view = if Prefs::get(cx).memory_map {
            View::Map
        } else {
            View::Facts
        };
        let mut this = Self {
            store,
            view,
            tab: "all".into(),
            review: false,
            reviewed: Vec::new(),
            query,
            teach,
            teach_for: "user".into(),
            editing: None,
            receipt: None,
            receipts: 0,
            failed: None,
            pages,
            map: map::MapState::default(),
            facts_rows: LongList::default(),
        };
        this.reload(cx);
        this
    }

    /// A visit: the owner's tab or Pages, when the route names one, then the map and the pages are read again (the facts
    /// come with the store).
    pub fn open(&mut self, owner: Option<String>, pages: bool, cx: &mut Context<Self>) {
        if let Some(owner) = owner {
            self.tab = owner;
            self.view = View::Facts;
            self.review = false;
        }
        if pages {
            self.view = View::Pages;
        }
        self.reload(cx);
    }

    pub fn reload(&mut self, cx: &mut Context<Self>) {
        self.load_map(cx);
        self.load_pages(cx);
    }

    /// The strip's tabs: Facts, Map, Pages.
    pub fn tabs(page: &Entity<Self>, cx: &App) -> Segmented {
        let view = page.downgrade();
        let pick: segmented::OnPick = Rc::new(move |ix, _, cx| {
            let to = VIEWS[ix];
            if to != View::Pages {
                Prefs::update(cx, |p| p.memory_map = to == View::Map);
            }
            let _ = view.update(cx, |this, cx| {
                this.view = to;
                this.review = false;
                // The map draws the owner the tabs pick, so it is read again on every visit.
                if to == View::Map {
                    this.load_map(cx);
                }
                cx.notify();
            });
        });
        Segmented::new(
            "memory-views",
            t!("memory.view").into_owned(),
            vec![
                t!("memory.list").into_owned().into(),
                t!("memory.map").into_owned().into(),
                t!("memory.pages").into_owned().into(),
            ],
            VIEWS.iter().position(|v| *v == page.read(cx).view).unwrap_or(0),
            pick,
        )
        .quiet()
    }

    /// Why a change to a fact was refused, in words: the same text as another memory's says so (the engine's Conflict);
    /// any other failure says it couldn't be saved (parity 8.3, the web's FactRow `patch`).
    pub(super) fn refusal_note(tag: Option<&str>) -> String {
        match tag {
            Some("Conflict") => t!("knowledge.sameText").into_owned(),
            _ => t!("knowledge.saveFailed").into_owned(),
        }
    }

    /// A change sent to the engine (the store reloads after it).
    pub(super) fn write(
        &mut self,
        method: Method,
        path: String,
        body: Value,
        cx: &mut Context<Self>,
    ) -> Task<Option<Value>> {
        self.store.update(cx, |s, cx| s.write(method, path, body, cx))
    }

    /// Changes one fact; `receipt`: what leaving the list says, with the change that puts it back.
    pub(super) fn patch(&mut self, m: &Memory, body: Value, receipt: Option<(String, Value)>, cx: &mut Context<Self>) {
        let sent = self.store.update(cx, |s, cx| {
            s.write_tagged(Method::Patch, format!("/api/memories/{}", m.id), body, cx)
        });
        let (id, text) = (m.id.clone(), m.text.clone());
        cx.spawn(async move |this, cx| {
            let answer = sent.await;
            let _ = this.update(cx, |this, cx| {
                if let Err(tag) = &answer {
                    this.failed = Some((id, Self::refusal_note(tag.as_deref())));
                } else {
                    // A change that went through clears the note an earlier refusal left on this fact.
                    if this.failed.as_ref().is_some_and(|(failed, _)| *failed == id) {
                        this.failed = None;
                    }
                    if let Some((label, undo)) = receipt {
                        this.show_receipt(
                            Receipt {
                                id,
                                label,
                                text,
                                undo,
                                generation: 0,
                            },
                            cx,
                        );
                    }
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn show_receipt(&mut self, mut r: Receipt, cx: &mut Context<Self>) {
        self.receipts += 1;
        r.generation = self.receipts;
        let generation = r.generation;
        self.receipt = Some(r);
        cx.spawn(async move |this, cx| {
            cx.background_executor()
                .timer(std::time::Duration::from_millis(RECEIPT_MS))
                .await;
            let _ = this.update(cx, |this, cx| {
                if this.receipt.as_ref().is_some_and(|r| r.generation == generation) {
                    this.receipt = None;
                    cx.notify();
                }
            });
        })
        .detach();
    }

    pub(super) fn undo(&mut self, cx: &mut Context<Self>) {
        if let Some(r) = self.receipt.take() {
            self.write(Method::Patch, format!("/api/memories/{}", r.id), r.undo, cx)
                .detach();
            cx.notify();
        }
    }

    pub(super) fn open_tab(&mut self, tab: String, cx: &mut Context<Self>) {
        self.tab = tab;
        self.review = false;
        // The map is drawn for the owner the tabs pick: read it again for that scope.
        if self.view == View::Map {
            self.load_map(cx);
        }
        cx.notify();
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        match self.view {
            View::Facts => self.facts_view(window, cx),
            View::Map => self.map_view(window, cx),
            View::Pages => self.pages_view(window, cx),
        }
    }
}

impl Render for MemoryScreen {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}
