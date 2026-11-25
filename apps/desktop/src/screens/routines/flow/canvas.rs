// A routine's steps as a flow (crates/flow-canvas): each step a card where the engine keeps it (its x and y), joined by
// its paths (a split's yes and no labelled). Drag a step to place it, drag from a step's handle to another to send that
// path there, Delete removes the picked steps (the trigger stays), double-click or Enter opens one in a dialog with its
// fields. The list and the flow edit the same graph; positions are saved with it.

use flow_canvas::{self as fc, EdgeKind, FlowCanvas, FlowEvent, FlowState, FlowStyle, MiniMap, NodeView};
use gpui_kit::{assets::IconName, component::WindowExt as _, *};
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
        Action,
        button::{Button, Size, Variant},
        dialog, menu, space,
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
fn to_canvas(g: &Graph, servers: &[crate::net::types::McpServer], issue: Option<&(String, String)>) -> fc::Graph<Card> {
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
        .shadow(node_shadows(view.dragging, p))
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
                let id = id.as_str().to_string();
                self.open = Some(id.clone());
                self.open_step(id, cx);
                cx.notify();
            }
            FlowEvent::ContextRequested { node, at } => {
                self.menu_seq += 1;
                self.menu = Some(StepMenu {
                    node: node.as_ref().map(|id| id.as_str().to_string()),
                    at: (*at).into(),
                    seq: self.menu_seq,
                });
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

    /// Opens the step `id` in a dialog over the active window (double-click or Enter). Deferred: the canvas is still
    /// handling the event that asked for it.
    fn open_step(&mut self, id: String, cx: &mut Context<Self>) {
        let Some(handle) = cx.active_window() else {
            return;
        };
        let page = cx.entity();
        cx.defer(move |cx| {
            let _ = handle.update(cx, |_, window, cx| {
                open_flow_dialog(&page, FlowPart::Step(id), window, cx)
            });
        });
    }

    /// The routine's settings: its name and agent (while it is a draft), and where its results go.
    fn settings_body(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Remote::Ready(g) = &self.graph else {
            return div().into_any_element();
        };
        let g = g.clone();
        let title = div()
            .flex_1()
            .min_w_0()
            .truncate()
            .font_weight(FontWeight::MEDIUM)
            .child(t!("flows.settings").into_owned());
        let cards = [self.draft_card(window, cx), self.delivery_card(&g, window, cx)];
        Self::dialog_body([title.into_any_element()], window, cards.into_iter().flatten())
    }

    /// A step's dialog content: its head (kind and title) and its fields, read from the graph as it is now. Empty once
    /// the step is gone.
    pub(super) fn step_body(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let Remote::Ready(g) = &self.graph else {
            return div().into_any_element();
        };
        let g = g.clone();
        let Some(n) = g.node(id).cloned() else {
            return div().into_any_element();
        };
        let head = [
            kinds::tile(n.kind, 32., p).into_any_element(),
            div()
                .flex_1()
                .min_w_0()
                .truncate()
                .font_weight(FontWeight::MEDIUM)
                .child(kinds::title(&n))
                .into_any_element(),
        ];
        let fields = self.fields(&g, &n, window, cx);
        Self::dialog_body(head, window, [fields])
    }

    /// A flow dialog's frame: its head (the title, then the close button) over its content, scrolling past 72% of the
    /// window.
    fn dialog_body(
        head: impl IntoIterator<Item = AnyElement>,
        window: &Window,
        content: impl IntoIterator<Item = AnyElement>,
    ) -> AnyElement {
        let close = Button::icon_only("flow-dialog-close", IconName::X, t!("common.close").into_owned())
            .variant(Variant::Ghost)
            .size(Size::Sm)
            .on_click(|_, window, cx| window.close_dialog(cx));
        div()
            .id("flow-dialog-body")
            .flex()
            .flex_col()
            .gap(px(space::X4))
            .max_h(window.viewport_size().height * 0.72)
            .overflow_y_scroll()
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(px(space::X3))
                    .children(head)
                    .child(close),
            )
            .children(content)
            .into_any_element()
    }

    /// The flow view: the canvas, full width. A step opens in its own dialog (`open_step`); the routine's settings are
    /// in the list view.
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
        let origin = self.area_origin.clone();
        let area = div()
            .relative()
            .flex_1()
            .min_w_0()
            .h_full()
            .child(
                gpui_kit::canvas(move |b, _, _| origin.set(b.origin), |_, _, _, _| {})
                    .absolute()
                    .size_full()
                    .top_0()
                    .left_0(),
            )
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
            ));
        let area = match self.menu.as_ref() {
            Some(menu) if menu.node.as_ref().is_none_or(|id| g.node(id).is_some()) => {
                let at = self.area_origin.get() + menu.at;
                area.child(canvas_menu(menu, at, g, &canvas, window, cx))
            }
            _ => area,
        };
        div().size_full().flex().child(area).into_any_element()
    }
}

/// What a flow dialog shows: one step's fields, or the routine's own settings.
pub(super) enum FlowPart {
    Step(String),
    Settings,
}

/// Opens a flow dialog over the window, drawn from the editor on each frame.
pub(super) fn open_flow_dialog(page: &Entity<FlowEditor>, part: FlowPart, window: &mut Window, cx: &mut App) {
    dialog::open_live(
        page,
        move |this, window, cx| match &part {
            FlowPart::Step(id) => this.step_body(id, window, cx),
            FlowPart::Settings => this.settings_body(window, cx),
        },
        window,
        cx,
    );
}

/// A menu on the canvas, where it was opened: the node under the press (none on the background), and the press's point.
/// `seq` tells one opening from the next.
pub(super) struct StepMenu {
    pub(super) node: Option<String>,
    pub(super) at: Point<Pixels>,
    pub(super) seq: u64,
}

/// The canvas's menu, read as it draws: on a step, its edit and (unless it is the trigger) its removal; on the
/// background, the layout's two (arrange and fit).
fn canvas_menu(
    menu: &StepMenu,
    at: Point<Pixels>,
    g: &Graph,
    canvas: &Canvas,
    window: &mut Window,
    cx: &mut Context<FlowEditor>,
) -> AnyElement {
    let page = cx.entity().downgrade();
    let removable: Vec<String> = g
        .nodes
        .iter()
        .filter(|n| n.kind != Kind::Trigger)
        .map(|n| n.id.clone())
        .collect();
    let (node, canvas) = (menu.node.clone(), canvas.clone());
    let items: menu::Items = std::rc::Rc::new(move || canvas_entries(node.as_deref(), &removable, &page, &canvas));
    let close_page = cx.entity().downgrade();
    let close: Action = std::rc::Rc::new(move |_: &mut Window, cx: &mut App| {
        if let Some(page) = close_page.upgrade() {
            page.update(cx, |this, cx| {
                this.menu = None;
                cx.notify();
            });
        }
    });
    menu::placed(&ElementId::from("steps-menu"), at, menu.seq, items, close, window, cx)
}

/// The menu's entries for what it was opened on: a step's, or the background's.
fn canvas_entries(
    node: Option<&str>,
    removable: &[String],
    page: &WeakEntity<FlowEditor>,
    canvas: &Canvas,
) -> Vec<menu::Entry> {
    let Some(id) = node else {
        let (arrange, fit) = (canvas.clone(), canvas.clone());
        return menu::Menu::default()
            .item(t!("flows.canvas.arrange").into_owned(), move |_, cx| {
                arrange.update(cx, |c, cx| c.arrange(fc::Spacing::default(), cx));
            })
            .item(t!("flows.canvas.fit").into_owned(), move |_, cx| {
                fit.update(cx, |c, cx| c.fit_view(cx));
            })
            .build();
    };
    let (edit_page, edit_id) = (page.clone(), id.to_string());
    let edit = menu::Menu::default().item(t!("common.edit").into_owned(), move |window, cx| {
        if let Some(page) = edit_page.upgrade() {
            open_flow_dialog(&page, FlowPart::Step(edit_id.clone()), window, cx);
        }
    });
    if !removable.iter().any(|r| r == id) {
        return edit.build();
    }
    let (remove_page, remove_id) = (page.clone(), id.to_string());
    edit.separator()
        .danger(t!("common.delete").into_owned(), move |_, cx| {
            if let Some(page) = remove_page.upgrade() {
                let id = remove_id.clone();
                page.update(cx, |this, cx| {
                    if this.open.as_deref() == Some(id.as_str()) {
                        this.open = None;
                    }
                    this.edit(move |g| g.remove(&id), cx);
                });
            }
        })
        .build()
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

/// The card's shadows: the top light, plus the kit's large shadow while dragged (`shadow_lg` alone would replace the light).
fn node_shadows(dragging: bool, p: &theme::tokens::Palette) -> Vec<BoxShadow> {
    let mut shadows = vec![crate::ui::layout::lit_top(p)];
    if dragging {
        shadows.extend(div().shadow_lg().style().box_shadow.take().unwrap_or_default());
    }
    shadows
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
