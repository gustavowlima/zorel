// Memory (apps/web/src/features/memory.tsx): what the agents know about you and your work, three ways — its facts as
// a list, the same facts as a map, and its pages — switched in the window strip. The facts by owner (about you, each
// project, each agent's notes, forgotten), a strip when something waits for you (Review: the new ones, and the ones
// not confirmed in 60 days), a field to teach it something about you, and each fact with where it came from and
// what can be done with it. What leaves the list (forgotten, discarded, moved) leaves a receipt with Undo.
use std::rc::Rc;

use gpui_kit::{
    base::input::TextareaState,
    component::input::{InputEvent, InputState},
    *,
};
use rust_i18n::t;
use serde_json::{Value, json};

use crate::{
    net::types::{Memory, MemoryKind, MemoryState},
    route::Route,
    state::{
        prefs::Prefs,
        store::{Method, Store},
    },
    ui::segmented::{self, Segmented},
};

pub(crate) mod facts;
mod map;
mod pages;

pub enum MemoryEvent {
    Navigate(Route),
}

impl EventEmitter<MemoryEvent> for MemoryScreen {}

const STALE_DAYS: f64 = 60.;
const DAY_MS: f64 = 86_400_000.;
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
    /// "all", "user", a project's or an agent's scope, or "forgotten".
    pub(super) tab: String,
    pub(super) review: bool,
    pub(super) query: Entity<InputState>,
    pub(super) teach: Entity<InputState>,
    /// The fact being edited, and its text.
    pub(super) editing: Option<(String, Entity<TextareaState>)>,
    pub(super) receipt: Option<Receipt>,
    receipts: u64,
    /// Why the last change didn't go through, on its fact.
    pub(super) failed: Option<(String, String)>,
    pub(super) pages: pages::Pages,
    pub(super) map: map::MapState,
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
        let teach = cx.new(|cx| InputState::new(window, cx).placeholder(t!("memory.teach").into_owned()));
        cx.subscribe_in(&teach, window, |this, input, e: &InputEvent, window, cx| {
            if let InputEvent::PressEnter { .. } = e {
                let text = input.read(cx).value().trim().to_string();
                if !text.is_empty() {
                    input.update(cx, |i, cx| i.set_value("", window, cx));
                    this.write(
                        Method::Post,
                        "/api/memories".into(),
                        json!({ "scope": "user", "kind": "fact", "title": "", "text": text }),
                        cx,
                    )
                    .detach();
                }
            }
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
            query,
            teach,
            editing: None,
            receipt: None,
            receipts: 0,
            failed: None,
            pages,
            map: map::MapState::default(),
        };
        this.reload(cx);
        this
    }

    /// Read again on every visit: the map and the pages (the facts come with the store).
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
        let sent = self.write(Method::Patch, format!("/api/memories/{}", m.id), body, cx);
        let (id, text) = (m.id.clone(), m.text.clone());
        cx.spawn(async move |this, cx| {
            let ok = sent.await.is_some();
            let _ = this.update(cx, |this, cx| {
                if !ok {
                    this.failed = Some((id, t!("knowledge.saveFailed").into_owned()));
                } else if let Some((label, undo)) = receipt {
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
