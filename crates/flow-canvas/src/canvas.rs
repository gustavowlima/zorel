//! The canvas: draws the backdrop, the edges, the app's nodes (scaled with the zoom), their handles, the connection being
//! drawn and the selection box, and turns pointer, wheel, pinch and keys into [`FlowState`] changes.
//!
//! Nodes are the app's own elements, laid out at the zoom's rem size: a node sized in `rems` scales with the view (one
//! sized in `px` keeps its size; read [`NodeView::zoom`] to scale it). A press inside a node that should stay there (a
//! text field, a slider) stops propagation on mouse-down, and the canvas leaves it alone.
//!
//! Geometry: the bare `Point`, `Size`, `Bounds`, `point` and `size` are the crate's own (f32, canvas or screen units);
//! GPUI's are written `gpui_kit::…` and take `Pixels`.

use std::rc::Rc;

use gpui_kit::{
    AnyElement, App, AvailableSpace, BorderStyle, ContentMask, CursorStyle, DispatchPhase, Element, ElementId, Entity,
    GlobalElementId, Hitbox, HitboxBehavior, InspectorElementId, InteractiveElement, IntoElement, KeyDownEvent,
    LayoutId, MouseButton, MouseDownEvent, MouseMoveEvent, MouseUpEvent, ParentElement, PathBuilder, PinchEvent,
    Pixels, RenderOnce, ScrollDelta, ScrollEvent, SharedString, Style, Styled, ViewElement, Window, div, fill, px,
    quad, relative, rems,
};

use crate::{
    geometry::{Bounds, Point, Size, point, size},
    graph::{Graph, HandleRef, Node, NodeId, intersects},
    model::{Gesture, Overlay, Pointer, Scroll},
    path::{EdgeKind, EdgePath},
    state::FlowState,
    style::FlowStyle,
    viewport::Viewport,
};

/// How round a step route's corners are (canvas units): the radius of the curve through each corner.
const STEP_RADIUS: f32 = 8.;

/// What a node is drawn as now.
#[derive(Clone, Copy, Debug, PartialEq)]
#[non_exhaustive]
pub struct NodeView {
    pub selected: bool,
    /// It is among the nodes being dragged.
    pub dragging: bool,
    /// Screen pixels per canvas unit (for anything sized in px rather than rems).
    pub zoom: f32,
}

type RenderNode<N> = Rc<dyn Fn(&Node<N>, NodeView, &mut Window, &mut App) -> AnyElement>;

/// A graph canvas over a [`FlowState`]; `render` draws one node.
pub struct FlowCanvas<N: 'static> {
    id: ElementId,
    state: Entity<FlowState<N>>,
    render: RenderNode<N>,
    style: FlowStyle,
}

impl<N: Clone + 'static> FlowCanvas<N> {
    pub fn new(
        id: impl Into<ElementId>,
        state: &Entity<FlowState<N>>,
        render: impl Fn(&Node<N>, NodeView, &mut Window, &mut App) -> AnyElement + 'static,
    ) -> Self {
        Self {
            id: id.into(),
            state: state.clone(),
            render: Rc::new(render),
            style: FlowStyle::default(),
        }
    }

    /// The app's colours and measures.
    pub fn style(mut self, style: FlowStyle) -> Self {
        self.style = style;
        self
    }
}

impl<N: Clone + 'static> IntoElement for FlowCanvas<N> {
    type Element = ViewElement<Self>;

    fn into_element(self) -> Self::Element {
        ViewElement::new(self)
    }
}

impl<N: Clone + 'static> RenderOnce for FlowCanvas<N> {
    fn render(self, _: &mut Window, cx: &mut App) -> impl IntoElement {
        let focus = self.state.read(cx).focus_handle().clone();
        let (keys, state) = (focus.clone(), self.state.clone());
        div()
            .id(self.id)
            .size_full()
            .track_focus(&focus)
            .on_key_down(move |e: &KeyDownEvent, window, cx| {
                // Only the canvas's own focus: a field inside a node keeps Backspace and the arrows.
                if !keys.is_focused(window) {
                    return;
                }
                let k = &e.keystroke;
                let secondary = k.modifiers.secondary(cx);
                if state.update(cx, |s, cx| s.key(&k.key, k.modifiers.shift, secondary, cx)) {
                    cx.stop_propagation();
                }
            })
            .child(Surface {
                state: self.state,
                render: self.render,
                style: self.style,
            })
    }
}

/// The drawing itself (a custom element: nodes are laid out at the zoom's scale during prepaint).
struct Surface<N: 'static> {
    state: Entity<FlowState<N>>,
    render: RenderNode<N>,
    style: FlowStyle,
}

impl<N: Clone + 'static> IntoElement for Surface<N> {
    type Element = Self;

    fn into_element(self) -> Self {
        self
    }
}

struct Edge {
    path: EdgePath,
    selected: bool,
}

struct Prepainted {
    hitbox: Hitbox,
    viewport: Viewport,
    edges: Vec<Edge>,
    labels: Vec<AnyElement>,
    nodes: Vec<AnyElement>,
    handles: Vec<(Point, bool)>,
    overlay: Overlay,
    gesture: Gesture,
    rem: Pixels,
    redraw: bool,
}

impl<N: Clone + 'static> Element for Surface<N> {
    type RequestLayoutState = ();
    type PrepaintState = Prepainted;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, ()) {
        let mut style = Style::default();
        style.size.width = relative(1.).into();
        style.size.height = relative(1.).into();
        (window.request_layout(style, [], cx), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: gpui_kit::Bounds<Pixels>,
        _: &mut (),
        window: &mut Window,
        cx: &mut App,
    ) -> Prepainted {
        let screen = size(f32::from(bounds.size.width), f32::from(bounds.size.height));
        let gliding = self.state.update(cx, |s, cx| {
            s.resized(screen, cx);
            s.tick()
        });
        // The canvas's own hitbox first: nodes' interactive parts, inserted after, sit on top of it.
        let hitbox = window.insert_hitbox(bounds, HitboxBehavior::Normal);
        let (mut graph, viewport, overlay, gesture, selected, selected_edges, all) = {
            let s = self.state.read(cx);
            (
                s.graph().clone(),
                s.viewport(),
                s.overlay(),
                s.gesture().clone(),
                s.selected_nodes().to_vec(),
                s.selected_edges().to_vec(),
                s.measuring_all(),
            )
        };
        let zoom = viewport.zoom();
        let rem = window.rem_size() * zoom;
        let dragging: Vec<NodeId> = match &gesture {
            Gesture::Drag { origins, .. } => origins.iter().map(|(id, _)| id.clone()).collect(),
            _ => Vec::new(),
        };
        // What can be seen, with a margin so a node sliding in is drawn before it shows.
        let seen = viewport.visible(screen);
        let margin = 200. / zoom;
        let seen = Bounds::new(
            point(seen.origin.x - margin, seen.origin.y - margin),
            size(seen.size.width + 2. * margin, seen.size.height + 2. * margin),
        );
        let to_px = |p: Point| bounds.origin + gpui_kit::point(px(p.x), px(p.y));

        let mut nodes = Vec::new();
        let mut sizes = Vec::new();
        let mut visible: Vec<NodeId> = Vec::new();
        for n in graph.nodes() {
            if !all && !intersects(n.rect(), seen) {
                continue;
            }
            let view = NodeView {
                selected: selected.contains(n.id()),
                dragging: dragging.contains(n.id()),
                zoom,
            };
            let mut el = (self.render)(n, view, window, cx);
            let origin = to_px(viewport.to_screen(n.position()));
            window.with_rem_size(Some(rem), |window| {
                let drawn = el.layout_as_root(
                    gpui_kit::Size {
                        width: AvailableSpace::MinContent,
                        height: AvailableSpace::MinContent,
                    },
                    window,
                    cx,
                );
                sizes.push((
                    n.id().clone(),
                    size(f32::from(drawn.width) / zoom, f32::from(drawn.height) / zoom),
                ));
                el.prepaint_at(origin, window, cx);
            });
            nodes.push(el);
            visible.push(n.id().clone());
        }
        let resized = self.state.update(cx, |s, cx| {
            let changed = s.measured(sizes.clone());
            s.settle(cx);
            changed
        });
        apply_sizes(&mut graph, &sizes);

        let mut edges = Vec::new();
        let mut labels = Vec::new();
        for e in graph.edges() {
            let Some(path) = graph.edge_path(e) else { continue };
            if let Some(text) = e.label_text() {
                let mut label = self.label(SharedString::from(text.as_str()));
                let at = viewport.to_screen(path.midpoint());
                window.with_rem_size(Some(rem), |window| {
                    let s = label.layout_as_root(
                        gpui_kit::Size {
                            width: AvailableSpace::MinContent,
                            height: AvailableSpace::MinContent,
                        },
                        window,
                        cx,
                    );
                    let origin = to_px(at) - gpui_kit::point(s.width / 2., s.height / 2.);
                    label.prepaint_at(origin, window, cx);
                });
                labels.push(label);
            }
            edges.push(Edge {
                path,
                selected: selected_edges.contains(e.id()),
            });
        }

        let landing = match &overlay {
            Overlay::Connecting { to, valid: true, .. } => Some(*to),
            _ => None,
        };
        let handles = graph
            .nodes()
            .iter()
            .filter(|n| visible.contains(n.id()))
            .flat_map(|n| n.handles().iter().map(|h| n.handle_point(h)).collect::<Vec<_>>())
            .map(|p| (p, landing == Some(p)))
            .collect();

        Prepainted {
            hitbox,
            viewport,
            edges,
            labels,
            nodes,
            handles,
            overlay,
            gesture,
            rem,
            redraw: gliding || resized,
        }
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: gpui_kit::Bounds<Pixels>,
        _: &mut (),
        p: &mut Prepainted,
        window: &mut Window,
        cx: &mut App,
    ) {
        let style = self.style.clone();
        let v = p.viewport;
        let zoom = v.zoom();
        let to_px = |c: Point| {
            let s = v.to_screen(c);
            bounds.origin + gpui_kit::point(px(s.x), px(s.y))
        };
        // Pointer input first, so a node's own mouse-down (painted after) can stop propagation to keep a press.
        self.listen(&p.hitbox, bounds, window);
        window.set_cursor_style(
            cursor(&p.gesture, &p.hitbox, window, &self.state, bounds, cx),
            &p.hitbox,
        );

        window.with_content_mask(Some(ContentMask { bounds }), |window| {
            window.paint_quad(fill(bounds, style.background));
            paint_backdrop(&style, v, bounds, window);

            let width = px((style.edge_width * zoom).max(1.));
            for e in &p.edges {
                let color = if e.selected { style.edge_selected } else { style.edge };
                if let Some(path) = stroke(&e.path, &to_px, width, STEP_RADIUS * zoom) {
                    window.paint_path(path, color);
                }
            }
            window.with_rem_size(Some(p.rem), |window| {
                for label in &mut p.labels {
                    label.paint(window, cx);
                }
            });
            if let Overlay::Connecting { from, to, valid } = &p.overlay {
                let color = if *valid {
                    style.connection_valid
                } else {
                    style.connection
                };
                let line = connection_path(from, *to);
                if let Some(path) = stroke(&line, &to_px, width, 0.) {
                    window.paint_path(path, color);
                }
            }
            window.with_rem_size(Some(p.rem), |window| {
                for node in &mut p.nodes {
                    node.paint(window, cx);
                }
            });
            let r = px(style.handle_radius * zoom.max(0.6));
            for (at, lit) in &p.handles {
                let c = to_px(*at);
                window.paint_quad(quad(
                    gpui_kit::Bounds::new(c - gpui_kit::point(r, r), gpui_kit::size(r * 2., r * 2.)),
                    r,
                    if *lit { style.connection_valid } else { style.handle },
                    px(1.),
                    if *lit {
                        style.connection_valid
                    } else {
                        style.handle_border
                    },
                    BorderStyle::Solid,
                ));
            }
            if let Overlay::Selecting(area) = &p.overlay {
                let s = v.rect_to_screen(*area);
                window.paint_quad(quad(
                    gpui_kit::Bounds::new(
                        to_px_screen(bounds, s.origin),
                        gpui_kit::size(px(s.size.width), px(s.size.height)),
                    ),
                    px(2.),
                    style.selection_fill,
                    px(1.),
                    style.selection_border,
                    BorderStyle::Solid,
                ));
            }
        });
        if p.redraw {
            window.request_animation_frame();
        }
    }
}

impl<N: Clone + 'static> Surface<N> {
    /// An edge's label: a small pill at its middle.
    fn label(&self, text: SharedString) -> AnyElement {
        div()
            .px(rems(0.375))
            .py(rems(0.125))
            .rounded(rems(0.375))
            .bg(self.style.label_background)
            .text_color(self.style.label_text)
            .text_size(rems(0.75))
            .child(text)
            .into_any_element()
    }

    /// Mouse, wheel and pinch on the canvas, into the state; the view that drew the canvas redraws.
    fn listen(&self, hitbox: &Hitbox, bounds: gpui_kit::Bounds<Pixels>, window: &mut Window) {
        let view = window.current_view();
        let local =
            move |p: gpui_kit::Point<Pixels>| point(f32::from(p.x - bounds.origin.x), f32::from(p.y - bounds.origin.y));

        let (state, hit) = (self.state.clone(), hitbox.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Left || !hit.is_hovered(window) {
                return;
            }
            let focus = state.read(cx).focus_handle().clone();
            focus.focus(window, cx);
            let pointer = Pointer {
                position: local(e.position),
                shift: e.modifiers.shift,
                secondary: e.modifiers.secondary(cx),
                clicks: e.click_count,
            };
            state.update(cx, |s, cx| s.pointer_down(pointer, cx));
            cx.notify(view);
        });

        let (state, hit) = (self.state.clone(), hitbox.clone());
        window.on_mouse_event(move |e: &MouseDownEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || e.button != MouseButton::Right || !hit.is_hovered(window) {
                return;
            }
            state.update(cx, |s, cx| s.context_press(local(e.position), cx));
            cx.notify(view);
        });

        let state = self.state.clone();
        window.on_mouse_event(move |e: &MouseMoveEvent, phase, _, cx| {
            if phase != DispatchPhase::Bubble || state.read(cx).gesture() == &Gesture::Idle {
                return;
            }
            state.update(cx, |s, cx| s.pointer_move(local(e.position), cx));
            cx.notify(view);
        });

        let state = self.state.clone();
        window.on_mouse_event(move |e: &MouseUpEvent, phase, _, cx| {
            if phase != DispatchPhase::Bubble
                || e.button != MouseButton::Left
                || state.read(cx).gesture() == &Gesture::Idle
            {
                return;
            }
            state.update(cx, |s, cx| s.pointer_up(cx));
            cx.notify(view);
        });

        let (state, hit) = (self.state.clone(), hitbox.clone());
        window.on_mouse_event(move |e: &ScrollEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || !hit.should_handle_scroll(window) {
                return;
            }
            // A wheel's notches or a trackpad's movement (its content moves with
            // the fingers, as the platform reports it).
            let scroll = match e.delta {
                ScrollDelta::Lines(l) => Scroll::Notches(point(l.x, l.y)),
                ScrollDelta::Pixels(p) => Scroll::Pixels(point(f32::from(p.x), f32::from(p.y))),
            };
            let (shift, secondary) = (e.modifiers.shift, e.modifiers.secondary(cx));
            state.update(cx, |s, cx| s.wheel(local(e.position), scroll, shift, secondary, cx));
            cx.stop_propagation();
            cx.notify(view);
        });

        let (state, hit) = (self.state.clone(), hitbox.clone());
        window.on_mouse_event(move |e: &PinchEvent, phase, window, cx| {
            if phase != DispatchPhase::Bubble || !hit.is_hovered(window) {
                return;
            }
            state.update(cx, |s, cx| s.pinch(local(e.position), e.delta, cx));
            cx.stop_propagation();
            cx.notify(view);
        });
    }
}

/// The cursor: a closed hand while panning or dragging, a crosshair while connecting or over a handle.
fn cursor<N: Clone + 'static>(
    gesture: &Gesture,
    hitbox: &Hitbox,
    window: &Window,
    state: &Entity<FlowState<N>>,
    bounds: gpui_kit::Bounds<Pixels>,
    cx: &App,
) -> CursorStyle {
    match gesture {
        Gesture::Pan { .. } | Gesture::Drag { .. } => CursorStyle::ClosedHand,
        Gesture::Connect { .. } | Gesture::Select { .. } => CursorStyle::Crosshair,
        _ if hitbox.is_hovered(window) => {
            let m = window.mouse_position();
            let s = state.read(cx);
            let at = s.viewport().to_canvas(point(
                f32::from(m.x - bounds.origin.x),
                f32::from(m.y - bounds.origin.y),
            ));
            if s.graph().handle_at(at, 9. / s.viewport().zoom()).is_some() {
                CursorStyle::Crosshair
            } else {
                CursorStyle::Arrow
            }
        }
        _ => CursorStyle::Arrow,
    }
}

fn to_px_screen(bounds: gpui_kit::Bounds<Pixels>, s: Point) -> gpui_kit::Point<Pixels> {
    bounds.origin + gpui_kit::point(px(s.x), px(s.y))
}

fn apply_sizes<N>(graph: &mut Graph<N>, sizes: &[(NodeId, Size)]) {
    for (id, s) in sizes {
        if let Some(n) = graph.node_mut(id) {
            n.set_size(*s);
        }
    }
}

/// The line drawn while connecting: out of the handle along its side, towards the pointer.
fn connection_path(from: &HandleRef, to: Point) -> EdgePath {
    let back = match from.side {
        crate::graph::Side::Top => crate::graph::Side::Bottom,
        crate::graph::Side::Bottom => crate::graph::Side::Top,
        crate::graph::Side::Left => crate::graph::Side::Right,
        crate::graph::Side::Right => crate::graph::Side::Left,
    };
    EdgePath::new(EdgeKind::Bezier, from.at, from.side, to, back)
}

/// An edge route as a stroked path on screen; a step route's corners rounded by `radius` screen pixels.
fn stroke(
    path: &EdgePath,
    to_px: &dyn Fn(Point) -> gpui_kit::Point<Pixels>,
    width: Pixels,
    radius: f32,
) -> Option<gpui_kit::Path<Pixels>> {
    let mut b = PathBuilder::stroke(width);
    match path {
        EdgePath::Cubic([a, c1, c2, d]) => {
            b.move_to(to_px(*a));
            b.cubic_bezier_to(to_px(*d), to_px(*c1), to_px(*c2));
        }
        EdgePath::Polyline(pts) => {
            let screen: Vec<gpui_kit::Point<Pixels>> = pts.iter().map(|p| to_px(*p)).collect();
            let first = *screen.first()?;
            b.move_to(first);
            for i in 1..screen.len() {
                let p = screen[i];
                if i + 1 == screen.len() || radius <= 0. {
                    b.line_to(p);
                    continue;
                }
                // Round the corner: stop short of it, curve through it, go on.
                let (prev, next) = (screen[i - 1], screen[i + 1]);
                let r = px(radius).min(half(prev, p)).min(half(p, next));
                b.line_to(towards(p, prev, r));
                b.curve_to(towards(p, next, r), p);
            }
        }
    }
    b.build().ok()
}

fn half(a: gpui_kit::Point<Pixels>, b: gpui_kit::Point<Pixels>) -> Pixels {
    let (dx, dy) = (f32::from(b.x - a.x), f32::from(b.y - a.y));
    px((dx * dx + dy * dy).sqrt() / 2.)
}

/// The point `r` from `p` in the direction of `to`.
fn towards(p: gpui_kit::Point<Pixels>, to: gpui_kit::Point<Pixels>, r: Pixels) -> gpui_kit::Point<Pixels> {
    let (dx, dy) = (f32::from(to.x - p.x), f32::from(to.y - p.y));
    let len = (dx * dx + dy * dy).sqrt().max(1e-3);
    let r = f32::from(r);
    gpui_kit::point(p.x + px(dx / len * r), p.y + px(dy / len * r))
}

/// Dots every grid step (thinned out when zoomed far out, so it never turns into noise).
fn paint_backdrop(style: &FlowStyle, v: Viewport, bounds: gpui_kit::Bounds<Pixels>, window: &mut Window) {
    if style.grid_gap <= 0. {
        return;
    }
    let mut gap = style.grid_gap * v.zoom();
    while gap < 12. {
        gap *= 2.;
    }
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    let (ox, oy) = (v.offset().x.rem_euclid(gap), v.offset().y.rem_euclid(gap));
    let d = (1.2 * v.zoom()).clamp(1., 2.);
    let mut y = oy;
    while y < h {
        let mut x = ox;
        while x < w {
            let at = bounds.origin + gpui_kit::point(px(x - d / 2.), px(y - d / 2.));
            window.paint_quad(fill(
                gpui_kit::Bounds::new(at, gpui_kit::size(px(d), px(d))),
                style.grid,
            ));
            x += gap;
        }
        y += gap;
    }
}
