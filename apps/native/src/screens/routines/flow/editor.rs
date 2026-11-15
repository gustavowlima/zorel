// A routine's steps (apps/web/src/features/flow-editor.tsx + flow-list.tsx), as one calm vertical path: a card per
// step, joined by a line; a split's yes and no paths step in, each tagged. A card opens in place (one at a time) with
// its fields; + adds a step after it (on a split, on its yes or its no path); arrows move a plain step along its
// path; the bin removes one. The contract's rules run as the person edits, so what the server would refuse shows on
// its step before Save; the server checks again, with the connectors' own tool descriptions.
use std::collections::HashMap;

use gpui_kit::{
    assets::IconName,
    base::input::TextareaState,
    component::input::{InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde::Deserialize;
use serde_json::{Value, json};

use super::{
    kinds,
    model::{Branch, Graph, Item, Kind, Problem},
};
use crate::ui::type_scale::{Step, TypeStep};
use crate::{
    net::{http::HttpError, types::McpServer},
    route::Route,
    runtime,
    state::{remote::Remote, store::Store},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        menu::{self, Menu},
        motion, space,
    },
};

/// How far a split's path steps in, and where the joining line comes down (the card's padding + half its tile).
const INDENT: f32 = 28.;
const LINE_X: f32 = 14. + 18.;

pub enum FlowEvent {
    Navigate(Route),
}

impl EventEmitter<FlowEvent> for FlowEditor {}

/// A connector's tool, as the step picker reads it (with whether this routine's agent can use it now).
#[derive(Clone, Debug, Deserialize)]
pub struct CatalogTool {
    pub name: String,
    #[serde(default)]
    pub description: String,
    pub cls: String,
    #[serde(rename = "inputSchema", default)]
    pub input_schema: Value,
    pub state: String,
}

#[derive(Clone, Debug, Deserialize)]
pub struct Catalog {
    pub tools: Vec<CatalogTool>,
    pub error: Option<String>,
}

/// What a Test now said, under its step.
#[derive(Clone, Debug)]
pub enum Tested {
    Running,
    Failed,
    Step {
        output: String,
        dry: bool,
        error: Option<String>,
    },
    Trigger(Value),
}

#[derive(Deserialize)]
struct Loaded {
    version: Option<f64>,
    graph: Graph,
}

pub struct FlowEditor {
    pub(super) store: Entity<Store>,
    pub(super) id: String,
    pub(super) graph: Remote<Graph>,
    saved: Option<Graph>,
    version: Option<f64>,
    /// The step open in place.
    pub(super) open: Option<String>,
    saving: bool,
    /// What the server refused on the last Save (and on which step), or a newer version saved elsewhere.
    failure: Option<(String, Option<String>, bool)>,
    pub(super) inputs: HashMap<String, Entity<InputState>>,
    pub(super) areas: HashMap<String, Entity<TextareaState>>,
    pub(super) servers: Vec<McpServer>,
    pub(super) catalogs: HashMap<String, Remote<Catalog>>,
    pub(super) tests: HashMap<String, Tested>,
    /// Where the result goes (the routine's own settings), as edited and as saved.
    pub(super) delivery: Option<super::delivery::Delivery>,
    delivery_saved: Option<super::delivery::Delivery>,
    /// The connector destination being added, edited like a step.
    pub(super) adding: Option<super::model::Node>,
    pub(super) pages: Vec<super::delivery::PageRef>,
    /// Schedules shown as their cron (asked for, or one the days and a time can't say).
    pub(super) raw_cron: std::collections::HashSet<String>,
}

impl FlowEditor {
    pub fn new(store: Entity<Store>, id: String, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let mut this = Self {
            store,
            id,
            graph: Remote::Loading,
            saved: None,
            version: None,
            open: None,
            saving: false,
            failure: None,
            inputs: HashMap::new(),
            areas: HashMap::new(),
            servers: Vec::new(),
            catalogs: HashMap::new(),
            tests: HashMap::new(),
            delivery: None,
            delivery_saved: None,
            adding: None,
            pages: Vec::new(),
            raw_cron: Default::default(),
        };
        this.load(cx);
        this
    }

    /// Opens another routine's steps (or the same one again, read afresh).
    pub fn open_routine(&mut self, id: String, cx: &mut Context<Self>) {
        self.id = id;
        (self.graph, self.saved, self.open, self.failure) = (Remote::Loading, None, None, None);
        self.inputs.clear();
        self.areas.clear();
        self.tests.clear();
        (self.delivery, self.delivery_saved, self.adding) = (None, None, None);
        self.load(cx);
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        self.load_pages(cx);
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/routines/{}/flow", self.id);
        cx.spawn(async move |this, cx| {
            let h2 = http.clone();
            let (flow, servers) =
                runtime::spawn(
                    async move { tokio::join!(http.get::<Loaded>(&path), h2.get::<Vec<McpServer>>("/api/mcp")) },
                )
                .await
                .unwrap_or_else(|_| {
                    (
                        Err(HttpError::Status(reqwest::StatusCode::BAD_GATEWAY, String::new())),
                        Ok(Vec::new()),
                    )
                });
            let _ = this.update(cx, |this, cx| {
                this.servers = servers.unwrap_or_default();
                let routine = this.store.read(cx).routines.iter().find(|r| r.id == this.id).cloned();
                this.delivery = routine.as_ref().map(super::delivery::Delivery::of);
                this.delivery_saved = this.delivery.clone();
                match flow {
                    Ok(l) => {
                        this.saved = Some(l.graph.clone());
                        this.version = l.version;
                        this.graph = Remote::Ready(l.graph);
                        let picked: Vec<String> = this.tool_servers();
                        for server in picked {
                            this.load_catalog(&server, cx);
                        }
                    }
                    Err(_) => this.graph = Remote::Failed,
                }
                cx.notify();
            });
        })
        .detach();
    }

    /// The connectors the steps already use (their tools are read as the editor opens).
    fn tool_servers(&self) -> Vec<String> {
        let Remote::Ready(g) = &self.graph else {
            return Vec::new();
        };
        let mut ids: Vec<String> = g
            .nodes
            .iter()
            .map(|n| n.text("serverId").to_string())
            .filter(|s| !s.is_empty())
            .collect();
        ids.dedup();
        ids
    }

    /// The routine's agent (whose view of the connectors the pickers show).
    pub(super) fn agent(&self, cx: &App) -> Option<crate::net::types::Agent> {
        let s = self.store.read(cx);
        let r = s.routines.iter().find(|r| r.id == self.id)?;
        s.agents.iter().find(|a| a.id == r.agent_id).cloned()
    }

    pub(super) fn load_catalog(&mut self, server: &str, cx: &mut Context<Self>) {
        let Some(agent) = self.agent(cx) else { return };
        if matches!(self.catalogs.get(server), Some(Remote::Ready(_) | Remote::Loading)) {
            return;
        }
        self.catalogs.insert(server.to_string(), Remote::Loading);
        let http = self.store.read(cx).http.clone();
        let (server, path) = (
            server.to_string(),
            format!("/api/mcp/{server}/catalog?agentId={}", agent.id),
        );
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move { http.get::<Catalog>(&path).await }).await;
            let _ = this.update(cx, |this, cx| {
                let catalog = match got {
                    Ok(Ok(c)) => Remote::Ready(c),
                    _ => Remote::Failed,
                };
                this.catalogs.insert(server, catalog);
                this.pick_likely_tools(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// Changes the graph (a step's settings, a step added, moved or removed): the last refusal no longer stands.
    pub(super) fn edit(&mut self, change: impl FnOnce(&Graph) -> Graph, cx: &mut Context<Self>) {
        if let Remote::Ready(g) = &self.graph {
            self.graph = Remote::Ready(change(g));
            self.failure = None;
            cx.notify();
        }
    }

    fn steps_dirty(&self) -> bool {
        match (&self.graph, &self.saved) {
            (Remote::Ready(g), Some(s)) => g != s,
            _ => false,
        }
    }

    fn dirty(&self) -> bool {
        self.steps_dirty() || self.delivery != self.delivery_saved
    }

    /// Saves what changed: the steps as a new version, then where the result goes.
    fn save(&mut self, cx: &mut Context<Self>) {
        let Remote::Ready(graph) = &self.graph else { return };
        self.saving = true;
        let http = self.store.read(cx).http.clone();
        let steps = self.steps_dirty().then(|| {
            (
                format!("/api/routines/{}/flow", self.id),
                json!({ "graph": graph, "baseVersion": self.version }),
            )
        });
        let outside = graph
            .trigger()
            .is_some_and(|t| matches!(t.text("on"), "watch" | "message" | "webhook"));
        let settings = (self.delivery != self.delivery_saved)
            .then(|| {
                self.delivery
                    .as_ref()
                    .map(|d| (format!("/api/routines/{}", self.id), d.patch(outside)))
            })
            .flatten();
        let (sent, sent_delivery) = (graph.clone(), self.delivery.clone());
        cx.spawn(async move |this, cx| {
            let got = runtime::spawn(async move {
                let steps = match steps {
                    Some((path, body)) => Some(http.put::<Value, Value>(&path, &body).await),
                    None => None,
                };
                let failed = matches!(steps, Some(Err(_)));
                let settings = match (settings, failed) {
                    (Some((path, body)), false) => Some(http.patch::<Value, Value>(&path, &body).await),
                    _ => None,
                };
                (steps, settings)
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                this.saving = false;
                let Ok((steps, settings)) = got else {
                    this.failure = Some((t!("flows.saveFailed").into_owned(), None, false));
                    cx.notify();
                    return;
                };
                match steps {
                    Some(Ok(v)) => {
                        this.version = v.get("version").and_then(Value::as_f64);
                        this.saved = Some(sent);
                    }
                    Some(Err(err @ HttpError::Status(..))) => {
                        let e = err.body_json().unwrap_or_default();
                        let tag = e.get("_tag").and_then(Value::as_str).unwrap_or("");
                        let node = e.get("nodeId").and_then(Value::as_str).map(str::to_string);
                        let message = match tag {
                            "FlowConflict" => t!("flows.conflict").into_owned(),
                            "FlowInvalid" => e
                                .get("message")
                                .and_then(Value::as_str)
                                .map_or_else(|| t!("flows.saveFailed").into_owned(), str::to_string),
                            _ => t!("flows.saveFailed").into_owned(),
                        };
                        if node.is_some() {
                            this.open = node.clone();
                        }
                        this.failure = Some((message, node, tag == "FlowConflict"));
                    }
                    Some(Err(_)) => this.failure = Some((t!("flows.saveFailed").into_owned(), None, false)),
                    None => {}
                }
                match settings {
                    Some(Ok(_)) => this.delivery_saved = sent_delivery,
                    Some(Err(_)) => this.failure = Some((t!("routines.saveFailed").into_owned(), None, false)),
                    None => {}
                }
                this.store.update(cx, |s, cx| s.load(cx));
                cx.notify();
            });
        })
        .detach();
    }

    fn discard(&mut self, cx: &mut Context<Self>) {
        if let Some(s) = self.saved.clone() {
            self.graph = Remote::Ready(s);
            (self.delivery, self.adding) = (self.delivery_saved.clone(), None);
            self.inputs.clear();
            self.areas.clear();
            self.failure = None;
            cx.notify();
        }
    }

    /// The strip's right side: where the steps stand, Discard and Save.
    pub fn actions(page: &Entity<Self>, cx: &App) -> AnyElement {
        let this = page.read(cx);
        let p = theme::tokens::DARK;
        let dirty = this.dirty();
        let problem = match &this.graph {
            Remote::Ready(g) => g.validate().err(),
            _ => None,
        };
        let status = if dirty {
            t!("flows.unsaved").into_owned()
        } else {
            match this.version {
                Some(n) => t!("flows.savedVersion", n = n as i64).into_owned(),
                None => t!("flows.notSaved").into_owned(),
            }
        };
        let (save, discard) = (page.downgrade(), page.downgrade());
        div()
            .flex()
            .items_center()
            .gap(px(space::X2))
            .child(div().type_size(Step::Body).text_color(p.text_muted).child(status))
            .when(dirty, |d| {
                d.child(
                    Button::new("flow-discard", t!("flows.discard").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| {
                            let _ = discard.update(cx, |this, cx| this.discard(cx));
                        }),
                )
            })
            .child(
                Button::new("flow-save", t!("common.save").into_owned())
                    .variant(Variant::Primary)
                    .size(Size::Sm)
                    .disabled(
                        !dirty
                            || problem.is_some()
                            || this.saving
                            || this.delivery.as_ref().is_some_and(|d| d.needs_page()),
                    )
                    .on_click(move |_, _, cx| {
                        let _ = save.update(cx, |this, cx| this.save(cx));
                    }),
            )
            .into_any_element()
    }

    /// The one step with something to fix (what the server refused, else what the steps still miss).
    fn issue(&self, g: &Graph) -> Option<(String, String)> {
        if let Some((m, Some(node), _)) = &self.failure {
            return Some((node.clone(), m.clone()));
        }
        let Problem { node, field, message } = g.validate().err()?;
        let message = field.as_deref().and_then(kinds::missing).unwrap_or(message);
        Some((node?, message))
    }

    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let p = theme::palette(window);
        let column = div()
            .flex()
            .flex_col()
            .w_full()
            .max_w(px(crate::ui::layout::PAGE_W))
            .mx_auto()
            .px(px(space::X6))
            .py(px(space::X6));
        let g = match &self.graph {
            Remote::Ready(g) => g.clone(),
            Remote::Loading => {
                return div()
                    .size_full()
                    .child(column.child(crate::ui::skeleton::rows("flow-sk", 4, window, cx)))
                    .into_any_element();
            }
            Remote::Failed => {
                return div()
                    .size_full()
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(crate::ui::scene::empty(
                        "flow-lost",
                        crate::ui::scene::Moment::Lost,
                        t!("notFound.title").into_owned(),
                        None,
                        window,
                        cx,
                    ))
                    .into_any_element();
            }
        };
        let issue = self.issue(&g);
        // What belongs to no step (a newer version saved elsewhere, a refusal without a step) shows on top.
        let notice = self.failure.clone().filter(|(_, node, _)| node.is_none());
        let items = g.order();
        let cards: Vec<AnyElement> = items
            .iter()
            .map(|item| self.card(&g, item, issue.as_ref(), window, cx))
            .collect();
        let column = column
            .when_some(notice, |c, (message, _, conflict)| {
                c.child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .mb(px(space::X4))
                        .px(px(space::X4))
                        .py(px(space::X3))
                        .rounded(px(theme::tokens::RADIUS_CARD))
                        .bg(p.wait_soft)
                        .text_color(p.warning)
                        .child(crate::ui::icon::icon(IconName::CircleAlert, 16.))
                        .child(div().flex_1().type_size(Step::Body).child(message))
                        .when(conflict, |d| {
                            d.child(
                                Button::new("flow-reload", t!("flows.reload").into_owned())
                                    .variant(Variant::Secondary)
                                    .size(Size::Sm)
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        let id = this.id.clone();
                                        this.open_routine(id, cx);
                                    })),
                            )
                        }),
                )
            })
            .children(cards)
            .children(self.delivery_card(&g, window, cx));
        div()
            .id("flow")
            .size_full()
            .overflow_y_scroll()
            .child(column)
            .into_any_element()
    }

    /// One step: the line from the step above, then its card (open: its fields under its head).
    fn card(
        &mut self,
        g: &Graph,
        item: &Item,
        issue: Option<&(String, String)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        let n = &item.node;
        let id = n.id.clone();
        let open = self.open.as_deref() == Some(id.as_str());
        let flagged = issue.filter(|(node, _)| *node == id).map(|(_, m)| m.clone());
        let line_depth = if item.branch.is_some() {
            item.depth.saturating_sub(1)
        } else {
            item.depth
        };
        let border = match (&flagged, open) {
            (Some(_), _) => p.warning,
            (None, true) => p.accent_line,
            _ => p.border,
        };
        let head = div()
            .id(SharedString::from(format!("step-{id}")))
            .role(Role::Button)
            .aria_label(format!("{}: {}", kinds::title(n), kinds::detail(n, &self.servers)))
            .flex()
            .items_center()
            .gap(px(space::X3))
            .cursor_pointer()
            .child(kinds::tile(n.kind, 36., p))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .min_w_0()
                    .gap(px(space::X0_5))
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap(px(space::X2))
                            .when_some(item.branch, |d, b| d.child(branch_tag(b, p)))
                            .child(div().truncate().font_weight(FontWeight::MEDIUM).child(kinds::title(n))),
                    )
                    .child(match &flagged {
                        Some(m) => div()
                            .flex()
                            .items_center()
                            .gap(px(space::X1_5))
                            .type_size(Step::Body)
                            .text_color(p.warning)
                            .child(crate::ui::icon::icon(IconName::CircleAlert, 13.))
                            .child(div().truncate().child(m.clone())),
                        None => div()
                            .truncate()
                            .type_size(Step::Body)
                            .text_color(p.text_muted)
                            .child(kinds::detail(n, &self.servers)),
                    }),
            )
            .child(self.step_actions(g, item, cx))
            .on_click(cx.listener(move |this, _, _, cx| {
                this.open = if this.open.as_deref() == Some(id.as_str()) {
                    None
                } else {
                    Some(id.clone())
                };
                cx.notify();
            }));
        let body = open.then(|| {
            motion::enter(
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X4))
                    .pt(px(space::X4))
                    .mt(px(space::X3))
                    .border_t_1()
                    .border_color(crate::screens::settings::divider(p))
                    .child(self.fields(g, n, window, cx)),
                SharedString::from(format!("step-open-{}", n.id)),
                motion::ENTER_MS,
                4.,
            )
        });
        let card = div()
            .ml(px(item.depth as f32 * INDENT))
            .px(px(space::X4))
            .py(px(space::X3))
            .rounded(px(crate::theme::tokens::RADIUS_CARD))
            .border_1()
            .border_color(border)
            .bg(p.bg_surface) // open or not, one tone: the accent border alone marks the open card
            .hover(|d| d.border_color(if open { border } else { p.border_strong }))
            .child(head)
            .children(body);
        div()
            .flex()
            .flex_col()
            .when(n.kind != Kind::Trigger, |d| {
                d.child(
                    div()
                        .ml(px(line_depth as f32 * INDENT + LINE_X))
                        .w(px(2.))
                        .h(px(18.))
                        .rounded_full()
                        .bg(p.border_strong),
                )
            })
            .child(motion::enter(
                card,
                SharedString::from(format!("step-in-{}", n.id)),
                motion::ENTER_MS,
                6.,
            ))
            .into_any_element()
    }

    /// A card's own buttons: move along its path, add a step after it, remove it.
    fn step_actions(&self, g: &Graph, item: &Item, cx: &mut Context<Self>) -> AnyElement {
        let n = &item.node;
        let id = n.id.clone();
        let paths: Vec<Option<Branch>> = match n.kind {
            Kind::End => Vec::new(),
            k if k.splits() => vec![Some(Branch::Yes), Some(Branch::No)],
            _ => vec![None],
        };
        let view = cx.entity().downgrade();
        let add: menu::Items = {
            let (view, id) = (view.clone(), id.clone());
            std::rc::Rc::new(move || {
                let mut m = Menu::default();
                for (i, path) in paths.iter().enumerate() {
                    if i > 0 {
                        m = m.separator();
                    }
                    for kind in Kind::ADDABLE {
                        let (view, id, path) = (view.clone(), id.clone(), *path);
                        let label = match path {
                            Some(b) => t!(
                                "flows.list.addOn",
                                kind = t!(format!("flows.kind.{}", kind.key())),
                                path = t!(format!("flows.branch.{}", b.key()))
                            )
                            .into_owned(),
                            None => t!(format!("flows.kind.{}", kind.key())).into_owned(),
                        };
                        m = m
                            .item(label, move |_, cx| {
                                let _ = view.update(cx, |this, cx| {
                                    let Remote::Ready(g) = &this.graph else { return };
                                    let (next, new) = g.insert_after(&id, kind, path);
                                    this.graph = Remote::Ready(next);
                                    this.open = Some(new);
                                    this.failure = None;
                                    cx.notify();
                                });
                            })
                            .icon(kinds::glyph(kind));
                    }
                }
                m.build()
            })
        };
        let movable = |down| g.can_move(&id, down);
        let arrow = |down: bool| {
            let (view, id) = (view.clone(), id.clone());
            Button::icon_only(
                SharedString::from(format!("step-{}-{}", if down { "down" } else { "up" }, n.id)),
                if down {
                    IconName::ChevronDown
                } else {
                    IconName::ChevronUp
                },
                if down {
                    t!("flows.list.down", step = kinds::title(n))
                } else {
                    t!("flows.list.up", step = kinds::title(n))
                }
                .into_owned(),
            )
            .size(Size::Sm)
            .on_click(move |_, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    let id = id.clone();
                    this.edit(move |g| g.moved(&id, down), cx);
                });
            })
        };
        let remove = (n.kind != Kind::Trigger).then(|| {
            let (view, id) = (view.clone(), id.clone());
            Button::icon_only(
                SharedString::from(format!("step-remove-{}", n.id)),
                IconName::Trash,
                t!("flows.list.remove", step = kinds::title(n)).into_owned(),
            )
            .size(Size::Sm)
            .on_click(move |_, _, cx| {
                let _ = view.update(cx, |this, cx| {
                    let id = id.clone();
                    if this.open.as_deref() == Some(id.as_str()) {
                        this.open = None;
                    }
                    this.edit(move |g| g.remove(&id), cx);
                });
            })
        });
        div()
            .flex()
            .flex_none()
            .items_center()
            // The buttons act; they don't open the card under them.
            .on_mouse_down(MouseButton::Left, |_, _, cx| cx.stop_propagation())
            .when(movable(false), |d| d.child(arrow(false)))
            .when(movable(true), |d| d.child(arrow(true)))
            .when(n.kind != Kind::End, |d| {
                d.child(menu::dropdown(
                    SharedString::from(format!("step-add-{}", n.id)),
                    Button::icon_only(
                        SharedString::from(format!("step-add-btn-{}", n.id)),
                        IconName::Plus,
                        t!("flows.list.add").into_owned(),
                    )
                    .size(Size::Sm),
                    add,
                ))
            })
            .children(remove)
            .into_any_element()
    }

    /// A text field of a step, kept across renders (its value written to the step as it's typed). `keep`: an empty
    /// text stays "" (a required text); otherwise the setting goes when emptied.
    #[allow(clippy::too_many_arguments)]
    pub(super) fn text(
        &mut self,
        node: &str,
        field: &str,
        current: &str,
        placeholder: &str,
        keep: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<InputState> {
        let key = format!("{node}:{field}");
        if let Some(i) = self.inputs.get(&key) {
            return i.clone();
        }
        let placeholder = placeholder.to_string();
        let input = cx.new(|cx| {
            let mut s = InputState::new(window, cx).placeholder(placeholder);
            s.set_value(current.to_string(), window, cx);
            s
        });
        let (node, field) = (node.to_string(), field.to_string());
        cx.subscribe(&input, move |this, input, e: &InputEvent, cx| {
            if matches!(e, InputEvent::Change) {
                let value = input.read(cx).value().to_string();
                this.set_text(&node, &field, value, keep, cx);
            }
        })
        .detach();
        self.inputs.insert(key, input.clone());
        input
    }

    /// A longer text of a step (a prompt, a question), kept like `text`.
    pub(super) fn area(
        &mut self,
        node: &str,
        field: &str,
        current: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Entity<TextareaState> {
        let key = format!("{node}:{field}");
        if let Some(a) = self.areas.get(&key) {
            return a.clone();
        }
        let area = cx.new(|cx| {
            let mut s = TextareaState::new(window, cx);
            s.set_auto_grow(3, 12, cx);
            s.set_value(current.to_string(), window, cx);
            s
        });
        let (node, field) = (node.to_string(), field.to_string());
        cx.observe(&area, move |this, area, cx| {
            let value = area.read(cx).value().to_string();
            let unchanged =
                matches!(&this.graph, Remote::Ready(g) if g.node(&node).is_some_and(|n| n.text(&field) == value));
            if !unchanged {
                this.set_text(&node, &field, value, true, cx);
            }
        })
        .detach();
        self.areas.insert(key, area.clone());
        area
    }

    fn set_text(&mut self, node: &str, field: &str, value: String, keep: bool, cx: &mut Context<Self>) {
        if field == "label" {
            let label = (!value.trim().is_empty()).then(|| value.chars().take(80).collect());
            self.edit(|g| g.with_label(node, label), cx);
            return;
        }
        self.config(
            node,
            |c| {
                if value.is_empty() && !keep {
                    c.remove(field);
                } else {
                    c.insert(field.to_string(), Value::String(value));
                }
            },
            cx,
        );
    }

    /// Changes a step's settings, or the destination being added (its picker and form are a step's).
    pub(super) fn config(
        &mut self,
        node: &str,
        edit: impl FnOnce(&mut serde_json::Map<String, Value>),
        cx: &mut Context<Self>,
    ) {
        if node == super::delivery::DEST {
            if let Some(d) = self.adding.as_mut() {
                edit(d.config.as_object_mut().expect("an object"));
                cx.notify();
            }
            return;
        }
        self.edit(|g| g.with_config(node, edit), cx);
    }

    /// Sets one setting of a step (a choice, a number, a switch).
    pub(super) fn set(&mut self, node: &str, field: &str, value: Option<Value>, cx: &mut Context<Self>) {
        self.config(
            node,
            |c| match value {
                Some(v) => {
                    c.insert(field.to_string(), v);
                }
                None => {
                    c.remove(field);
                }
            },
            cx,
        );
    }
}

/// A path's tag on its first step: Yes or No.
fn branch_tag(b: Branch, p: &Palette) -> Div {
    let color = match b {
        Branch::Yes => p.success,
        Branch::No => p.text_muted,
    };
    div()
        .flex_none()
        .px(px(space::X1_5))
        .rounded(px(crate::theme::tokens::RADIUS_TAG))
        .bg(motion::fade(color, 0.14))
        .type_size(Step::Small)
        .font_weight(FontWeight::MEDIUM)
        .text_color(color)
        .child(t!(format!("flows.branch.{}", b.key())).into_owned())
}

impl Render for FlowEditor {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}
