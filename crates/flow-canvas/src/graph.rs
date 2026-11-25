//! The graph a canvas shows: nodes (each carrying the app's data `N`), the handles edges attach to, and edges.
//! Positions and sizes are in canvas units. Everything here is plain data with no GPUI context, so it is tested alone;
//! the canvas reads it to draw and hit-test.

use std::{fmt, sync::Arc};

use crate::{
    geometry::{Bounds, Point, Size, point, size},
    path::{EdgeKind, EdgePath},
};

/// A string that clones cheaply: the ids and labels the graph carries. Made from a `&str` or a `String`.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Text(Arc<str>);

impl Text {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl From<&str> for Text {
    fn from(s: &str) -> Self {
        Self(s.into())
    }
}

impl From<String> for Text {
    fn from(s: String) -> Self {
        Self(s.into())
    }
}

impl AsRef<str> for Text {
    fn as_ref(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for Text {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// A node's identity, stable across frames (the app's own id).
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct NodeId(Text);

impl NodeId {
    pub fn new(id: impl Into<Text>) -> Self {
        Self(id.into())
    }

    pub fn as_str(&self) -> &str {
        self.0.as_str()
    }
}

impl<T: Into<Text>> From<T> for NodeId {
    fn from(id: T) -> Self {
        Self::new(id)
    }
}

/// An edge's identity.
#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct EdgeId(Text);

impl EdgeId {
    pub fn new(id: impl Into<Text>) -> Self {
        Self(id.into())
    }

    pub fn as_str(&self) -> &str {
        self.0.as_str()
    }
}

impl<T: Into<Text>> From<T> for EdgeId {
    fn from(id: T) -> Self {
        Self::new(id)
    }
}

/// The side of a node a handle sits on (and the direction its edges leave in).
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}

impl Side {
    /// The outward direction, as a unit step.
    pub fn normal(self) -> Point {
        match self {
            Self::Top => point(0., -1.),
            Self::Right => point(1., 0.),
            Self::Bottom => point(0., 1.),
            Self::Left => point(-1., 0.),
        }
    }
}

/// Whether edges leave from a handle or arrive at it.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum HandleKind {
    Source,
    Target,
}

/// A point on a node's edge where connections attach.
#[derive(Clone, Debug, PartialEq)]
pub struct Handle {
    id: Text,
    side: Side,
    kind: HandleKind,
    /// Where along its side, 0–1; None spreads the side's handles evenly.
    at: Option<f32>,
}

impl Handle {
    /// Edges leave from it.
    pub fn source(id: impl Into<Text>, side: Side) -> Self {
        Self {
            id: id.into(),
            side,
            kind: HandleKind::Source,
            at: None,
        }
    }

    /// Edges arrive at it.
    pub fn target(id: impl Into<Text>, side: Side) -> Self {
        Self {
            id: id.into(),
            side,
            kind: HandleKind::Target,
            at: None,
        }
    }

    /// Placed at `at` (0–1) along its side instead of spread with the others.
    pub fn at(mut self, at: f32) -> Self {
        self.at = Some(at.clamp(0., 1.));
        self
    }

    pub fn id(&self) -> &Text {
        &self.id
    }
}

/// The size a node is taken to have before it is first drawn (and measured).
pub const DEFAULT_NODE_SIZE: Size = Size {
    width: 160.,
    height: 48.,
};

/// A node: where it is, what it carries, how it can be handled.
#[derive(Clone, Debug)]
pub struct Node<N> {
    id: NodeId,
    position: Point,
    size: Option<Size>,
    data: N,
    handles: Vec<Handle>,
    deletable: bool,
}

impl<N> Node<N> {
    pub fn new(id: impl Into<NodeId>, position: Point, data: N) -> Self {
        Self {
            id: id.into(),
            position,
            size: None,
            data,
            handles: Vec::new(),
            deletable: true,
        }
    }

    /// Adds a handle.
    pub fn handle(mut self, handle: Handle) -> Self {
        self.handles.push(handle);
        self
    }

    /// Its size before it is drawn (afterwards the drawn size counts).
    pub fn size(mut self, size: Size) -> Self {
        self.size = Some(size);
        self
    }

    /// Whether Delete asks to remove it (the app still decides).
    pub fn deletable(mut self, on: bool) -> Self {
        self.deletable = on;
        self
    }

    pub fn id(&self) -> &NodeId {
        &self.id
    }

    pub fn position(&self) -> Point {
        self.position
    }

    pub fn data(&self) -> &N {
        &self.data
    }

    pub fn handles(&self) -> &[Handle] {
        &self.handles
    }

    pub fn is_deletable(&self) -> bool {
        self.deletable
    }

    /// Whether its size is known (given, or measured once drawn).
    pub fn has_size(&self) -> bool {
        self.size.is_some()
    }

    pub(crate) fn set_position(&mut self, p: Point) {
        self.position = p;
    }

    pub(crate) fn set_size(&mut self, s: Size) {
        self.size = Some(s);
    }

    /// Its rectangle on the canvas (the default size until drawn).
    pub fn rect(&self) -> Bounds {
        Bounds::new(self.position, self.size.unwrap_or(DEFAULT_NODE_SIZE))
    }

    /// Where a handle sits on the canvas: on its side, spread evenly with that side's other handles unless placed.
    pub fn handle_point(&self, handle: &Handle) -> Point {
        let r = self.rect();
        let same: Vec<&Handle> = self.handles.iter().filter(|h| h.side == handle.side).collect();
        let index = same.iter().position(|h| h.id == handle.id).unwrap_or(0);
        let at = handle.at.unwrap_or((index as f32 + 1.) / (same.len() as f32 + 1.));
        let (x, y, w, h) = (r.origin.x, r.origin.y, r.size.width, r.size.height);
        match handle.side {
            Side::Top => point(x + w * at, y),
            Side::Bottom => point(x + w * at, y + h),
            Side::Left => point(x, y + h * at),
            Side::Right => point(x + w, y + h * at),
        }
    }
}

/// An edge between two nodes, from a source handle to a target handle (None: the node's first fitting handle, or the
/// middle of the facing side when it has none).
#[derive(Clone, Debug)]
pub struct Edge {
    id: EdgeId,
    source: NodeId,
    source_handle: Option<Text>,
    target: NodeId,
    target_handle: Option<Text>,
    kind: EdgeKind,
    label: Option<Text>,
}

impl Edge {
    pub fn new(id: impl Into<EdgeId>, source: impl Into<NodeId>, target: impl Into<NodeId>) -> Self {
        Self {
            id: id.into(),
            source: source.into(),
            source_handle: None,
            target: target.into(),
            target_handle: None,
            kind: EdgeKind::Bezier,
            label: None,
        }
    }

    pub fn source_handle(mut self, handle: impl Into<Text>) -> Self {
        self.source_handle = Some(handle.into());
        self
    }

    pub fn target_handle(mut self, handle: impl Into<Text>) -> Self {
        self.target_handle = Some(handle.into());
        self
    }

    pub fn kind(mut self, kind: EdgeKind) -> Self {
        self.kind = kind;
        self
    }

    pub fn label(mut self, label: impl Into<Text>) -> Self {
        self.label = Some(label.into());
        self
    }

    pub fn id(&self) -> &EdgeId {
        &self.id
    }

    pub fn source(&self) -> &NodeId {
        &self.source
    }

    pub fn target(&self) -> &NodeId {
        &self.target
    }

    pub fn source_handle_id(&self) -> Option<&Text> {
        self.source_handle.as_ref()
    }

    pub fn label_text(&self) -> Option<&Text> {
        self.label.as_ref()
    }
}

/// A handle on a node, as the canvas finds it under the pointer.
#[derive(Clone, Debug, PartialEq)]
pub struct HandleRef {
    pub node: NodeId,
    pub handle: Text,
    pub side: Side,
    pub kind: HandleKind,
    pub at: Point,
}

/// A connection the person drew, source to target (the app decides whether it becomes an edge).
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct Connection {
    pub source: NodeId,
    pub source_handle: Text,
    pub target: NodeId,
    pub target_handle: Text,
}

/// Nodes and edges, in drawing order (later nodes on top).
#[derive(Clone, Debug)]
pub struct Graph<N> {
    nodes: Vec<Node<N>>,
    edges: Vec<Edge>,
}

impl<N> Default for Graph<N> {
    fn default() -> Self {
        Self {
            nodes: Vec::new(),
            edges: Vec::new(),
        }
    }
}

impl<N> Graph<N> {
    pub fn new(nodes: Vec<Node<N>>, edges: Vec<Edge>) -> Self {
        Self { nodes, edges }
    }

    pub fn nodes(&self) -> &[Node<N>] {
        &self.nodes
    }

    pub fn edges(&self) -> &[Edge] {
        &self.edges
    }

    pub fn node(&self, id: &NodeId) -> Option<&Node<N>> {
        self.nodes.iter().find(|n| &n.id == id)
    }

    pub fn node_mut(&mut self, id: &NodeId) -> Option<&mut Node<N>> {
        self.nodes.iter_mut().find(|n| &n.id == id)
    }

    pub fn edge(&self, id: &EdgeId) -> Option<&Edge> {
        self.edges.iter().find(|e| &e.id == id)
    }

    /// Adds an edge (replacing one with the same id).
    pub fn add_edge(&mut self, edge: Edge) {
        self.edges.retain(|e| e.id != edge.id);
        self.edges.push(edge);
    }

    /// Removes nodes, their edges with them, and edges.
    pub fn remove(&mut self, nodes: &[NodeId], edges: &[EdgeId]) {
        self.nodes.retain(|n| !nodes.contains(&n.id));
        self.edges
            .retain(|e| !edges.contains(&e.id) && !nodes.contains(&e.source) && !nodes.contains(&e.target));
    }

    /// Brings a node to the top of the drawing order (it is being dragged or was picked).
    pub fn raise(&mut self, id: &NodeId) {
        if let Some(i) = self.nodes.iter().position(|n| &n.id == id) {
            let node = self.nodes.remove(i);
            self.nodes.push(node);
        }
    }

    /// The rectangle every node fits in (None for an empty graph).
    pub fn bounds(&self) -> Option<Bounds> {
        let mut rects = self.nodes.iter().map(Node::rect);
        let first = rects.next()?;
        Some(rects.fold(first, union))
    }

    /// The topmost node under a canvas point.
    pub fn node_at(&self, p: Point) -> Option<&Node<N>> {
        self.nodes.iter().rev().find(|n| contains(n.rect(), p))
    }

    /// The handle within `radius` canvas units of a point, on the topmost node that has one there.
    pub fn handle_at(&self, p: Point, radius: f32) -> Option<HandleRef> {
        self.nodes.iter().rev().find_map(|n| {
            n.handles
                .iter()
                .map(|h| (h, n.handle_point(h)))
                .find(|(_, at)| distance(*at, p) <= radius)
                .map(|(h, at)| HandleRef {
                    node: n.id.clone(),
                    handle: h.id.clone(),
                    side: h.side,
                    kind: h.kind,
                    at,
                })
        })
    }

    /// The nodes a canvas rectangle touches.
    pub fn nodes_in(&self, area: Bounds) -> Vec<NodeId> {
        self.nodes
            .iter()
            .filter(|n| intersects(n.rect(), area))
            .map(|n| n.id.clone())
            .collect()
    }

    /// Where an edge starts and ends, and the sides it leaves and arrives from.
    pub fn endpoints(&self, edge: &Edge) -> Option<(Point, Side, Point, Side)> {
        let s = self.node(&edge.source)?;
        let t = self.node(&edge.target)?;
        let (sp, ss) = anchor(s, edge.source_handle.as_ref(), HandleKind::Source, t.rect());
        let (tp, ts) = anchor(t, edge.target_handle.as_ref(), HandleKind::Target, s.rect());
        Some((sp, ss, tp, ts))
    }

    /// An edge's drawn path (canvas units).
    pub fn edge_path(&self, edge: &Edge) -> Option<EdgePath> {
        let (sp, ss, tp, ts) = self.endpoints(edge)?;
        Some(EdgePath::new(edge.kind, sp, ss, tp, ts))
    }

    /// The topmost edge within `tolerance` canvas units of a point.
    pub fn edge_at(&self, p: Point, tolerance: f32) -> Option<&Edge> {
        self.edges
            .iter()
            .rev()
            .find(|e| self.edge_path(e).is_some_and(|path| path.distance_to(p) <= tolerance))
    }

    /// Whether a connection could be made: a source handle to a target handle on another node, and no such edge yet.
    pub fn can_connect(&self, c: &Connection) -> bool {
        let fits = |id: &NodeId, handle: &Text, want: HandleKind| {
            self.node(id)
                .is_some_and(|n| n.handles.iter().any(|h| &h.id == handle && h.kind == want))
        };
        c.source != c.target
            && fits(&c.source, &c.source_handle, HandleKind::Source)
            && fits(&c.target, &c.target_handle, HandleKind::Target)
            && !self.edges.iter().any(|e| {
                e.source == c.source
                    && e.target == c.target
                    && e.source_handle.as_ref() == Some(&c.source_handle)
                    && e.target_handle.as_ref() == Some(&c.target_handle)
            })
    }
}

/// Where an edge attaches to a node: the named handle, else its first handle of the right kind, else the middle of the
/// side facing the other node.
fn anchor<N>(n: &Node<N>, handle: Option<&Text>, want: HandleKind, other: Bounds) -> (Point, Side) {
    let named = handle.and_then(|id| n.handles.iter().find(|h| &h.id == id));
    let fitting = || n.handles.iter().find(|h| h.kind == want);
    if let Some(h) = named.or_else(fitting) {
        return (n.handle_point(h), h.side);
    }
    let r = n.rect();
    let (c, o) = (centre(r), centre(other));
    let (dx, dy) = (o.x - c.x, o.y - c.y);
    let side = if dx.abs() > dy.abs() {
        if dx > 0. { Side::Right } else { Side::Left }
    } else if dy > 0. {
        Side::Bottom
    } else {
        Side::Top
    };
    let at = match side {
        Side::Top => point(c.x, r.origin.y),
        Side::Bottom => point(c.x, r.origin.y + r.size.height),
        Side::Left => point(r.origin.x, c.y),
        Side::Right => point(r.origin.x + r.size.width, c.y),
    };
    (at, side)
}

pub(crate) fn centre(r: Bounds) -> Point {
    point(r.origin.x + r.size.width / 2., r.origin.y + r.size.height / 2.)
}

pub(crate) fn contains(r: Bounds, p: Point) -> bool {
    p.x >= r.origin.x && p.x <= r.origin.x + r.size.width && p.y >= r.origin.y && p.y <= r.origin.y + r.size.height
}

pub(crate) fn intersects(a: Bounds, b: Bounds) -> bool {
    a.origin.x <= b.origin.x + b.size.width
        && b.origin.x <= a.origin.x + a.size.width
        && a.origin.y <= b.origin.y + b.size.height
        && b.origin.y <= a.origin.y + a.size.height
}

pub(crate) fn union(a: Bounds, b: Bounds) -> Bounds {
    let x0 = a.origin.x.min(b.origin.x);
    let y0 = a.origin.y.min(b.origin.y);
    let x1 = (a.origin.x + a.size.width).max(b.origin.x + b.size.width);
    let y1 = (a.origin.y + a.size.height).max(b.origin.y + b.size.height);
    Bounds::new(point(x0, y0), size(x1 - x0, y1 - y0))
}

/// The rectangle two corners span, in any order.
pub(crate) fn rect_between(a: Point, b: Point) -> Bounds {
    Bounds::new(
        point(a.x.min(b.x), a.y.min(b.y)),
        size((a.x - b.x).abs(), (a.y - b.y).abs()),
    )
}

pub(crate) fn distance(a: Point, b: Point) -> f32 {
    ((a.x - b.x).powi(2) + (a.y - b.y).powi(2)).sqrt()
}

#[cfg(test)]
mod tests {
    use crate::geometry::{Bounds, point, size};

    use super::*;

    fn graph() -> Graph<&'static str> {
        Graph::new(
            vec![
                Node::new("a", point(0., 0.), "A")
                    .size(size(100., 40.))
                    .handle(Handle::source("out", Side::Bottom)),
                Node::new("b", point(0., 120.), "B")
                    .size(size(100., 40.))
                    .handle(Handle::target("in", Side::Top))
                    .handle(Handle::source("yes", Side::Bottom))
                    .handle(Handle::source("no", Side::Bottom)),
            ],
            vec![Edge::new("e1", "a", "b")],
        )
    }

    #[test]
    fn handles_spread_along_their_side() {
        let g = graph();
        let b = g.node(&"b".into()).unwrap();
        let yes = b.handle_point(&b.handles()[1]);
        let no = b.handle_point(&b.handles()[2]);
        assert!((yes.x - 100. / 3.).abs() < 1e-3 && (no.x - 200. / 3.).abs() < 1e-3);
        assert_eq!((yes.y, no.y), (160., 160.));
        assert_eq!(b.handle_point(&b.handles()[0]), point(50., 120.));
    }

    #[test]
    fn edges_attach_to_their_handles_or_the_facing_side() {
        let g = graph();
        let (s, ss, t, ts) = g.endpoints(&g.edges()[0]).unwrap();
        assert_eq!(
            (s, ss, t, ts),
            (point(50., 40.), Side::Bottom, point(50., 120.), Side::Top)
        );
        let bare: Graph<()> = Graph::new(
            vec![Node::new("x", point(0., 0.), ()), Node::new("y", point(400., 0.), ())],
            vec![Edge::new("e", "x", "y")],
        );
        let (_, ss, _, ts) = bare.endpoints(&bare.edges()[0]).unwrap();
        assert_eq!((ss, ts), (Side::Right, Side::Left));
    }

    #[test]
    fn hit_testing_finds_the_topmost_thing() {
        let mut g = graph();
        assert_eq!(g.node_at(point(10., 10.)).map(|n| n.id().as_str()), Some("a"));
        assert!(g.node_at(point(10., 80.)).is_none());
        let h = g.handle_at(point(52., 42.), 6.).unwrap();
        assert_eq!(
            (h.node.as_str(), h.handle.as_ref(), h.kind),
            ("a", "out", HandleKind::Source)
        );
        assert!(g.edge_at(point(50., 80.), 4.).is_some());
        assert!(g.edge_at(point(90., 80.), 4.).is_none());
        assert_eq!(
            g.nodes_in(Bounds::new(point(-5., 100.), size(20., 30.))),
            vec![NodeId::new("b")]
        );
        g.nodes.push(Node::new("c", point(5., 5.), "C"));
        assert_eq!(g.node_at(point(10., 10.)).map(|n| n.id().as_str()), Some("c")); // drawn last, on top
        g.raise(&"a".into());
        assert_eq!(g.node_at(point(10., 10.)).map(|n| n.id().as_str()), Some("a"));
    }

    #[test]
    fn connections_go_source_to_target_once() {
        let g = graph();
        let c = |s: &str, sh: &str, t: &str, th: &str| Connection {
            source: s.into(),
            source_handle: sh.to_string().into(),
            target: t.into(),
            target_handle: th.to_string().into(),
        };
        assert!(g.can_connect(&c("a", "out", "b", "in")));
        assert!(!g.can_connect(&c("b", "in", "a", "out"))); // wrong way
        assert!(!g.can_connect(&c("b", "yes", "b", "in"))); // to itself
        let mut g2 = g.clone();
        g2.add_edge(Edge::new("e2", "a", "b").source_handle("out").target_handle("in"));
        assert!(!g2.can_connect(&c("a", "out", "b", "in"))); // already there
    }

    #[test]
    fn removing_a_node_takes_its_edges() {
        let mut g = graph();
        g.remove(&["a".into()], &[]);
        assert_eq!(g.nodes().len(), 1);
        assert!(g.edges().is_empty());
        assert_eq!(g.bounds(), Some(Bounds::new(point(0., 120.), size(100., 40.))));
    }
}
