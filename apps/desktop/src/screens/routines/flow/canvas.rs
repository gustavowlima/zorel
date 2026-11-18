// A routine's steps as a flow (crates/flow-canvas): each step a card where the engine keeps it (its x and y), joined by
// its paths (a split's yes and no labelled), with the picked step's fields in a panel beside. Drag a step to place it,
// drag from a step's handle to another to send that path there, Delete removes the picked steps (the trigger stays),
// double-click or Enter opens one. The list and the flow edit the same graph; positions are saved with it.

use flow_canvas::{self as fc, EdgeKind, FlowCanvas, FlowEvent, FlowState, FlowStyle, MiniMap, NodeView};
use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;

use super::{
    editor::FlowEditor,
    kinds,
    model::{Branch, Graph, Kind, Node},
};
use crate::ui::type_scale::{Step as TypeStep, TypeStep as _};
use crate::{
    state::remote::Remote,
    theme::{
        self,
        tokens::{self, Palette},
    },
    ui::{
        button::{Button, Size, Variant},
        space,
    },
};

/// A step as the canvas carries it: the step itself and what its card says.
#[derive(Clone, PartialEq)]
pub struct Card {
    node: Node,
    title: String,
    detail: String,
    flagged: Option<String>,
}

pub type Canvas = Entity<FlowState<Card>>;

/// The handle a path leaves from: a split's yes or no, else its one way on.
fn handle_of(branch: Option<Branch>) -> &'static str {
    match branch {
        Some(Branch::Yes) => "yes",
        Some(Branch::No) => "no",
        None => "out",
    }
}

/// The routine's steps as the canvas's graph.
fn to_canvas(
    g: &Graph,
    servers: &[crate::net::types::McpServer],
    issue: Option<&(String, String)>,
) -> fc::Graph<Card> {
    let nodes = g
        .nodes
        .iter()
        .map(|n| {
            let card = Card {
                node: n.clone(),
                title: kinds::title(n),
                detail: kinds::detail(n, servers),
                flagged: issue.filter(|(id, _)| *id == n.id).map(|(_, m)| m.clone()),
            };
            let mut node =
                fc::Node::new(n.id.clone(), fc::point(n.x as f32, n.y as f32), card).deletable(n.kind != Kind::Trigger);
            if n.kind != Kind::Trigger {
                node = node.handle(fc::Handle::target("in", fc::Side::Top));
            }
            node = if n.kind.splits() {
                node.handle(fc::Handle::source("yes", fc::Side::Bottom).at(0.3))
                    .handle(fc::Handle::source("no", fc::Side::Bottom).at(0.7))
            } else if n.kind != Kind::End {
                node.handle(fc::Handle::source("out", fc::Side::Bottom))
            } else {
                node
            };
            node
        })
        .collect();
    let edges = g
        .edges
        .iter()
        .map(|e| {
            let edge = fc::Edge::new(e.id.clone(), e.from.clone(), e.to.clone())
                .source_handle(handle_of(e.branch))
                .target_handle("in")
                .kind(EdgeKind::SmoothStep);
            match e.branch {
                Some(b) => edge.label(t!(format!("flows.branch.{}", b.key())).into_owned()),
                None => edge,
            }
        })
        .collect();
    fc::Graph::new(nodes, edges)
}

/// A px token as rems of the window's own rem (`base` px): the card scales with the zoom yet keeps Zorel's scale.
fn z(token: f32, base: f32) -> Rems {
    rems(token / base)
}

/// One step's card on the canvas, the list card's look sized in rems so it scales with the zoom.
fn card(node: &fc::Node<Card>, view: NodeView, p: &'static Palette, base: f32) -> AnyElement {
    let z = |token: f32| z(token, base);
    let c = node.data();
    let border = match (&c.flagged, view.selected) {
        (Some(_), _) => p.warning,
        (None, true) => p.accent,
        _ => p.border,
    };
    div()
        .w(z(crate::ui::layout::MENU_W))
        .flex()
        .items_center()
        .gap(z(space::X3))
        .px(z(space::X4))
        .py(z(space::X3))
        .rounded(z(theme::tokens::RADIUS_CARD))
        .bg(p.bg_surface)
        .border_1()
        .border_color(border)
        .when(view.dragging, |d| d.shadow_lg())
        .child(kinds::tile(c.node.kind, theme::tokens::CONTROL_H * view.zoom, p))
        .child(
            div()
                .flex()
                .flex_col()
                .flex_1()
                .min_w_0()
                .gap(z(space::X0_5))
                .child(
                    div()
                        .truncate()
                        .type_size_zoomed(TypeStep::Lead, z)
                        .font_weight(FontWeight::MEDIUM)
                        .text_color(p.text)
                        .child(c.title.clone()),
                )
                .child(
                    div()
                        .truncate()
                        .type_size_zoomed(TypeStep::Body, z)
                        .text_color(if c.flagged.is_some() { p.warning } else { p.text_muted })
                        .child(c.flagged.clone().unwrap_or_else(|| c.detail.clone())),
                ),
        )
        .into_any_element()
}

/// The canvas's look from Zorel's tokens.
fn style(p: &Palette) -> FlowStyle {
    let mut s = FlowStyle::default();
    s.background = p.bg_canvas.into();
    s.grid = p.border.into();
    s.edge = p.border_strong.into();
    s.edge_selected = p.accent.into();
    s.connection = p.text_muted.into();
    s.connection_valid = p.accent.into();
    s.handle = p.bg_surface.into();
    s.handle_border = p.border_strong.into();
    s.selection_fill = p.accent_faint.into();
    s.selection_border = p.accent_line.into();
    s.label_background = p.bg_raised.into();
    s.label_text = p.text_secondary.into();
    s
}

impl FlowEditor {
    /// The canvas for the steps, made on first use; what happens on it becomes edits of the routine's graph.
    pub(super) fn canvas(&mut self, cx: &mut Context<Self>) -> Canvas {
        if let Some(c) = &self.canvas {
            return c.clone();
        }
        let canvas = cx.new(|cx| FlowState::new(fc::Graph::default(), cx).with_snap(10.));
        cx.subscribe(&canvas, |this, canvas, e: &FlowEvent, cx| {
            this.on_canvas(&canvas, e, cx)
        })
        .detach();
        cx.observe(&canvas, |_, _, cx| cx.notify()).detach();
        self.canvas = Some(canvas.clone());
        canvas
    }

    /// Shows the routine's steps on the canvas when they changed (positions, titles, what is flagged); a routine just
    /// opened is fitted in view.
    fn sync_canvas(&mut self, g: &Graph, issue: Option<&(String, String)>, cx: &mut Context<Self>) {
        let canvas = self.canvas(cx);
        let shown = (g.clone(), issue.cloned());
        if self.canvas_shows.as_ref() == Some(&shown) {
            return;
        }
        let fresh = self.canvas_routine != self.id;
        let graph = to_canvas(g, &self.servers, issue);
        canvas.update(cx, |c, cx| {
            c.set_graph(graph, cx);
            if fresh {
                c.clear_selection(cx);
                c.fit_view(cx);
            }
        });
        self.canvas_routine = self.id.clone();
        self.canvas_shows = Some(shown);
    }

    fn on_canvas(&mut self, canvas: &Canvas, e: &FlowEvent, cx: &mut Context<Self>) {
        match e {
            FlowEvent::NodesMoved(at) => {
                let at: Vec<(String, f64, f64)> = at
                    .iter()
                    .map(|(id, p)| (id.as_str().to_string(), f64::from(p.x), f64::from(p.y)))
                    .collect();
                self.edit(|g| g.placed(&at), cx);
            }
            FlowEvent::SelectionChanged => {
                let picked = canvas.read(cx).selected_nodes().to_vec();
                self.open = (picked.len() == 1).then(|| picked[0].as_str().to_string());
                cx.notify();
            }
            FlowEvent::NodeActivated(id) => {
                self.open = Some(id.as_str().to_string());
                cx.notify();
            }
            FlowEvent::DeleteRequested { nodes, .. } => {
                let ids: Vec<String> = nodes.iter().map(|n| n.as_str().to_string()).collect();
                if self.open.as_ref().is_some_and(|o| ids.contains(o)) {
                    self.open = None;
                }
                self.edit(|g| ids.iter().fold(g.clone(), |g, id| g.remove(id)), cx);
            }
            FlowEvent::Connect(c) => {
                let branch = match c.source_handle.as_ref() {
                    "yes" => Some(Branch::Yes),
                    "no" => Some(Branch::No),
                    _ => None,
                };
                let Remote::Ready(g) = &self.graph else { return };
                let rewired = g.rewired(c.source.as_str(), branch, c.target.as_str());
                // A step still missing a setting is fine (it shows flagged, as in the list); a broken shape is not.
                if shape_ok(&rewired) {
                    self.edit(|_| rewired, cx);
                    return;
                }
                self.failure = Some((t!("flows.canvas.refused").into_owned(), None, false));
                cx.notify();
            }
        }
    }

    /// The flow view: the canvas, with the picked step's fields (or, with none, the routine's own settings) beside it.
    pub(super) fn flow_view(
        &mut self,
        g: &Graph,
        issue: Option<&(String, String)>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let p = theme::palette(window);
        self.sync_canvas(g, issue, cx);
        let canvas = self.canvas(cx);
        let surface = FlowCanvas::new("steps-canvas", &canvas, move |node, view, window, _| {
            card(node, view, p, f32::from(window.rem_size()))
        })
        .style(style(p));
        let open = self.open.clone().and_then(|id| g.node(&id).cloned());
        let panel = match open {
            Some(n) => div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap(px(space::X3))
                        .child(kinds::tile(n.kind, 32., p))
                        .child(
                            div()
                                .flex_1()
                                .min_w_0()
                                .truncate()
                                .font_weight(FontWeight::MEDIUM)
                                .child(kinds::title(&n)),
                        ),
                )
                .child(self.fields(g, &n, window, cx))
                .into_any_element(),
            None => div()
                .flex()
                .flex_col()
                .gap(px(space::X4))
                .children(self.draft_card(window, cx))
                .child(
                    div()
                        .type_size(TypeStep::Body)
                        .text_color(p.text_muted)
                        .child(t!("flows.canvas.pick").into_owned()),
                )
                .children(self.delivery_card(g, window, cx))
                .into_any_element(),
        };
        let controls = {
            let (fit, zin, zout, tidy) = (canvas.clone(), canvas.clone(), canvas.clone(), canvas.clone());
            div()
                .flex()
                .gap(px(space::X1))
                .p(px(space::X1))
                .rounded(px(tokens::RADIUS_CONTROL))
                .bg(p.bg_float)
                .border_1()
                .border_color(p.border)
                .child(
                    Button::icon_only("canvas-out", IconName::Minus, t!("flows.canvas.zoomOut").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| zout.update(cx, |c, cx| c.zoom_by(1. / 1.2, cx))),
                )
                .child(
                    Button::icon_only("canvas-fit", IconName::Maximize2, t!("flows.canvas.fit").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| fit.update(cx, |c, cx| c.fit_view(cx))),
                )
                .child(
                    Button::icon_only("canvas-in", IconName::Plus, t!("flows.canvas.zoomIn").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(move |_, _, cx| zin.update(cx, |c, cx| c.zoom_by(1.2, cx))),
                )
                .child(
                    Button::icon_only(
                        "canvas-tidy",
                        IconName::LayoutGrid,
                        t!("flows.canvas.arrange").into_owned(),
                    )
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(move |_, _, cx| tidy.update(cx, |c, cx| c.arrange(fc::Spacing::default(), cx))),
                )
        };
        div()
            .size_full()
            .flex()
            .child(
                div()
                    .relative()
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .child(surface)
                    .child(
                        div()
                            .absolute()
                            .left(px(space::X4))
                            .bottom(px(space::X4))
                            .child(controls),
                    )
                    .child(div().absolute().right(px(space::X4)).bottom(px(space::X4)).child(
                        MiniMap::new("steps-map", &canvas).colors(
                            p.bg_float.into(),
                            p.border_strong.into(),
                            p.accent.into(),
                            p.accent_line.into(),
                        ),
                    )),
            )
            .child(
                div()
                    .id("steps-panel")
                    .flex_none()
                    .w(px(crate::ui::layout::INSPECTOR_W))
                    .h_full()
                    .overflow_y_scroll()
                    .border_l_1()
                    .border_color(p.border)
                    .px(px(space::X5))
                    .py(px(space::X5))
                    .child(panel),
            )
            .into_any_element()
    }
}

/// Whether a rewired graph still has a sound shape: one trigger, every step reached, every path ending (a step that
/// still needs a setting is fine: it shows flagged until filled in).
fn shape_ok(g: &Graph) -> bool {
    match g.validate() {
        Ok(()) => true,
        Err(problem) => problem.field.is_some(),
    }
}

/// List or flow, in the strip beside a routine's name (kept in the preferences).
pub fn view_switch(page: &Entity<FlowEditor>, cx: &App) -> crate::ui::segmented::Segmented {
    let flow = crate::state::prefs::Prefs::get(cx).steps_flow;
    let view = page.downgrade();
    crate::ui::segmented::Segmented::new(
        "steps-view",
        t!("flows.canvas.view").into_owned(),
        vec![
            t!("flows.canvas.list").into_owned().into(),
            t!("flows.canvas.flow").into_owned().into(),
        ],
        usize::from(flow),
        std::rc::Rc::new(move |ix, _, cx| {
            crate::state::prefs::Prefs::update(cx, |p| p.steps_flow = ix == 1);
            let _ = view.update(cx, |_, cx| cx.notify());
        }),
    )
    .quiet()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::to_canvas;
    use crate::screens::routines::flow::model::{Graph, Kind};

    #[test]
    fn the_canvas_shows_each_step_with_its_ways_on() {
        let g: Graph = serde_json::from_value(json!({
            "nodes": [
                { "id": "trigger", "kind": "trigger", "x": 0, "y": 0, "config": { "on": "manual" } },
                { "id": "check1", "kind": "condition", "x": 0, "y": 120, "config": {} },
                { "id": "end1", "kind": "end", "x": 0, "y": 240, "config": {} },
                { "id": "end2", "kind": "end", "x": 300, "y": 240, "config": {} }
            ],
            "edges": [
                { "id": "e1", "from": "trigger", "to": "check1" },
                { "id": "e2", "from": "check1", "to": "end1", "branch": "yes" },
                { "id": "e3", "from": "check1", "to": "end2", "branch": "no" }
            ]
        }))
        .expect("a graph");
        let issue = ("check1".to_string(), "Say what to check".to_string());
        let c = to_canvas(&g, &[], Some(&issue));
        let node = |id: &str| c.node(&id.into()).expect("a node");
        let handles = |id: &str| {
            node(id)
                .handles()
                .iter()
                .map(|h| h.id().to_string())
                .collect::<Vec<_>>()
        };
        assert_eq!(handles("trigger"), ["out"]); // nothing leads into what starts it
        assert_eq!(handles("check1"), ["in", "yes", "no"]);
        assert_eq!(handles("end1"), ["in"]); // nothing goes on from an end
        assert!(!node("trigger").is_deletable() && node("check1").is_deletable());
        assert_eq!(node("end2").position(), flow_canvas::point(300., 240.)); // where the engine keeps it
        assert_eq!(node("check1").data().node.kind, Kind::Condition);
        assert_eq!(node("check1").data().flagged.as_deref(), Some("Say what to check"));
        let yes = c
            .edges()
            .iter()
            .find(|e| e.id().as_str() == "e2")
            .expect("the yes path");
        assert_eq!(yes.source_handle_id().map(|h| h.as_ref()), Some("yes"));
        assert!(yes.label_text().is_some());
    }
}
