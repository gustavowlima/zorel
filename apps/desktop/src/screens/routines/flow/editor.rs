// A routine's steps (the web app's src/features/flow-editor.tsx + flow-list.tsx), as one calm vertical path: a card per
// step, joined by a line; a split's yes and no paths step in, each tagged. A card opens in place (one at a time) with
// its fields; + adds a step after it (on a split, on its yes or its no path); arrows move a plain step along its
// path; the bin removes one. The contract's rules run as the person edits, so what the server would refuse shows on
// its step before Save; the server checks again, with the connectors' own tool descriptions.
use std::collections::HashMap;

use gpui_kit::{
    assets::IconName,
    base::input::TextareaState,
    component::input::{Input, InputEvent, InputState},
    prelude::FluentBuilder,
    *,
};
use rust_i18n::t;
use serde::Deserialize;
use serde_json::{Value, json};
use zorel_model::routines::{
    draft::{Checklist, Pick, Todo, first_todo, missing_pick},
    keep::{self, EditDraft, Kept, NewDraft},
    week::once_passed,
};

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
    theme::{self, tokens, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        menu::{self, Menu},
        motion,
        select::{Select, SelectOption},
        space,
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
    /// What it gives back, when it says (its fields are offered to the steps after).
    #[serde(rename = "outputSchema", default)]
    pub output_schema: Value,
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
    /// The canvas's menu while it is open, and how many have been opened (a new one takes focus).
    pub(super) menu: Option<super::canvas::StepMenu>,
    pub(super) menu_seq: u64,
    /// The canvas area's origin in the window, measured every frame: a placed menu is positioned in window coordinates.
    pub(super) area_origin: std::rc::Rc<std::cell::Cell<Point<Pixels>>>,
    saving: bool,
    /// What the server refused on the last Save (and on which step), or a newer version saved elsewhere.
    pub(super) failure: Option<(String, Option<String>, bool)>,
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
    /// Tools' arguments edited as JSON instead of as a form (one choice for every step, as on the web).
    pub(super) args_json: bool,
    /// The JSON argument key the pointer rests on, as (step, key): its card shows the field's hint (parity 5.19).
    pub(super) args_hover: Option<(String, String)>,
    /// A routine not made yet (New routine): its name and agent; `id` stays empty until Create.
    pub(super) draft: Option<Draft>,
    /// Ids picked by name: what the connector's list tool gave for "<node>:<field>" (id, label).
    pub(super) options: HashMap<String, Remote<Vec<(String, String)>>>,
    /// The flow view's canvas, what it last showed, and for which routine (a new one is fitted in view).
    pub(super) canvas: Option<super::canvas::Canvas>,
    pub(super) canvas_shows: Option<(Graph, Option<(String, String)>)>,
    pub(super) canvas_routine: String,
    /// What is kept between visits (a new routine's draft, a saved routine's unsaved edits, the arguments' mode).
    pub(super) kept: Kept,
    /// The steps and delivery shown were restored from what was kept (a notice says so, with what undoes it).
    restored: bool,
}

/// Marks a watch's other channel in a node id: "<trigger id>#more<index>".
pub(super) const MORE: &str = "#more";

/// Applies a form's edit of a stand-in {args} to a watch's other channel `i` (its more[i]); a gone index is ignored.
fn edit_channel(
    c: &mut serde_json::Map<String, Value>,
    i: usize,
    edit: impl FnOnce(&mut serde_json::Map<String, Value>),
) {
    let mut more: Vec<Value> = c.get("more").and_then(Value::as_array).cloned().unwrap_or_default();
    let Some(slot) = more.get_mut(i) else { return };
    let mut stand_in = serde_json::Map::new();
    stand_in.insert("args".into(), slot.clone());
    edit(&mut stand_in);
    *slot = stand_in.remove("args").unwrap_or_else(|| json!({}));
    c.insert("more".into(), Value::Array(more));
}

/// What a new routine needs besides its steps. `tried`: Create was pressed (the checklist shows what is missing);
/// `initial`: the steps a new routine starts with, to know whether anything was typed.
pub struct Draft {
    name: Entity<InputState>,
    agent: String,
    creating: bool,
    tried: bool,
    initial: Graph,
    /// The agent came with the page that started it (an agent's page): the editor shows no Agent field.
    fixed: bool,
}

impl FlowEditor {
    pub fn new(store: Entity<Store>, id: String, cx: &mut Context<Self>) -> Self {
        cx.observe(&store, |_, _, cx| cx.notify()).detach();
        let kept = keep::load();
        let args_json = kept.args_json;
        let mut this = Self {
            store,
            id,
            graph: Remote::Loading,
            saved: None,
            version: None,
            open: None,
            menu: None,
            menu_seq: 0,
            area_origin: Default::default(),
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
            args_json,
            args_hover: None,
            kept,
            restored: false,
            draft: None,
            options: HashMap::new(),
            canvas: None,
            canvas_shows: None,
            canvas_routine: String::new(),
        };
        if !this.id.is_empty() {
            this.load(cx); // an empty id is a new routine: open_new fills it
        }
        this
    }

    /// A new routine, edited like any other until Create: manual, or at the time of the week's slot it came from. An
    /// agent's page starts it with that agent (`fixed`, parity 5.5); otherwise the first teammate, or a kept draft's.
    pub fn open_new(
        &mut self,
        slot: Option<(u32, u32)>,
        fixed: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.id = String::new();
        self.reset();
        let agent = {
            let s = self.store.read(cx);
            s.agents
                .iter()
                .find(|a| a.archived_at.is_none() && a.builtin.is_none())
                .map(|a| a.id.clone())
                .unwrap_or_default()
        };
        let name = cx.new(|cx| InputState::new(window, cx).placeholder(t!("routines.namePlaceholder").into_owned()));
        name.update(cx, |n, cx| n.focus(window, cx));
        // A draft kept from before comes back (not for a week's slot: that one starts afresh), with its agent when
        // that one is still here. From an agent's page only that agent's draft comes back.
        let kept = if slot.is_none() {
            self.kept.new.get("").cloned()
        } else {
            None
        }
        .filter(|k| fixed.as_ref().is_none_or(|id| *id == k.agent_id));
        let fixed_agent = fixed.is_some();
        let agent = match fixed {
            Some(id) => id,
            None => kept
                .as_ref()
                .map(|k| k.agent_id.clone())
                .filter(|id| {
                    self.store
                        .read(cx)
                        .agents
                        .iter()
                        .any(|a| &a.id == id && a.archived_at.is_none())
                })
                .unwrap_or(agent),
        };
        if let Some(k) = &kept {
            name.update(cx, |n, cx| n.set_value(k.name.clone(), window, cx));
        }
        cx.subscribe(&name, |this, _, e: &InputEvent, cx| {
            if matches!(e, InputEvent::Change) {
                this.keep_draft(cx);
            }
            cx.notify();
        })
        .detach();
        let trigger = match slot {
            Some((day, minutes)) => {
                json!({ "on": "schedule", "cron": kinds::weekly_cron(&[day], minutes / 60, minutes % 60) })
            }
            None => json!({ "on": "manual" }),
        };
        let initial = Graph::first(trigger);
        let graph = kept.as_ref().map_or_else(|| initial.clone(), |k| k.steps.clone());
        let delivery = kept
            .as_ref()
            .and_then(|k| serde_json::from_value::<super::delivery::Delivery>(k.delivery.clone()).ok())
            .unwrap_or_else(super::delivery::Delivery::fresh);
        self.restored = kept.is_some();
        self.draft = Some(Draft {
            name,
            agent,
            creating: false,
            tried: false,
            initial,
            fixed: fixed_agent,
        });
        self.graph = Remote::Ready(graph);
        self.open = Some(if slot.is_some() { "agent1" } else { "trigger" }.into());
        self.delivery = Some(delivery);
        self.delivery_saved = Some(super::delivery::Delivery::fresh());
        self.load_pages(cx);
        let http = self.store.read(cx).http.clone();
        cx.spawn(async move |this, cx| {
            let servers = runtime::spawn(async move { http.get::<Vec<McpServer>>("/api/mcp").await }).await;
            let _ = this.update(cx, |this, cx| {
                if let Ok(Ok(servers)) = servers {
                    this.servers = servers;
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    /// Forgets what the last routine left open (steps, inputs, tests, a refusal).
    fn reset(&mut self) {
        (self.graph, self.saved, self.open, self.failure, self.version) = (Remote::Loading, None, None, None, None);
        self.inputs.clear();
        self.areas.clear();
        self.tests.clear();
        self.options.clear();
        (self.delivery, self.delivery_saved, self.adding) = (None, None, None);
    }

    /// Opens another routine's steps (or the same one again, read afresh).
    pub fn open_routine(&mut self, id: String, cx: &mut Context<Self>) {
        self.draft = None;
        self.id = id;
        self.reset();
        self.load(cx);
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        self.load_pages(cx);
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/routines/{}/flow", self.id);
        let asked = self.id.clone();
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
                if this.id != asked {
                    return; // another routine was opened meanwhile: this answer is not its
                }
                this.servers = servers.unwrap_or_default();
                let routine = this.store.read(cx).routines.iter().find(|r| r.id == this.id).cloned();
                this.delivery = routine.as_ref().map(super::delivery::Delivery::of);
                this.delivery_saved = this.delivery.clone();
                match flow {
                    Ok(l) => {
                        this.saved = Some(l.graph.clone());
                        this.version = l.version;
                        this.graph = Remote::Ready(l.graph);
                        // Unsaved edits kept from before come back only on the version they were made on.
                        if let Some(edit) = this.kept.edits.get(&this.id).filter(|e| e.base == l.version).cloned() {
                            this.graph = Remote::Ready(edit.graph);
                            this.delivery = serde_json::from_value(edit.delivery).ok().or(this.delivery.take());
                            this.restored = true;
                        }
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
        let agent = match &self.draft {
            Some(d) => d.agent.clone(),
            None => s.routines.iter().find(|r| r.id == self.id)?.agent_id.clone(),
        };
        s.agents.iter().find(|a| a.id == agent).cloned()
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
            self.keep_draft(cx);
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
        let outside = Self::outside(graph);
        let settings = (self.delivery != self.delivery_saved)
            .then(|| {
                self.delivery
                    .as_ref()
                    .map(|d| (format!("/api/routines/{}", self.id), d.patch(outside)))
            })
            .flatten();
        let (sent, sent_delivery, asked) = (graph.clone(), self.delivery.clone(), self.id.clone());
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
                if this.id != asked {
                    return; // saved, but another routine is open now: its version and saved state stay its own
                }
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
                    Some(Err(err)) => this.refused(&err),
                    None => {}
                }
                match settings {
                    Some(Ok(_)) => this.delivery_saved = sent_delivery,
                    Some(Err(_)) => this.failure = Some((t!("routines.saveFailed").into_owned(), None, false)),
                    None => {}
                }
                this.store.update(cx, |s, cx| s.load(cx));
                if this.failure.is_none() {
                    this.restored = false; // what was saved is no longer a restored copy
                }
                this.keep_draft(cx);
                cx.notify();
            });
        })
        .detach();
    }

    /// What the engine said no to, shown on its step (opened) or on top.
    fn refused(&mut self, err: &HttpError) {
        let e = err.body_json().unwrap_or_default();
        let tag = e.get("_tag").and_then(Value::as_str).unwrap_or("");
        let node = e.get("nodeId").and_then(Value::as_str).map(str::to_string);
        let message = match tag {
            "FlowConflict" => t!("flows.conflict").into_owned(),
            "FlowInvalid" | "RoutineInvalid" => e
                .get("message")
                .and_then(Value::as_str)
                .map_or_else(|| t!("flows.saveFailed").into_owned(), str::to_string),
            _ => t!("flows.saveFailed").into_owned(),
        };
        if node.is_some() {
            self.open = node.clone();
        }
        self.failure = Some((message, node, tag == "FlowConflict"));
    }

    /// New routine › Create: the routine, then its steps as version 1, then where its result goes. Steps refused,
    /// the routine is taken back (nothing half made stays) and the refusal shows where it is.
    fn create(&mut self, cx: &mut Context<Self>) {
        // Pressed before the checklist is done: the foot says what is missing, and nothing is made.
        if let Some(draft) = &mut self.draft {
            draft.tried = true;
        }
        if self.todo(cx).is_some() {
            cx.notify();
            return;
        }
        let (Remote::Ready(graph), Some(draft)) = (&self.graph, &mut self.draft) else {
            return;
        };
        let name = draft.name.read(cx).value().trim().to_string();
        if name.is_empty() || draft.agent.is_empty() || draft.creating {
            return;
        }
        draft.creating = true;
        self.failure = None;
        // The routine's own prompt: its first agent step's (the steps are what run).
        let prompt = graph
            .nodes
            .iter()
            .filter(|n| n.kind == Kind::Agent)
            .map(|n| n.text("prompt").trim().to_string())
            .find(|p| !p.is_empty())
            .unwrap_or_else(|| name.clone());
        let routine = json!({ "agentId": draft.agent, "name": name, "prompt": prompt, "cron": null, "webhook": false });
        let outside = Self::outside(graph);
        let settings = (self.delivery != Some(super::delivery::Delivery::fresh()))
            .then(|| self.delivery.as_ref().map(|d| d.patch(outside)))
            .flatten();
        let (http, sent) = (self.store.read(cx).http.clone(), graph.clone());
        cx.spawn(async move |this, cx| {
            let flow = sent.clone();
            let got = runtime::spawn(async move {
                let made = http.post::<Value, Value>("/api/routines", &routine).await?;
                let id = made["id"].as_str().unwrap_or_default().to_string();
                let path = format!("/api/routines/{id}/flow");
                match http
                    .put::<Value, Value>(&path, &json!({ "graph": flow, "baseVersion": null }))
                    .await
                {
                    Ok(v) => {
                        let settled = match settings {
                            Some(body) => http
                                .patch::<Value, Value>(&format!("/api/routines/{id}"), &body)
                                .await
                                .is_ok(),
                            None => true,
                        };
                        Ok((id, v, settled))
                    }
                    Err(e) => {
                        let _ = http.delete(&format!("/api/routines/{id}")).await;
                        Err(e)
                    }
                }
            })
            .await;
            let _ = this.update(cx, |this, cx| {
                if let Some(d) = &mut this.draft {
                    d.creating = false;
                }
                match got {
                    Ok(Ok((id, _, settled))) => {
                        // Made: the draft it came from is no longer kept.
                        this.kept.new.remove("");
                        this.persist();
                        this.store.update(cx, |s, cx| s.load(cx));
                        if !settled {
                            this.failure = Some((t!("routines.saveFailed").into_owned(), None, false));
                        }
                        // Made: on to it as any routine (after this update: the page reopens this editor).
                        cx.spawn(async move |this, cx| {
                            let _ = this.update(cx, |_, cx| cx.emit(FlowEvent::Navigate(Route::RoutineFlow { id })));
                        })
                        .detach();
                    }
                    Ok(Err(err)) => this.refused(&err),
                    Err(_) => this.failure = Some((t!("routines.createFailed").into_owned(), None, false)),
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    fn discard(&mut self, cx: &mut Context<Self>) {
        if let Some(s) = self.saved.clone() {
            self.graph = Remote::Ready(s);
            (self.delivery, self.adding) = (self.delivery_saved.clone(), None);
            self.inputs.clear();
            self.areas.clear();
            self.failure = None;
            self.restored = false;
            self.keep_draft(cx);
            cx.notify();
        }
    }

    /// The strip's right side: where the steps stand, Discard and Save.
    pub fn actions(page: &Entity<Self>, cx: &App) -> AnyElement {
        let this = page.read(cx);
        // No window here (app.rs builds the strip with `cx`): the same active palette `theme::palette` returns.
        let p = theme::current();
        if let Some(draft) = &this.draft {
            // Enabled once there is a name and an agent, as on the web; Create then says what is still missing.
            let ready = !draft.creating && !draft.agent.is_empty() && !draft.name.read(cx).value().trim().is_empty();
            let (create, cancel) = (page.downgrade(), page.downgrade());
            return div()
                .flex()
                .items_center()
                .gap(px(space::X2))
                .child(settings_button(page))
                .child(
                    Button::new("flow-cancel", t!("common.cancel").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| {
                            let _ = cancel.update(cx, |_, cx| cx.emit(FlowEvent::Navigate(Route::Routines)));
                        }),
                )
                .child(
                    Button::new("flow-create", t!("routines.create").into_owned())
                        .variant(Variant::Primary)
                        .size(Size::Sm)
                        .disabled(!ready)
                        .on_click(move |_, _, cx| {
                            let _ = create.update(cx, |this, cx| this.create(cx));
                        }),
                )
                .into_any_element();
        }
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
            .child(settings_button(page))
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
                            || this.adding.is_some()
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
        // A new routine with no agent to run it: the Routines page's empty state (an agent comes first).
        if self.draft.as_ref().is_some_and(|d| d.agent.is_empty()) {
            return div()
                .id("flow-no-agent")
                .test_support()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(crate::ui::scene::empty(
                    "flow-no-agent-scene",
                    crate::ui::scene::Moment::Clock,
                    t!("routines.noAgents").into_owned(),
                    Some(t!("routines.emptyHint").into_owned().into()),
                    window,
                    cx,
                ))
                .into_any_element();
        }
        let issue = self.issue(&g);
        if crate::state::prefs::Prefs::get(cx).steps_flow {
            let body = self.flow_view(&g, issue.as_ref(), window, cx);
            return self.with_chrome(body, true, window, cx);
        }
        // What belongs to no step (a newer version saved elsewhere, a refusal without a step) shows on top.
        let notice = self.failure.clone().filter(|(_, node, _)| node.is_none());
        let items = g.order();
        let cards: Vec<AnyElement> = items
            .iter()
            .map(|item| self.card(&g, item, issue.as_ref(), window, cx))
            .collect();
        let column = column
            .when_some(notice, |c, (message, _, conflict)| {
                c.child(notice_bar(message, conflict.then(|| self.reload_button(cx)), true, p))
            })
            .children(self.draft_card(window, cx))
            .children(cards)
            .children(self.delivery_card(&g, window, cx));
        let body = div()
            .id("flow")
            .size_full()
            .overflow_y_scroll()
            .child(column)
            .into_any_element();
        self.with_chrome(body, false, window, cx)
    }

    /// Whether anything was typed in the new routine: its name, its steps or its delivery.
    fn typed(&self, cx: &App) -> bool {
        let Some(draft) = &self.draft else {
            return false;
        };
        !draft.name.read(cx).value().is_empty()
            || matches!(&self.graph, Remote::Ready(g) if *g != draft.initial)
            || self.delivery.as_ref() != Some(&super::delivery::Delivery::fresh())
    }

    /// The first thing the new routine still misses (its checklist); None when it can be made.
    pub(super) fn todo(&self, cx: &App) -> Option<Todo> {
        let draft = self.draft.as_ref()?;
        let Remote::Ready(g) = &self.graph else {
            return None;
        };
        let trigger = g.trigger();
        let problem = g.validate().err();
        let pick = self
            .delivery
            .as_ref()
            .and_then(|d| missing_pick(&d.channels, d.page.as_deref(), &d.run_in, d.run_chat.as_deref()));
        let name = draft.name.read(cx).value().to_string();
        first_todo(&Checklist {
            adding: self.adding.is_some(),
            name: &name,
            agent: &draft.agent,
            trigger_on: trigger.map_or("manual", |t| t.text("on")),
            past: trigger.is_some_and(|t| {
                t.text("on") == "once" && once_passed(t.text("date"), t.text("time"), crate::format::now_ms())
            }),
            pick,
            problem: problem.as_ref(),
        })
    }

    /// What a checklist item says, in words (the model says what is missing; the words are the screen's).
    fn todo_text(&self, todo: &Todo) -> String {
        match todo {
            Todo::Destination => t!("newRoutine.todo.destination").into_owned(),
            Todo::Name => t!("newRoutine.todo.name").into_owned(),
            Todo::Agent => t!("newRoutine.todo.agent").into_owned(),
            Todo::Past => t!("newRoutine.past").into_owned(),
            Todo::Pick(Pick::Page) => t!("routines.pagePick").into_owned(),
            Todo::Pick(Pick::Chat) => t!("runIn.pickMissing").into_owned(),
            Todo::PickDay => t!("newRoutine.pickDay").into_owned(),
            Todo::Step { node, field, message } if node == "trigger" => match field.as_deref() {
                Some("serverId") => t!("newRoutine.todo.connector").into_owned(),
                Some("tool") => t!("newRoutine.todo.tool").into_owned(),
                Some(_) => t!("newRoutine.todo.field").into_owned(),
                None => message.clone(),
            },
            Todo::Step { node, field, message } => {
                let title = match &self.graph {
                    Remote::Ready(g) => g.node(node).map(kinds::title).unwrap_or_default(),
                    _ => String::new(),
                };
                let why = field
                    .as_deref()
                    .and_then(kinds::missing)
                    .unwrap_or_else(|| message.clone());
                format!("{title}: {why}")
            }
            Todo::Other(text) => text.clone(),
        }
    }

    /// The new routine's foot: what will happen, or the first thing still missing once Create was pressed (a step's
    /// line opens that step), and the shortcut that creates it from the page once it is ready.
    fn draft_foot(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let touched = self.draft.as_ref().is_some_and(|d| d.tried) || self.typed(cx);
        let todo = self.todo(cx);
        let line: AnyElement = match (&todo, touched) {
            (Some(todo), true) => {
                let text = self.todo_text(todo);
                let open = match todo {
                    Todo::Step { node, .. } => Some(node.clone()),
                    _ => None,
                };
                let line = div()
                    .id("draft-foot-line")
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .min_w_0()
                    .type_size(Step::Body)
                    .text_color(p.warning)
                    .child(crate::ui::icon::icon(IconName::CircleAlert, 14.))
                    .child(div().min_w_0().truncate().child(text));
                match open {
                    Some(node) => line
                        .cursor_pointer()
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.open = Some(node.clone());
                            cx.notify();
                        }))
                        .into_any_element(),
                    None => line.into_any_element(),
                }
            }
            _ => {
                let summary = match &self.graph {
                    Remote::Ready(g) => {
                        let trigger = g.trigger().map(|t| kinds::detail(t, &self.servers)).unwrap_or_default();
                        let tools: Vec<&str> = self
                            .delivery
                            .as_ref()
                            .map(|d| d.connectors.iter().filter_map(|c| c["tool"].as_str()).collect())
                            .unwrap_or_default();
                        let posts = (!tools.is_empty())
                            .then(|| t!("newRoutine.summary.posts", tools = tools.join(", ")).into_owned());
                        [Some(trigger), posts]
                            .into_iter()
                            .flatten()
                            .filter(|s| !s.is_empty())
                            .collect::<Vec<_>>()
                            .join(" ")
                    }
                    _ => String::new(),
                };
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X2))
                    .min_w_0()
                    .type_size(Step::Body)
                    .text_color(p.text_muted)
                    .child(crate::ui::icon::icon(IconName::Clock, 14.))
                    .child(div().min_w_0().truncate().child(summary))
                    .into_any_element()
            }
        };
        let ready = todo.is_none() && self.draft.as_ref().is_some_and(|d| !d.creating);
        div()
            .flex()
            .flex_none()
            .items_center()
            .justify_between()
            .gap(px(space::X3))
            .px(px(space::X4))
            .py(px(space::X3))
            .border_t_1()
            .border_color(p.border)
            .child(line)
            .when(ready, |d| {
                d.child(div().flex_none().type_size(Step::Body).text_color(p.text_dim).child(
                    if cfg!(target_os = "macos") {
                        "⌘↵"
                    } else {
                        "Ctrl ↵"
                    },
                ))
            })
            .into_any_element()
    }

    /// The editor's frame: the notices about the whole routine on top (what was restored; in the flow view, a refusal
    /// that names no step), the body, and a new routine's foot. Cmd or Ctrl+Enter creates a new routine from the page.
    fn with_chrome(&mut self, body: AnyElement, flow: bool, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let mut top: Vec<AnyElement> = Vec::new();
        if self.restored {
            top.push(self.restored_notice(p, cx));
        }
        if flow && let Some((message, _, conflict)) = self.failure.clone().filter(|(_, node, _)| node.is_none()) {
            let reload = conflict.then(|| self.reload_button(cx));
            top.push(notice_bar(message, reload, true, p));
        }
        let foot = self.draft.is_some().then(|| self.draft_foot(window, cx));
        let frame = div()
            .size_full()
            .flex()
            .flex_col()
            .children(top)
            .child(div().flex_1().min_h_0().child(body))
            .children(foot);
        if self.draft.is_some() {
            frame
                .on_key_down(cx.listener(|this, e: &KeyDownEvent, _, cx| {
                    if e.keystroke.key == "enter" && (e.keystroke.modifiers.platform || e.keystroke.modifiers.control) {
                        this.create(cx);
                    }
                }))
                .into_any_element()
        } else {
            frame.into_any_element()
        }
    }

    /// What was restored from the kept copy, with what undoes it: Start over (a new routine), Discard (a saved one).
    fn restored_notice(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        if self.draft.is_some() {
            let start_over = Button::new("draft-start-over", t!("newRoutine.startOver").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, window, cx| this.start_over(window, cx)));
            notice_bar(
                t!("newRoutine.restored").into_owned(),
                Some(start_over.into_any_element()),
                false,
                p,
            )
        } else {
            let discard = Button::new("flow-restored-discard", t!("flows.discard").into_owned())
                .variant(Variant::Secondary)
                .size(Size::Sm)
                .on_click(cx.listener(|this, _, _, cx| this.discard(cx)));
            notice_bar(
                t!("flows.restored").into_owned(),
                Some(discard.into_any_element()),
                false,
                p,
            )
        }
    }

    /// A refusal that names no step, or a newer version saved elsewhere: Reload reads the routine again.
    fn reload_button(&self, cx: &mut Context<Self>) -> AnyElement {
        Button::new("flow-reload", t!("flows.reload").into_owned())
            .variant(Variant::Secondary)
            .size(Size::Sm)
            .on_click(cx.listener(|this, _, _, cx| {
                let id = this.id.clone();
                this.open_routine(id, cx);
            }))
            .into_any_element()
    }

    /// Starts a new routine over: what was kept is dropped, and the editor opens as a fresh one.
    fn start_over(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.kept.new.remove("");
        self.persist();
        self.open_new(None, None, window, cx);
    }

    /// Keeps what the editor holds unsaved, so leaving and coming back finds it (the web's drafts): a new routine's
    /// while anything is typed in it, a saved routine's while its steps or delivery differ from what is saved.
    pub(super) fn keep_draft(&mut self, cx: &mut Context<Self>) {
        let typed = self.typed(cx);
        if let Some(draft) = &self.draft {
            let name = draft.name.read(cx).value().to_string();
            let steps = match &self.graph {
                Remote::Ready(g) => Some(g.clone()),
                _ => None,
            };
            match steps {
                Some(steps) if typed => {
                    let delivery = serde_json::to_value(&self.delivery).unwrap_or_default();
                    self.kept.new.insert(
                        String::new(),
                        NewDraft {
                            agent_id: draft.agent.clone(),
                            name,
                            steps,
                            delivery,
                        },
                    );
                }
                _ => {
                    self.kept.new.remove("");
                }
            }
        } else if !self.id.is_empty() {
            match (self.dirty(), &self.graph, &self.delivery) {
                (true, Remote::Ready(g), Some(d)) => {
                    let edit = EditDraft {
                        base: self.version,
                        graph: g.clone(),
                        delivery: serde_json::to_value(d).unwrap_or_default(),
                    };
                    self.kept.edits.insert(self.id.clone(), edit);
                }
                _ => {
                    self.kept.edits.remove(&self.id);
                }
            }
        }
        self.persist();
    }

    /// Writes what is kept to its file, now: a few hundred bytes, and written in order (a background write could land
    /// an older copy after a newer one, or interleave with it).
    pub(super) fn persist(&self) {
        crate::state::prefs::guard_writes();
        if let Err(e) = keep::save(&self.kept) {
            eprintln!("routines: keeping drafts failed: {e}");
        }
    }

    /// A new routine's name and agent, above its steps.
    pub(super) fn draft_card(&mut self, window: &mut Window, cx: &mut Context<Self>) -> Option<AnyElement> {
        let draft = self.draft.as_ref()?;
        let p = theme::palette(window);
        let agents: Vec<SelectOption> = {
            let s = self.store.read(cx);
            s.agents
                .iter()
                .filter(|a| a.archived_at.is_none() && a.builtin.is_none())
                .map(|a| SelectOption {
                    id: a.id.clone(),
                    label: a.name.clone().into(),
                    mark: crate::ui::select::Mark::Face(s.tone(Some(&a.id))),
                    keys: crate::labels::model_keys(&a.model, &s.models),
                    ..Default::default()
                })
                .collect()
        };
        let view = cx.entity().downgrade();
        let agent = Select::new(
            "routine-agent",
            t!("routines.agent").into_owned(),
            agents,
            draft.agent.clone(),
            std::rc::Rc::new(move |v, _, cx| {
                let v = v.to_string();
                let _ = view.update(cx, |this, cx| {
                    if let Some(d) = &mut this.draft {
                        d.agent = v;
                    }
                    // Another agent sees other connectors: what was picked is read again under its view.
                    this.catalogs.clear();
                    cx.notify();
                });
            }),
        )
        .filled();
        Some(
            div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .mb(px(space::X4))
                .px(px(space::X4))
                .py(px(space::X4))
                .rounded(px(tokens::RADIUS_CARD))
                .bg(p.bg_surface)
                .shadow(vec![crate::ui::layout::lit_top(p)])
                .child(crate::ui::drawer::field(
                    t!("routines.name").into_owned(),
                    None,
                    crate::ui::field::frame(Input::new(&draft.name).appearance(false), p).into_any_element(),
                    window,
                ))
                .when(!draft.fixed, |d| {
                    d.child(
                        div()
                            .id("routine-agent-field")
                            .test_support()
                            .child(crate::ui::drawer::field(
                                t!("routines.agent").into_owned(),
                                None,
                                agent.into_any_element(),
                                window,
                            )),
                    )
                })
                .into_any_element(),
        )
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
            .shadow(vec![crate::ui::layout::lit_top(p)])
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
        // Another channel of a watch ("<trigger>#more<i>", drawn as its own tool form): its inputs are the trigger's
        // more[i]; the form edits a stand-in {serverId, tool, args} and only args goes back.
        if let Some((parent, i)) = node
            .split_once(MORE)
            .and_then(|(p, i)| Some((p, i.parse::<usize>().ok()?)))
        {
            self.edit(|g| g.with_config(parent, |c| edit_channel(c, i, edit)), cx);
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

/// A notice across the top of the editor: what was restored, or a refusal (warning) that names no step.
fn notice_bar(message: String, action: Option<AnyElement>, warn: bool, p: &Palette) -> AnyElement {
    div()
        .flex()
        .items_center()
        .gap(px(space::X3))
        .mb(px(space::X4))
        .px(px(space::X4))
        .py(px(space::X3))
        .rounded(px(tokens::RADIUS_CARD))
        .bg(if warn { p.wait_soft } else { p.bg_surface })
        .text_color(if warn { p.warning } else { p.text_secondary })
        .child(crate::ui::icon::icon(
            if warn { IconName::CircleAlert } else { IconName::Clock },
            16.,
        ))
        .child(div().flex_1().type_size(Step::Body).child(message))
        .children(action)
        .into_any_element()
}

/// The routine's settings: a dialog over the page, with its name and agent (while it is a draft) and where its results go.
fn settings_button(page: &Entity<FlowEditor>) -> Button {
    let page = page.downgrade();
    Button::icon_only("flow-settings", IconName::Settings, t!("flows.settings").into_owned())
        .variant(Variant::Ghost)
        .size(Size::Sm)
        .on_click(move |_, window, cx| {
            if let Some(page) = page.upgrade() {
                super::canvas::open_flow_dialog(&page, super::canvas::FlowPart::Settings, window, cx);
            }
        })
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

#[cfg(test)]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{AppContext as _, Entity, TestAppContext, WindowHandle, base::Root, test::TestWindowExt as _};
    use serde_json::{Value, json};

    use super::super::model::Kind;
    use super::{Catalog, CatalogTool, FlowEditor};
    use crate::net::types::Agent;
    use crate::screens::agents::testing::{frame, host, store};
    use crate::state::prefs::Prefs;
    use crate::state::remote::Remote;

    #[test]
    fn a_channels_form_edits_only_its_own_inputs() {
        let mut c =
            json!({ "tool": "list_issues", "args": { "project_id": "a" }, "more": [{ "project_id": "b" }, {}] })
                .as_object()
                .cloned()
                .expect("an object");
        super::edit_channel(&mut c, 1, |s| {
            s["args"]
                .as_object_mut()
                .expect("args")
                .insert("project_id".into(), json!("c"));
            s.insert("tool".into(), json!("ignored")); // only args goes back
        });
        assert_eq!(
            Value::Object(c.clone()),
            json!({ "tool": "list_issues", "args": { "project_id": "a" }, "more": [{ "project_id": "b" }, { "project_id": "c" }] })
        );
        super::edit_channel(&mut c, 5, |s| {
            s.insert("args".into(), json!({ "x": 1 }));
        });
        assert_eq!(c["more"].as_array().map(Vec::len), Some(2)); // a channel removed meanwhile: nothing written
    }

    fn agent(id: &str, name: &str) -> Agent {
        serde_json::from_value(json!({
            "id": id, "projectId": null, "name": name, "title": "", "description": "", "instructions": "",
            "model": "claude-cli/sonnet", "accountId": null, "effort": null, "failover": [], "access": "workspace",
            "permissions": { "web": true, "browser": true, "grants": {}, "always": [] }, "archivedAt": null,
            "monthlyTokens": null, "replyTokens": null, "memory": "ask", "knowledge": "read", "createdAt": 0
        }))
        .expect("an agent")
    }

    /// The editor for a new routine, in a window. `fixed` is the agent an agent's page starts the routine with.
    fn new_routine_in(cx: &mut TestAppContext, fixed: Option<&str>) -> WindowHandle<Root> {
        // The kept drafts are read from the config folder: the test's own, never the person's.
        crate::state::prefs::guard_writes();
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas"), agent("a2", "Nova")];
        });
        let fixed = fixed.map(str::to_string);
        host(cx, move |window, cx| {
            let editor = cx.new(|cx| FlowEditor::new(store, String::new(), cx));
            editor.update(cx, |e, cx| e.open_new(None, fixed, window, cx));
            editor
        })
    }

    /// Draws a frame, then whether the Agent field is on it.
    fn agent_field_shows(cx: &mut TestAppContext, window: WindowHandle<Root>) -> bool {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| {
            window.try_find("routine-agent-field".to_string()).is_some()
        })
        .expect("the window is open")
    }

    // A new routine with no agent to run it shows the Routines page's empty state instead of the steps (parity 5.4).
    fn a_new_routine_with_no_agent_says_so_checks(cx: &mut TestAppContext) {
        crate::state::prefs::guard_writes();
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![];
        });
        let window = host(cx, move |window, cx| {
            let editor = cx.new(|cx| FlowEditor::new(store, String::new(), cx));
            editor.update(cx, |e, cx| e.open_new(None, None, window, cx));
            editor
        });
        frame(cx, window);
        let shown = cx
            .update_window(window.into(), |_, window, _| {
                window.try_find("flow-no-agent".to_string()).is_some()
            })
            .expect("the window is open");
        assert!(shown, "no agent yet: the new routine says so");
    }

    #[gpui_kit::test]
    async fn a_new_routine_with_no_agent_says_so(cx: &mut TestAppContext) {
        a_new_routine_with_no_agent_says_so_checks(cx);
    }

    // An agent's page starts its routine with that agent, so the editor shows no Agent field (parity 5.5); any other
    // new routine shows one.
    fn an_agents_page_starts_a_routine_without_an_agent_field_checks(cx: &mut TestAppContext) {
        let fixed = new_routine_in(cx, Some("a1"));
        assert!(!agent_field_shows(cx, fixed), "the agent is fixed: no Agent field");
        let open = new_routine_in(cx, None);
        assert!(
            agent_field_shows(cx, open),
            "a routine started elsewhere shows the Agent field"
        );
    }

    #[gpui_kit::test]
    async fn an_agents_page_starts_a_routine_without_an_agent_field(cx: &mut TestAppContext) {
        an_agents_page_starts_a_routine_without_an_agent_field_checks(cx);
    }
    /// The editor for a new routine that opens on its trigger, and the editor itself, for the tests to read.
    fn trigger_editor(cx: &mut TestAppContext) -> (WindowHandle<Root>, Entity<FlowEditor>) {
        crate::state::prefs::guard_writes();
        cx.update(|cx| cx.set_global(Prefs::default()));
        let store = store(cx, |s| {
            s.loaded = true;
            s.agents = vec![agent("a1", "Atlas")];
        });
        let slot: Rc<RefCell<Option<Entity<FlowEditor>>>> = Rc::default();
        let window = host(cx, {
            let slot = slot.clone();
            move |window, cx| {
                let editor = cx.new(|cx| FlowEditor::new(store, String::new(), cx));
                editor.update(cx, |e, cx| e.open_new(None, Some("a1".into()), window, cx));
                *slot.borrow_mut() = Some(editor.clone());
                editor
            }
        });
        let editor = slot.borrow().clone().expect("the editor is built");
        (window, editor)
    }

    /// Draws a frame, then whether the element with `id` is on it.
    fn on_screen(cx: &mut TestAppContext, window: WindowHandle<Root>, id: &str) -> bool {
        frame(cx, window);
        cx.update_window(window.into(), |_, window, _| window.try_find(id.to_string()).is_some())
            .expect("the window is open")
    }

    fn click(cx: &mut TestAppContext, window: WindowHandle<Root>, id: String) {
        cx.update_window(window.into(), |_, window, cx| window.click(id, cx))
            .expect("the window is open");
        cx.run_until_parked();
    }

    /// A once trigger picks its day on the grid (parity 5.17): the day picked is the trigger's, and a time that has gone
    /// is called out in the trigger's panel, and not one still to come.
    #[gpui_kit::test]
    async fn a_once_trigger_picks_its_day_on_the_grid_and_calls_out_a_time_gone(cx: &mut TestAppContext) {
        let (window, editor) = trigger_editor(cx);
        cx.update(|cx| editor.update(cx, |e, cx| e.set("trigger", "on", Some(json!("once")), cx)));
        let today = zorel_model::calendar::today(crate::format::now_ms());
        let later = today + jiff::Span::new().days(3);
        assert!(
            on_screen(cx, window, "trigger-date-trigger"),
            "a once trigger shows its day"
        );

        cx.update(|cx| {
            editor.update(cx, |e, cx| {
                e.set("trigger", "date", Some(json!(zorel_model::calendar::key(today))), cx);
                e.set("trigger", "time", Some(json!("00:00")), cx);
            })
        });
        assert!(
            on_screen(cx, window, "trigger-past-time"),
            "today at midnight has gone: called out"
        );

        click(cx, window, "trigger-date-trigger".to_string());
        click(
            cx,
            window,
            format!("trigger-date-day-{}", zorel_model::calendar::key(later)),
        );
        assert!(!on_screen(cx, window, "trigger-date-trigger-missing"));
        let picked = cx.update(|cx| match &editor.read(cx).graph {
            Remote::Ready(g) => g.trigger().map(|t| t.text("date").to_string()).unwrap_or_default(),
            _ => String::new(),
        });
        assert_eq!(
            picked,
            zorel_model::calendar::key(later),
            "the grid's pick is the trigger's day"
        );
        assert!(
            !on_screen(cx, window, "trigger-past-time"),
            "a day three days on, at midnight, has not gone"
        );
    }

    /// A tool's arguments written as JSON (parity 5.19): a key completes as it is typed (a chip), resting on a key shows
    /// its field's card, a wrong key is underlined on its key, and a broken line is underlined on its line.
    #[gpui_kit::test]
    async fn json_arguments_complete_a_key_show_its_card_and_mark_what_is_wrong(cx: &mut TestAppContext) {
        let (window, editor) = trigger_editor(cx);
        let step = cx.update(|cx| {
            editor.update(cx, |e, cx| {
                let mut step = String::new();
                e.edit(
                    |g| {
                        let (next, id) = g.insert_after("trigger", Kind::Tool, None);
                        step = id;
                        next
                    },
                    cx,
                );
                e.set(&step, "serverId", Some(json!("srv")), cx);
                e.set(&step, "tool", Some(json!("post")), cx);
                e.catalogs.insert(
                    "srv".into(),
                    Remote::Ready(Catalog {
                        tools: vec![post_tool()],
                        error: None,
                    }),
                );
                e.args_json = true;
                e.open = Some(step.clone());
                step
            })
        });
        frame(cx, window);
        let area = cx.update(|cx| {
            editor
                .read(cx)
                .areas
                .get(&format!("{step}:argsJson"))
                .cloned()
                .expect("the JSON arguments are open")
        });
        // The caret goes to the end, where typing leaves it: a completion is offered at the caret.
        let set_text = |cx: &mut TestAppContext, text: &str| {
            cx.update_window(window.into(), |_, window, cx| {
                area.update(cx, |s, cx| {
                    s.set_value(text.to_string(), window, cx);
                    s.set_selected_range(text.len()..text.len(), cx);
                })
            })
            .expect("the window is open");
        };

        set_text(cx, "{\"");
        assert!(
            on_screen(cx, window, &format!("{step}-complete-channel")),
            "a key that is typed completes to the fields the object does not use yet"
        );
        click(cx, window, format!("{step}-complete-channel"));
        let typed = cx.update(|cx| area.read(cx).value().to_string());
        assert_eq!(typed, "{\"channel\": ", "the chip finishes the key");

        set_text(cx, "{\"channel\": 1, \"text\": \"hi\"}");
        assert!(
            on_screen(cx, window, &format!("{step}-key-channel-error")),
            "a key whose value has the wrong type is underlined"
        );
        assert!(
            !on_screen(cx, window, &format!("{step}-key-text-error")),
            "a key that is right is not underlined"
        );
        cx.update_window(window.into(), |_, window, cx| {
            window.hover(format!("{step}-key-channel"), cx)
        })
        .expect("the window is open");
        assert!(
            on_screen(cx, window, &format!("{step}-key-channel-card")),
            "resting on a key shows its field's card"
        );

        set_text(cx, "{\"channel\": ");
        assert!(
            on_screen(cx, window, &format!("{step}-json-error")),
            "a broken line is underlined on its line"
        );
    }

    fn post_tool() -> CatalogTool {
        CatalogTool {
            name: "post".into(),
            description: String::new(),
            cls: "write".into(),
            input_schema: json!({
                "type": "object",
                "properties": {
                    "channel": { "type": "string", "description": "Where the message goes" },
                    "text": { "type": "string" }
                },
                "required": ["channel"]
            }),
            output_schema: Value::Null,
            state: "usable".into(),
        }
    }
}
