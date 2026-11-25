//! A small overview of the whole graph: every node as a block, the visible part outlined. A click (or drag) on it
//! moves the view there.

use std::{cell::Cell, rc::Rc};

use gpui_kit::{
    App, BorderStyle, ElementId, Entity, Hsla, InteractiveElement, IntoElement, MouseButton, MouseDownEvent,
    MouseMoveEvent, ParentElement, Pixels, RenderOnce, Styled, ViewElement, Window, canvas, div, fill, px, quad,
};

use crate::{
    geometry::{Bounds, Point, point},
    graph::union,
    state::FlowState,
    style::FlowStyle,
    viewport::Viewport,
};

/// The overview, for a corner of the canvas (place it with the app's own layout).
pub struct MiniMap<N: 'static> {
    id: ElementId,
    state: Entity<FlowState<N>>,
    width: Pixels,
    height: Pixels,
    background: Hsla,
    node: Hsla,
    selected: Hsla,
    view: Hsla,
}

impl<N: Clone + 'static> MiniMap<N> {
    pub fn new(id: impl Into<ElementId>, state: &Entity<FlowState<N>>) -> Self {
        let style = FlowStyle::default();
        Self {
            id: id.into(),
            state: state.clone(),
            width: px(180.),
            height: px(120.),
            background: style.label_background.into(),
            node: style.edge.into(),
            selected: style.edge_selected.into(),
            view: style.selection_border.into(),
        }
    }

    /// Its background, a node's block, a selected node's block, and the outline of what is in view.
    pub fn colors(mut self, background: Hsla, node: Hsla, selected: Hsla, view: Hsla) -> Self {
        (self.background, self.node, self.selected, self.view) = (background, node, selected, view);
        self
    }
}

impl<N: Clone + 'static> IntoElement for MiniMap<N> {
    type Element = ViewElement<Self>;

    fn into_element(self) -> Self::Element {
        ViewElement::new(self)
    }
}

/// How the overview maps the canvas: the area it shows (the graph and the view together) and its scale.
#[derive(Clone, Copy)]
struct Fit {
    area: Bounds,
    scale: f32,
    pad: Point,
}

impl Fit {
    fn new(area: Bounds, map: (f32, f32)) -> Self {
        let scale = (map.0 / area.size.width.max(1.)).min(map.1 / area.size.height.max(1.));
        let pad = point(
            (map.0 - area.size.width * scale) / 2.,
            (map.1 - area.size.height * scale) / 2.,
        );
        Self { area, scale, pad }
    }

    fn to_map(self, p: Point) -> Point {
        point(
            (p.x - self.area.origin.x) * self.scale + self.pad.x,
            (p.y - self.area.origin.y) * self.scale + self.pad.y,
        )
    }

    fn to_canvas(self, p: Point) -> Point {
        point(
            (p.x - self.pad.x) / self.scale + self.area.origin.x,
            (p.y - self.pad.y) / self.scale + self.area.origin.y,
        )
    }
}

fn fit_of<N: Clone + 'static>(s: &FlowState<N>, map: (f32, f32)) -> Option<(Fit, Bounds)> {
    let view = s.viewport().visible(s.screen());
    let area = union(s.graph().bounds()?, view);
    Some((Fit::new(area, map), view))
}

/// Centres the view on the canvas point under a press on the overview.
fn centre_on<N: Clone + 'static>(state: &Entity<FlowState<N>>, at: Point, map: (f32, f32), cx: &mut App) {
    state.update(cx, |s, cx| {
        let Some((fit, _)) = fit_of(s, map) else { return };
        let target = fit.to_canvas(at);
        let v: Viewport = s.viewport();
        let now = v.to_screen(target);
        let screen = s.screen();
        let to = v.panned(point(screen.width / 2. - now.x, screen.height / 2. - now.y));
        s.set_viewport(to, cx);
    });
}

impl<N: Clone + 'static> RenderOnce for MiniMap<N> {
    fn render(self, _: &mut Window, _: &mut App) -> impl IntoElement {
        let map = (f32::from(self.width), f32::from(self.height));
        let (paint_state, down_state, move_state) = (self.state.clone(), self.state.clone(), self.state.clone());
        // Where the overview was painted this frame: its presses come in window coordinates.
        let origin: Rc<Cell<gpui_kit::Point<Pixels>>> = Rc::default();
        let (painted, down_origin, move_origin) = (origin.clone(), origin.clone(), origin);
        let local = |o: &Rc<Cell<gpui_kit::Point<Pixels>>>, p: gpui_kit::Point<Pixels>| {
            let o = o.get();
            point(f32::from(p.x - o.x), f32::from(p.y - o.y))
        };
        let (node, selected, view) = (self.node, self.selected, self.view);
        div()
            .id(self.id)
            .w(self.width)
            .h(self.height)
            .rounded(px(6.))
            .overflow_hidden()
            .bg(self.background)
            .cursor_pointer()
            .on_mouse_down(MouseButton::Left, move |e: &MouseDownEvent, _, cx| {
                centre_on(&down_state, local(&down_origin, e.position), map, cx);
                cx.stop_propagation();
            })
            .on_mouse_move(move |e: &MouseMoveEvent, _, cx| {
                if e.pressed_button == Some(MouseButton::Left) {
                    centre_on(&move_state, local(&move_origin, e.position), map, cx);
                }
            })
            .child(
                canvas(
                    |bounds, _, _| bounds,
                    move |bounds, _, window, cx| {
                        painted.set(bounds.origin);
                        let s = paint_state.read(cx);
                        let Some((fit, visible)) = fit_of(s, map) else { return };
                        let to_px = |p: Point| {
                            let m = fit.to_map(p);
                            bounds.origin + gpui_kit::point(px(m.x), px(m.y))
                        };
                        for n in s.graph().nodes() {
                            let r = n.rect();
                            let b = gpui_kit::Bounds::new(
                                to_px(r.origin),
                                gpui_kit::size(px(r.size.width * fit.scale), px(r.size.height * fit.scale)),
                            );
                            let color = if s.is_selected(n.id()) { selected } else { node };
                            window.paint_quad(fill(b, color));
                        }
                        let b = gpui_kit::Bounds::new(
                            to_px(visible.origin),
                            gpui_kit::size(px(visible.size.width * fit.scale), px(visible.size.height * fit.scale)),
                        );
                        window.paint_quad(quad(
                            b,
                            px(2.),
                            Hsla::transparent_black(),
                            px(1.),
                            view,
                            BorderStyle::Solid,
                        ));
                    },
                )
                .size_full(),
            )
    }
}
