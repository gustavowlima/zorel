//! The interaction state of a flow canvas, with no GPUI in it: the graph, the view, the selection and the gesture under
//! way. A view feeds it pointer, wheel, pinch and key input and the sizes it drew; the model moves nodes, pans and
//! zooms by itself, and records what the owner must hear (a new edge, a removal, opening a node) as [`Effect`]s, in
//! order. The `gpui` feature's `FlowState` wraps one for GPUI and sends those effects on.

use std::time::{Duration, Instant};

use crate::{
    geometry::{Bounds, Point, Size, point, size},
    graph::{Connection, EdgeId, Graph, HandleKind, HandleRef, NodeId, rect_between},
    layout::{Spacing, layered},
    viewport::Viewport,
};

/// Screen pixels the pointer must travel before a press becomes a drag (a smaller move is a click).
const DRAG_SLOP: f32 = 3.;
/// Screen pixels around a handle that still pick it.
const HANDLE_REACH: f32 = 9.;
/// Screen pixels around an edge that still pick it.
const EDGE_REACH: f32 = 6.;
/// A mouse wheel notch: zooms by this factor, or pans this many screen pixels with Shift.
const WHEEL_ZOOM: f32 = 1.1;
const WHEEL_PAN: f32 = 40.;
/// How long an animated view change takes.
pub const VIEW_ANIMATION: Duration = Duration::from_millis(240);
/// Room left around the graph when fitting it in view (screen pixels).
const FIT_PADDING: f32 = 48.;

/// What the canvas asks of or tells its owner.
#[derive(Clone, Debug, PartialEq)]
pub enum FlowEvent {
    /// The selected nodes or edges changed.
    SelectionChanged,
    /// Nodes were dropped after a drag or nudged with the keys: their new positions (already applied here).
    NodesMoved(Vec<(NodeId, Point)>),
    /// The person drew a connection that fits (source to target, not there yet): the owner adds the edge (or not).
    Connect(Connection),
    /// Delete pressed on a selection: the owner removes what it agrees to (with [`FlowModel::remove`]).
    DeleteRequested { nodes: Vec<NodeId>, edges: Vec<EdgeId> },
    /// A node was double-clicked or Enter pressed on it: open it.
    NodeActivated(NodeId),
    /// The secondary button was pressed: the node under it, if any (none on the background), and the press's point in the
    /// canvas's own pixels. The owner shows its menu there.
    ContextRequested { node: Option<NodeId>, at: Point },
}

/// What a change asks of its owner, in the order it happened: an event to hear, or a redraw.
#[derive(Clone, Debug, PartialEq)]
pub enum Effect {
    Event(FlowEvent),
    /// The state changed: whatever shows it draws again.
    Notify,
}

/// A press, as the canvas reports it (positions in the canvas element's own pixels).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Pointer {
    pub position: Point,
    /// Shift: add to the selection, or draw a selection box from the background.
    pub shift: bool,
    /// Cmd on macOS, Ctrl elsewhere: add to or take from the selection.
    pub secondary: bool,
    pub clicks: usize,
}

/// What a press landed on.
#[derive(Clone, Debug, PartialEq)]
pub enum Pressed {
    Node(NodeId),
    Edge(EdgeId),
    Pane,
}

/// What the pointer is doing now.
#[derive(Clone, Debug, PartialEq)]
pub enum Gesture {
    Idle,
    /// Down, not moved enough to be a drag yet.
    Press {
        at: Point,
        on: Pressed,
        toggle: bool,
        boxing: bool,
    },
    Pan {
        from: Point,
        start: Viewport,
    },
    Drag {
        from: Point,
        origins: Vec<(NodeId, Point)>,
    },
    Connect {
        from: HandleRef,
        to: Point,
        over: Option<HandleRef>,
    },
    Select {
        from: Point,
        to: Point,
        base: Vec<NodeId>,
    },
}

/// The gesture's own drawing, in canvas units.
#[derive(Clone, Debug, PartialEq)]
pub enum Overlay {
    None,
    Connecting { from: HandleRef, to: Point, valid: bool },
    Selecting(Bounds),
}

/// A view glide under way: from one view to another, started at a time.
struct ViewMove {
    from: Viewport,
    to: Viewport,
    started: Instant,
}

/// A scroll, as the canvas reports it.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Scroll {
    /// A mouse wheel's notches, as the platform reports them (positive: turned towards the person).
    Notches(Point),
    /// A trackpad's precise movement, in screen pixels.
    Pixels(Point),
}

/// The flow's interaction state with no GPUI: the graph, the view, the selection and the gesture under way.
pub struct FlowModel<N: 'static> {
    graph: Graph<N>,
    viewport: Viewport,
    moving: Option<ViewMove>,
    selected_nodes: Vec<NodeId>,
    selected_edges: Vec<EdgeId>,
    gesture: Gesture,
    screen: Size,
    fit_on_size: bool,
    snap: Option<f32>,
    animate: bool,
    /// An arrange asked for before every node was measured: done once they are (sizes decide the spacing).
    arranging: Option<Spacing>,
    effects: Vec<Effect>,
}

impl<N: Clone + 'static> FlowModel<N> {
    pub fn new(graph: Graph<N>) -> Self {
        Self {
            graph,
            viewport: Viewport::default(),
            moving: None,
            selected_nodes: Vec::new(),
            selected_edges: Vec::new(),
            gesture: Gesture::Idle,
            screen: size(0., 0.),
            fit_on_size: true,
            snap: None,
            animate: true,
            arranging: None,
            effects: Vec::new(),
        }
    }

    // ---------- configuration ----------

    /// Snaps dragged nodes to a grid of `step` canvas units.
    pub fn with_snap(mut self, step: f32) -> Self {
        self.snap = (step > 0.).then_some(step);
        self
    }

    /// Starts at this view instead of fitting the graph once the canvas has a size.
    pub fn with_viewport(mut self, viewport: Viewport) -> Self {
        self.viewport = viewport;
        self.fit_on_size = false;
        self
    }

    /// View changes (fit, zoom buttons) jump instead of gliding (for reduced motion).
    pub fn with_animation(mut self, on: bool) -> Self {
        self.animate = on;
        self
    }

    /// Takes what the model recorded since the last call, in the order it happened.
    pub fn take_effects(&mut self) -> Vec<Effect> {
        std::mem::take(&mut self.effects)
    }

    // ---------- reading ----------

    pub fn graph(&self) -> &Graph<N> {
        &self.graph
    }

    /// The view now (mid-glide when one is under way).
    pub fn viewport(&self) -> Viewport {
        match &self.moving {
            Some(m) => m.from.lerp(
                &m.to,
                ease(m.started.elapsed().as_secs_f32() / VIEW_ANIMATION.as_secs_f32()),
            ),
            None => self.viewport,
        }
    }

    /// The size the canvas was last given (screen pixels).
    pub fn screen(&self) -> Size {
        self.screen
    }

    pub fn gesture(&self) -> &Gesture {
        &self.gesture
    }

    pub fn selected_nodes(&self) -> &[NodeId] {
        &self.selected_nodes
    }

    pub fn selected_edges(&self) -> &[EdgeId] {
        &self.selected_edges
    }

    pub fn is_selected(&self, id: &NodeId) -> bool {
        self.selected_nodes.contains(id)
    }

    pub fn is_edge_selected(&self, id: &EdgeId) -> bool {
        self.selected_edges.contains(id)
    }

    /// Whether nodes are being dragged now.
    pub fn is_dragging(&self) -> bool {
        matches!(self.gesture, Gesture::Drag { .. })
    }

    /// Whether every node must be drawn this frame (an arrange is waiting for all their sizes).
    pub fn measuring_all(&self) -> bool {
        self.arranging.is_some()
    }

    /// What the canvas draws for the gesture under way: the connection line and the selection box.
    pub fn overlay(&self) -> Overlay {
        match &self.gesture {
            Gesture::Connect { from, to, over } => Overlay::Connecting {
                from: from.clone(),
                to: over.as_ref().map_or(*to, |o| o.at),
                valid: over.is_some(),
            },
            Gesture::Select { from, to, .. } => Overlay::Selecting(rect_between(*from, *to)),
            _ => Overlay::None,
        }
    }

    // ---------- changing ----------

    /// Changes the graph (data, nodes, edges); the selection drops what is gone.
    pub fn update_graph(&mut self, change: impl FnOnce(&mut Graph<N>)) {
        change(&mut self.graph);
        let (nodes, edges) = (self.selected_nodes.len(), self.selected_edges.len());
        self.selected_nodes.retain(|id| self.graph.node(id).is_some());
        self.selected_edges.retain(|id| self.graph.edge(id).is_some());
        if (nodes, edges) != (self.selected_nodes.len(), self.selected_edges.len()) {
            self.emit(FlowEvent::SelectionChanged);
        }
        self.notify();
    }

    /// Replaces the graph, keeping the view and whatever of the selection is still there.
    pub fn set_graph(&mut self, graph: Graph<N>) {
        self.update_graph(|g| *g = graph);
    }

    /// Removes nodes (with their edges) and edges: what the owner agreed to after a [`FlowEvent::DeleteRequested`].
    pub fn remove(&mut self, nodes: &[NodeId], edges: &[EdgeId]) {
        self.update_graph(|g| g.remove(nodes, edges));
    }

    /// Selects exactly these nodes.
    pub fn select(&mut self, nodes: Vec<NodeId>) {
        self.set_selection(nodes, Vec::new());
    }

    pub fn clear_selection(&mut self) {
        self.set_selection(Vec::new(), Vec::new());
    }

    /// Lays the graph out downward by itself (layers along the flow) and fits it in view.
    pub fn arrange(&mut self, spacing: Spacing) {
        if self.graph.nodes().iter().any(|n| !n.has_size()) {
            self.arranging = Some(spacing); // after the first draw measures them
            self.notify();
            return;
        }
        let at = layered(&self.graph, spacing);
        for (id, p) in &at {
            if let Some(n) = self.graph.node_mut(id) {
                n.set_position(*p);
            }
        }
        self.emit(FlowEvent::NodesMoved(at));
        self.fit_view();
    }

    /// Shows the whole graph.
    pub fn fit_view(&mut self) {
        if self.screen.width <= 0. {
            self.fit_on_size = true; // not drawn yet: fit once there is a size
            return;
        }
        if let Some(b) = self.graph.bounds() {
            let to = self.viewport().fitting(b, self.screen, FIT_PADDING);
            self.go_to(to);
        }
    }

    /// Zooms around the middle of the canvas (the zoom buttons).
    pub fn zoom_by(&mut self, factor: f32) {
        let centre = point(self.screen.width / 2., self.screen.height / 2.);
        let to = self.viewport().zoomed_at(centre, factor);
        self.go_to(to);
    }

    /// Moves the view to `to`, gliding unless animation is off.
    pub fn set_viewport(&mut self, to: Viewport) {
        self.go_to(to);
    }

    /// Centres a node in view (keyboard navigation, "show me").
    pub fn reveal(&mut self, id: &NodeId) {
        let Some(r) = self.graph.node(id).map(|n| n.rect()) else {
            return;
        };
        let v = self.viewport();
        let centre = v.to_screen(crate::graph::centre(r));
        let to = v.panned(point(
            self.screen.width / 2. - centre.x,
            self.screen.height / 2. - centre.y,
        ));
        self.go_to(to);
    }

    // ---------- the view's side ----------

    /// The canvas got a size; a pending fit happens now.
    pub fn resized(&mut self, screen: Size) {
        if screen == self.screen {
            return;
        }
        self.screen = screen;
        if self.fit_on_size && screen.width > 0. && self.graph.bounds().is_some() {
            self.fit_on_size = false;
            if let Some(b) = self.graph.bounds() {
                self.viewport = self.viewport.fitting(b, screen, FIT_PADDING);
            }
        }
    }

    /// Node sizes as drawn (canvas units); true when one changed (edges and hit-testing follow next frame).
    pub fn measured(&mut self, sizes: Vec<(NodeId, Size)>) -> bool {
        let mut changed = false;
        for (id, s) in sizes {
            if let Some(n) = self.graph.node_mut(&id) {
                let old = n.rect().size;
                if (old.width - s.width).abs() > 0.5 || (old.height - s.height).abs() > 0.5 {
                    n.set_size(s);
                    changed = true;
                }
            }
        }
        changed
    }

    /// After a draw measured the nodes: an arrange that waited for their sizes runs now.
    pub fn settle(&mut self) {
        if self.graph.nodes().iter().all(|n| n.has_size())
            && let Some(spacing) = self.arranging.take()
        {
            self.fit_on_size = false;
            self.arrange(spacing);
        }
    }

    /// Ends a glide that has run its course; true while one is still under way (draw another frame).
    pub fn tick(&mut self) -> bool {
        if let Some(m) = &self.moving
            && m.started.elapsed() >= VIEW_ANIMATION
        {
            self.viewport = m.to;
            self.moving = None;
        }
        self.moving.is_some()
    }

    /// The secondary button pressed: the owner hears which node is under it, and shows its menu for that node.
    pub fn context_press(&mut self, position: Point) {
        let node = self
            .graph
            .node_at(self.viewport().to_canvas(position))
            .map(|n| n.id().clone());
        self.emit(FlowEvent::ContextRequested { node, at: position });
    }

    pub fn pointer_down(&mut self, p: Pointer) {
        self.moving = None;
        let at = self.viewport().to_canvas(p.position);
        if let Some(h) = self.graph.handle_at(at, self.reach(HANDLE_REACH)) {
            self.gesture = Gesture::Connect {
                from: h,
                to: at,
                over: None,
            };
            self.notify();
            return;
        }
        let add = p.shift || p.secondary;
        if let Some(id) = self.graph.node_at(at).map(|n| n.id().clone()) {
            if p.clicks >= 2 {
                self.select(vec![id.clone()]);
                self.emit(FlowEvent::NodeActivated(id));
                return;
            }
            let was = self.is_selected(&id);
            if !was {
                let nodes = if add {
                    self.selected_nodes.iter().cloned().chain([id.clone()]).collect()
                } else {
                    vec![id.clone()]
                };
                let edges = if add { self.selected_edges.clone() } else { Vec::new() };
                self.set_selection(nodes, edges);
            }
            self.graph.raise(&id);
            self.gesture = Gesture::Press {
                at: p.position,
                on: Pressed::Node(id),
                toggle: add && was,
                boxing: false,
            };
            self.notify();
            return;
        }
        if let Some(id) = self.graph.edge_at(at, self.reach(EDGE_REACH)).map(|e| e.id().clone()) {
            let edges = if add && !self.is_edge_selected(&id) {
                self.selected_edges.iter().cloned().chain([id.clone()]).collect()
            } else if add {
                self.selected_edges.iter().filter(|e| **e != id).cloned().collect()
            } else {
                vec![id.clone()]
            };
            let nodes = if add { self.selected_nodes.clone() } else { Vec::new() };
            self.set_selection(nodes, edges);
            self.gesture = Gesture::Press {
                at: p.position,
                on: Pressed::Edge(id),
                toggle: false,
                boxing: false,
            };
            return;
        }
        self.gesture = Gesture::Press {
            at: p.position,
            on: Pressed::Pane,
            toggle: add,
            boxing: p.shift,
        };
        self.notify();
    }

    pub fn pointer_move(&mut self, position: Point) {
        let v = self.viewport();
        let at = v.to_canvas(position);
        match self.gesture.clone() {
            Gesture::Idle => {}
            Gesture::Press {
                at: from, on, boxing, ..
            } => {
                if (position.x - from.x).hypot(position.y - from.y) < DRAG_SLOP {
                    return;
                }
                self.gesture = match on {
                    Pressed::Node(_) => {
                        let origins: Vec<(NodeId, Point)> = self
                            .selected_nodes
                            .iter()
                            .filter_map(|id| self.graph.node(id))
                            .map(|n| (n.id().clone(), n.position()))
                            .collect();
                        Gesture::Drag {
                            from: v.to_canvas(from),
                            origins,
                        }
                    }
                    Pressed::Edge(_) => Gesture::Idle,
                    Pressed::Pane if boxing => Gesture::Select {
                        from: v.to_canvas(from),
                        to: at,
                        base: self.selected_nodes.clone(),
                    },
                    Pressed::Pane => Gesture::Pan { from, start: v },
                };
                self.pointer_move(position);
            }
            Gesture::Pan { from, start } => {
                let to = start.panned(point(position.x - from.x, position.y - from.y));
                self.set_view_now(to);
            }
            Gesture::Drag { from, origins } => {
                let (dx, dy) = (at.x - from.x, at.y - from.y);
                for (id, o) in &origins {
                    let p = self.snapped(point(o.x + dx, o.y + dy));
                    if let Some(n) = self.graph.node_mut(id) {
                        n.set_position(p);
                    }
                }
                self.notify();
            }
            Gesture::Connect { from, .. } => {
                let over = self.landing(&from, at);
                self.gesture = Gesture::Connect { from, to: at, over };
                self.notify();
            }
            Gesture::Select { from, base, .. } => {
                let mut nodes = base.clone();
                for id in self.graph.nodes_in(rect_between(from, at)) {
                    if !nodes.contains(&id) {
                        nodes.push(id);
                    }
                }
                self.gesture = Gesture::Select { from, to: at, base };
                self.set_selection(nodes, Vec::new());
            }
        }
    }

    pub fn pointer_up(&mut self) {
        match std::mem::replace(&mut self.gesture, Gesture::Idle) {
            Gesture::Press {
                on: Pressed::Node(id),
                toggle: true,
                ..
            } => {
                let nodes = self.selected_nodes.iter().filter(|n| **n != id).cloned().collect();
                self.set_selection(nodes, self.selected_edges.clone());
            }
            Gesture::Press {
                on: Pressed::Pane,
                toggle: false,
                ..
            } => self.clear_selection(),
            Gesture::Drag { origins, .. } => {
                let moved: Vec<(NodeId, Point)> = origins
                    .iter()
                    .filter_map(|(id, o)| {
                        self.graph
                            .node(id)
                            .map(|n| (id.clone(), n.position()))
                            .filter(|(_, p)| p != o)
                    })
                    .collect();
                if !moved.is_empty() {
                    self.emit(FlowEvent::NodesMoved(moved));
                }
            }
            Gesture::Connect {
                from, over: Some(over), ..
            } => {
                if let Some(c) = self.connection(&from, &over) {
                    self.emit(FlowEvent::Connect(c));
                }
            }
            _ => {}
        }
        self.notify();
    }

    /// A scroll: a mouse wheel zooms around the pointer (10% a notch); a trackpad pans, or zooms with Cmd/Ctrl held;
    /// Shift with a wheel pans sideways.
    pub fn wheel(&mut self, at: Point, scroll: Scroll, shift: bool, secondary: bool) {
        let v = self.viewport();
        let to = match scroll {
            Scroll::Notches(n) if shift => v.panned(point(-(n.x + n.y) * WHEEL_PAN, 0.)),
            // The platform reports a wheel turned away from the person as positive (macOS scrollingDeltaY, as maps
            // and design tools read it): away zooms in, towards zooms out.
            Scroll::Notches(n) => v.zoomed_at(at, WHEEL_ZOOM.powf(n.y)),
            Scroll::Pixels(d) if secondary => v.zoomed_at(at, (-d.y * 0.01).exp()),
            Scroll::Pixels(d) => v.panned(d),
        };
        self.set_view_now(to);
    }

    /// A trackpad pinch: zooms around its centre.
    pub fn pinch(&mut self, at: Point, delta: f32) {
        let to = self.viewport().zoomed_at(at, 1. + delta);
        self.set_view_now(to);
    }

    /// A key while the canvas has focus; true when it was the canvas's.
    pub fn key(&mut self, key: &str, shift: bool, secondary: bool) -> bool {
        match key {
            "backspace" | "delete" => {
                let nodes: Vec<NodeId> = self
                    .selected_nodes
                    .iter()
                    .filter(|id| self.graph.node(id).is_some_and(|n| n.is_deletable()))
                    .cloned()
                    .collect();
                let edges = self.selected_edges.clone();
                if nodes.is_empty() && edges.is_empty() {
                    return false;
                }
                self.emit(FlowEvent::DeleteRequested { nodes, edges });
            }
            "escape" => {
                if self.gesture != Gesture::Idle {
                    self.gesture = Gesture::Idle;
                    self.notify();
                } else if self.selected_nodes.is_empty() && self.selected_edges.is_empty() {
                    return false;
                } else {
                    self.clear_selection();
                }
            }
            "a" if secondary => {
                let all = self.graph.nodes().iter().map(|n| n.id().clone()).collect();
                self.set_selection(all, Vec::new());
            }
            "enter" if self.selected_nodes.len() == 1 => {
                self.emit(FlowEvent::NodeActivated(self.selected_nodes[0].clone()));
            }
            "=" | "+" if secondary => self.zoom_by(1.2),
            "-" if secondary => self.zoom_by(1. / 1.2),
            "0" if secondary => self.fit_view(),
            "tab" => self.select_next(shift),
            "left" | "right" | "up" | "down" if !self.selected_nodes.is_empty() => {
                let step = if shift { 10. } else { 1. } * self.snap.unwrap_or(1.).max(1.);
                let (dx, dy) = match key {
                    "left" => (-step, 0.),
                    "right" => (step, 0.),
                    "up" => (0., -step),
                    _ => (0., step),
                };
                let mut moved = Vec::new();
                for id in self.selected_nodes.clone() {
                    if let Some(n) = self.graph.node_mut(&id) {
                        let p = point(n.position().x + dx, n.position().y + dy);
                        n.set_position(p);
                        moved.push((id, p));
                    }
                }
                if moved.is_empty() {
                    return false;
                }
                self.emit(FlowEvent::NodesMoved(moved));
                self.notify();
            }
            _ => return false,
        }
        true
    }

    // ---------- the rest ----------

    /// Records an event for the owner.
    fn emit(&mut self, event: FlowEvent) {
        self.effects.push(Effect::Event(event));
    }

    /// Records that whatever shows the state must draw again.
    fn notify(&mut self) {
        self.effects.push(Effect::Notify);
    }

    /// Moves the view to `to`, gliding unless animation is off.
    fn go_to(&mut self, to: Viewport) {
        let from = self.viewport();
        self.viewport = to;
        self.moving = (self.animate && from != to).then(|| ViewMove {
            from,
            to,
            started: Instant::now(),
        });
        self.notify();
    }

    fn set_view_now(&mut self, to: Viewport) {
        self.moving = None;
        self.viewport = to;
        self.notify();
    }

    fn set_selection(&mut self, nodes: Vec<NodeId>, edges: Vec<EdgeId>) {
        if nodes != self.selected_nodes || edges != self.selected_edges {
            self.selected_nodes = nodes;
            self.selected_edges = edges;
            self.emit(FlowEvent::SelectionChanged);
        }
        self.notify();
    }

    fn reach(&self, screen_px: f32) -> f32 {
        screen_px / self.viewport().zoom()
    }

    /// The handle under a canvas point that a connection being drawn could end on.
    fn landing(&self, from: &HandleRef, at: Point) -> Option<HandleRef> {
        let over = self.graph.handle_at(at, self.reach(HANDLE_REACH))?;
        self.connection(from, &over).map(|_| over)
    }

    /// The connection from one handle to another, source first, when it fits.
    fn connection(&self, a: &HandleRef, b: &HandleRef) -> Option<Connection> {
        let (s, t) = if a.kind == HandleKind::Source { (a, b) } else { (b, a) };
        let c = Connection {
            source: s.node.clone(),
            source_handle: s.handle.clone(),
            target: t.node.clone(),
            target_handle: t.handle.clone(),
        };
        self.graph.can_connect(&c).then_some(c)
    }

    /// Tab: the next node in reading order (top to bottom, then left to right), brought into view.
    fn select_next(&mut self, back: bool) {
        let mut order: Vec<(Point, NodeId)> = self
            .graph
            .nodes()
            .iter()
            .map(|n| (n.position(), n.id().clone()))
            .collect();
        if order.is_empty() {
            return;
        }
        order.sort_by(|a, b| a.0.y.total_cmp(&b.0.y).then(a.0.x.total_cmp(&b.0.x)));
        let now = self
            .selected_nodes
            .last()
            .and_then(|id| order.iter().position(|(_, n)| n == id));
        let next = match (now, back) {
            (None, false) => 0,
            (None, true) => order.len() - 1,
            (Some(i), false) => (i + 1) % order.len(),
            (Some(i), true) => (i + order.len() - 1) % order.len(),
        };
        let id = order[next].1.clone();
        self.select(vec![id.clone()]);
        self.reveal(&id);
    }

    fn snapped(&self, p: Point) -> Point {
        match self.snap {
            Some(s) => point((p.x / s).round() * s, (p.y / s).round() * s),
            None => p,
        }
    }
}

/// An ease-out for view glides: quick start, soft landing.
fn ease(t: f32) -> f32 {
    let t = t.clamp(0., 1.);
    1. - (1. - t).powi(3)
}

#[cfg(test)]
mod tests {
    use super::{Effect, FlowEvent, FlowModel, Pointer, Scroll};
    use crate::{
        geometry::{point, size},
        graph::{Edge, Graph, Handle, Node, Side},
        layout::Spacing,
        viewport::Viewport,
    };

    /// Two nodes at zoom 1 with no pan (screen = canvas), on an 800 × 600 screen.
    fn flow() -> FlowModel<()> {
        let graph = Graph::new(
            vec![
                Node::new("a", point(0., 0.), ())
                    .size(size(100., 40.))
                    .handle(Handle::source("out", Side::Bottom)),
                Node::new("b", point(0., 200.), ())
                    .size(size(100., 40.))
                    .handle(Handle::target("in", Side::Top))
                    .deletable(false),
            ],
            vec![],
        );
        let mut m = FlowModel::new(graph)
            .with_viewport(Viewport::default())
            .with_animation(false);
        m.resized(size(800., 600.));
        m
    }

    fn press(x: f32, y: f32) -> Pointer {
        Pointer {
            position: point(x, y),
            shift: false,
            secondary: false,
            clicks: 1,
        }
    }

    /// The events recorded since the last call (redraws left out).
    fn events(m: &mut FlowModel<()>) -> Vec<FlowEvent> {
        m.take_effects()
            .into_iter()
            .filter_map(|e| match e {
                Effect::Event(e) => Some(e),
                Effect::Notify => None,
            })
            .collect()
    }

    #[test]
    fn dragging_a_node_moves_it_and_reports_the_drop() {
        let mut m = flow();
        m.pointer_down(press(10., 10.));
        m.pointer_move(point(11., 10.)); // within the slop: still a click
        assert!(!m.is_dragging());
        m.pointer_move(point(60., 90.));
        assert!(m.is_dragging());
        m.pointer_up();
        assert_eq!(m.graph().node(&"a".into()).unwrap().position(), point(50., 80.));
        assert_eq!(m.selected_nodes(), &["a".into()]);
        assert!(events(&mut m).contains(&FlowEvent::NodesMoved(vec![("a".into(), point(50., 80.))])));
    }

    #[test]
    fn a_secondary_press_names_the_node_under_it_or_none() {
        let mut m = flow();
        m.context_press(point(10., 10.));
        assert!(events(&mut m).contains(&FlowEvent::ContextRequested {
            node: Some("a".into()),
            at: point(10., 10.)
        }));
        m.context_press(point(400., 400.));
        assert!(events(&mut m).contains(&FlowEvent::ContextRequested {
            node: None,
            at: point(400., 400.)
        }));
    }

    #[test]
    fn a_handle_connects_only_to_one_that_fits() {
        let mut m = flow();
        m.pointer_down(press(50., 40.)); // a's "out"
        m.pointer_move(point(50., 202.)); // near b's "in"
        m.pointer_up();
        let connected: Vec<_> = events(&mut m)
            .into_iter()
            .filter(|e| matches!(e, FlowEvent::Connect(_)))
            .collect();
        assert_eq!(connected.len(), 1);
        let FlowEvent::Connect(c) = &connected[0] else {
            unreachable!()
        };
        assert_eq!((c.source.as_str(), c.target.as_str()), ("a", "b"));

        // Into empty space, nothing.
        m.pointer_down(press(50., 40.));
        m.pointer_move(point(400., 400.));
        m.pointer_up();
        assert!(events(&mut m).iter().all(|e| !matches!(e, FlowEvent::Connect(_))));
    }

    #[test]
    fn the_background_pans_selects_by_box_and_clears() {
        let mut m = flow();
        m.select(vec!["a".into()]);
        m.pointer_down(press(400., 400.));
        m.pointer_up(); // a click on nothing
        assert!(m.selected_nodes().is_empty());

        m.pointer_down(Pointer {
            shift: true,
            ..press(-10., -10.)
        });
        m.pointer_move(point(120., 220.)); // a box over both
        m.pointer_up();
        assert_eq!(m.selected_nodes().len(), 2);

        m.pointer_down(press(400., 400.));
        m.pointer_move(point(450., 380.));
        m.pointer_up();
        assert_eq!(m.viewport().offset(), point(50., -20.));
    }

    #[test]
    fn wheel_pinch_and_keys() {
        let mut m = flow();
        // A trackpad's scroll pans.
        m.wheel(point(0., 0.), Scroll::Pixels(point(0., -30.)), false, false);
        assert_eq!(m.viewport().offset(), point(0., -30.));
        // A mouse wheel zooms around the pointer, 10% a notch.
        let before = m.viewport().to_canvas(point(200., 100.));
        // A notch away from the person (positive) zooms in.
        m.wheel(point(200., 100.), Scroll::Notches(point(0., 1.)), false, false);
        assert!((m.viewport().zoom() - 1.1).abs() < 1e-4);
        let after = m.viewport().to_canvas(point(200., 100.));
        assert!((before.x - after.x).abs() < 1e-3 && (before.y - after.y).abs() < 1e-3);
        m.wheel(point(200., 100.), Scroll::Notches(point(0., -1.)), false, false);
        assert!((m.viewport().zoom() - 1.).abs() < 1e-4);
        // Cmd/Ctrl with a trackpad zooms; Shift with a wheel pans sideways.
        m.wheel(point(200., 100.), Scroll::Pixels(point(0., -20.)), false, true);
        assert!(m.viewport().zoom() > 1.);
        let x = m.viewport().offset().x;
        m.wheel(point(0., 0.), Scroll::Notches(point(0., 1.)), true, false);
        assert!((m.viewport().offset().x - (x - 40.)).abs() < 1e-3);
        m.pinch(point(0., 0.), -0.5);
        assert!(m.viewport().zoom() < 1.);

        m.select(vec!["a".into(), "b".into()]);
        assert!(m.key("backspace", false, false));
        m.key("escape", false, false);
        assert!(m.selected_nodes().is_empty());
        m.key("tab", false, false);
        assert_eq!(m.selected_nodes(), &["a".into()]); // reading order
        m.key("tab", false, false);
        assert_eq!(m.selected_nodes(), &["b".into()]);
        assert!(!m.key("q", false, false)); // not the canvas's

        // b isn't deletable: only a is asked for.
        assert!(events(&mut m).contains(&FlowEvent::DeleteRequested {
            nodes: vec!["a".into()],
            edges: vec![],
        }));
    }

    #[test]
    fn an_arrange_waits_for_the_nodes_sizes() {
        let graph: Graph<()> = Graph::new(
            vec![
                Node::new("x", point(500., 500.), ()),
                Node::new("y", point(500., 500.), ()),
            ],
            vec![Edge::new("e", "x", "y")],
        );
        let mut m = FlowModel::new(graph);
        m.arrange(Spacing::default());
        assert!(m.measuring_all());
        assert_eq!(m.graph().node(&"y".into()).unwrap().position(), point(500., 500.)); // not yet
        m.measured(vec![("x".into(), size(200., 50.)), ("y".into(), size(200., 50.))]);
        m.settle();
        assert!(!m.measuring_all());
        assert_eq!(m.graph().node(&"x".into()).unwrap().position(), point(-100., 0.));
        assert_eq!(m.graph().node(&"y".into()).unwrap().position(), point(-100., 114.));
    }
}
