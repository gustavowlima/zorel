// Memory › Map (apps/web/src/features/memory-map.tsx): what the facts are about, drawn as points and links, from GET
// /api/memories/map. A small force simulation seeded on a spiral (the same map lands the same way), settling then
// still; drag the ground to pan, a point to pull it, the wheel or the buttons to zoom; the pointer lights a point's
// links and names them. A point opens a panel: the facts that prove it, what it's linked to, and bridges to other
// projects' points (connect / disconnect). A point whose facts all wait for review breathes.
use std::{cell::Cell, collections::HashSet, rc::Rc};

use gpui_kit::{assets::IconName, prelude::FluentBuilder, *};
use rust_i18n::t;
use serde::Deserialize;
use serde_json::json;

use super::{MemoryScreen, facts::owner_name};
use crate::{
    format,
    i18n::tn,
    net::types::MemoryState,
    runtime,
    screens::settings::list,
    state::{remote::Remote, store::Method},
    theme::{self, tokens::Palette},
    ui::{
        button::{Button, Size, Variant},
        menu::{self, Menu},
        motion::fade,
        space,
    },
};

const KINDS: [&str; 4] = ["project", "agent", "concept", "subject"];
/// Frames the simulation keeps moving after a change before it rests.
const WARM: u32 = 180;

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Point {
    pub id: String,
    pub scope: String,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub weight: f64,
    pub facts: f64,
    pub pending: f64,
    #[serde(rename = "memoryIds")]
    pub memory_ids: Vec<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Link {
    pub a: String,
    pub b: String,
    pub rel: String,
    #[serde(default)]
    pub bridge: bool,
}

#[derive(Clone, Debug, Deserialize, Default, PartialEq)]
struct MapData {
    pub points: Vec<Point>,
    pub links: Vec<Link>,
}

#[derive(Clone, Copy, Debug)]
struct Body {
    x: f32,
    y: f32,
    vx: f32,
    vy: f32,
}

/// What a press on the map is doing: pulling a point, or panning from where it started.
#[derive(Clone, Copy)]
enum Drag {
    Point(usize),
    Pan { at: Point2, view: (f32, f32) },
}

#[derive(Clone, Copy)]
struct Point2 {
    x: f32,
    y: f32,
}

pub struct MapState {
    data: Remote<MapData>,
    /// All the maps' points (for "Connect to another project").
    all: Vec<Point>,
    bodies: Vec<Body>,
    view: (f32, f32, f32),
    hidden: HashSet<&'static str>,
    selected: Option<String>,
    hover: Option<usize>,
    drag: Option<Drag>,
    moved: bool,
    warm: u32,
    bounds: Rc<Cell<Bounds<Pixels>>>,
    scope: String,
}

impl Default for MapState {
    fn default() -> Self {
        Self {
            data: Remote::Loading,
            all: Vec::new(),
            bodies: Vec::new(),
            view: (0., 0., 1.),
            hidden: HashSet::new(),
            selected: None,
            hover: None,
            drag: None,
            moved: false,
            warm: 0,
            bounds: Rc::new(Cell::new(Bounds::default())),
            scope: String::new(),
        }
    }
}

/// A kind's colour: the agents' identity palette, never a state colour (the project the lightest neutral).
fn color(kind: &str, p: &Palette) -> Rgba {
    match kind {
        "project" => p.text_secondary,
        "agent" => p.agent_1,
        "concept" => p.agent_2,
        _ => p.agent_4,
    }
}

impl MapState {
    /// The forces, one step: points push apart, links pull to a rest length, everything drifts to the middle.
    fn step(&mut self, links: &[(usize, usize)], shown: &[bool]) {
        let n = self.bodies.len();
        #[allow(clippy::needless_range_loop)] // two bodies at once, by index
        for i in 0..n {
            if !shown[i] {
                continue;
            }
            for j in 0..n {
                if i == j || !shown[j] {
                    continue;
                }
                let (dx, dy) = (self.bodies[i].x - self.bodies[j].x, self.bodies[i].y - self.bodies[j].y);
                let d2 = dx * dx + dy * dy + 0.01;
                let f = 1800. / d2 / d2.sqrt();
                self.bodies[i].vx += dx * f;
                self.bodies[i].vy += dy * f;
            }
        }
        for &(a, b) in links {
            if !shown[a] || !shown[b] {
                continue;
            }
            let (dx, dy) = (self.bodies[b].x - self.bodies[a].x, self.bodies[b].y - self.bodies[a].y);
            let d = (dx * dx + dy * dy).sqrt().max(1.);
            let f = (d - 95.) * 0.02;
            self.bodies[a].vx += dx / d * f;
            self.bodies[a].vy += dy / d * f;
            self.bodies[b].vx -= dx / d * f;
            self.bodies[b].vy -= dy / d * f;
        }
        let pulled = match self.drag {
            Some(Drag::Point(i)) => Some(i),
            _ => None,
        };
        for (i, b) in self.bodies.iter_mut().enumerate() {
            b.vx -= b.x * 0.004;
            b.vy -= b.y * 0.004;
            if Some(i) != pulled {
                b.x += b.vx;
                b.y += b.vy;
            }
            b.vx *= 0.82;
            b.vy *= 0.82;
        }
    }

    fn to_screen(&self, b: &Body) -> (f32, f32) {
        let r = self.bounds.get();
        let (vx, vy, k) = self.view;
        (
            (b.x - vx) * k + f32::from(r.size.width) / 2.,
            (b.y - vy) * k + f32::from(r.size.height) / 2.,
        )
    }

    /// The point under a window position, if any.
    fn hit(&self, at: gpui_kit::Point<Pixels>, shown: &[bool]) -> Option<usize> {
        let r = self.bounds.get();
        let (x, y) = (f32::from(at.x - r.origin.x), f32::from(at.y - r.origin.y));
        self.bodies.iter().enumerate().find_map(|(i, b)| {
            let (sx, sy) = self.to_screen(b);
            (shown[i] && (sx - x).hypot(sy - y) < 14.).then_some(i)
        })
    }
}

impl MemoryScreen {
    pub(super) fn load_map(&mut self, cx: &mut Context<Self>) {
        let scope = match self.tab.as_str() {
            "all" | "forgotten" => String::new(),
            s => s.to_string(),
        };
        let http = self.store.read(cx).http.clone();
        let path = format!("/api/memories/map?scope={}", crate::net::http::uri_encode(&scope));
        cx.spawn(async move |this, cx| {
            let h2 = http.clone();
            let (map, all) = runtime::spawn(async move {
                tokio::join!(
                    http.get::<MapData>(&path),
                    h2.get::<MapData>("/api/memories/map?scope=")
                )
            })
            .await
            .unwrap_or_else(|_| (Ok(MapData::default()), Ok(MapData::default())));
            let _ = this.update(cx, |this, cx| {
                let m = &mut this.map;
                m.scope = scope;
                m.all = all.map(|a| a.points).unwrap_or_default();
                match map {
                    Ok(data) => {
                        // Keep each point's place across reads; a new one starts on the spiral.
                        let old: Vec<(String, Body)> = match &m.data {
                            Remote::Ready(d) => d
                                .points
                                .iter()
                                .map(|p| p.id.clone())
                                .zip(m.bodies.iter().copied())
                                .collect(),
                            _ => Vec::new(),
                        };
                        m.bodies = data
                            .points
                            .iter()
                            .enumerate()
                            .map(|(i, p)| {
                                old.iter()
                                    .find(|(id, _)| *id == p.id)
                                    .map(|(_, b)| *b)
                                    .unwrap_or_else(|| {
                                        let (a, r) = (i as f32 * 2.39996, 40. + 26. * (i as f32).sqrt());
                                        Body {
                                            x: a.cos() * r,
                                            y: a.sin() * r,
                                            vx: 0.,
                                            vy: 0.,
                                        }
                                    })
                            })
                            .collect();
                        m.data = Remote::Ready(data);
                        m.warm = WARM;
                    }
                    Err(_) => m.data = Remote::Failed,
                }
                cx.notify();
            });
        })
        .detach();
    }

    pub(super) fn map_view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let p = theme::palette(window);
        let data = match &self.map.data {
            Remote::Ready(d) => d.clone(),
            Remote::Loading => {
                return div()
                    .size_full()
                    .px(px(space::X6))
                    .py(px(space::X6))
                    .child(crate::ui::skeleton::card("map-sk", 420., window, cx))
                    .into_any_element();
            }
            Remote::Failed => MapData::default(),
        };
        if data.points.is_empty() {
            return div()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(crate::ui::scene::empty(
                    "map-empty",
                    crate::ui::scene::Moment::Notebook,
                    t!("memory.mapEmpty").into_owned(),
                    Some(t!("memory.mapEmptyHint").into_owned().into()),
                    window,
                    cx,
                ))
                .into_any_element();
        }
        let shown: Vec<bool> = data
            .points
            .iter()
            .map(|pt| !self.map.hidden.contains(pt.kind.as_str()))
            .collect();
        let index = |id: &str| data.points.iter().position(|pt| pt.id == id);
        let pairs: Vec<(usize, usize)> = data
            .links
            .iter()
            .filter_map(|l| Some((index(&l.a)?, index(&l.b)?)))
            .collect();
        // Moving while warm, pulled or breathing; still otherwise.
        let breathing = data.points.iter().any(|pt| pt.pending > 0. && pt.pending == pt.facts);
        if self.map.warm > 0 || self.map.drag.is_some() {
            self.map.step(&pairs, &shown);
            self.map.step(&pairs, &shown);
            self.map.warm = self.map.warm.saturating_sub(1);
        }
        if self.map.warm > 0 || self.map.drag.is_some() || (breathing && !cx.reduce_motion()) {
            window.request_animation_frame();
        }
        let degree = |i: usize| pairs.iter().filter(|(a, b)| *a == i || *b == i).count() as f32;
        let k = self.map.view.2;
        let focus = self.map.hover.or_else(|| self.map.selected.as_deref().and_then(index));
        let near: Option<HashSet<usize>> = focus.map(|f| {
            pairs
                .iter()
                .filter(|(a, b)| *a == f || *b == f)
                .flat_map(|(a, b)| [*a, *b])
                .chain(std::iter::once(f))
                .collect()
        });
        let screen: Vec<(f32, f32)> = self.map.bodies.iter().map(|b| self.map.to_screen(b)).collect();
        let radius = |i: usize| (5. + degree(i).sqrt() * 2.4) * k.clamp(0.7, 1.4);
        let far = |pt: &Point| !self.map.scope.is_empty() && pt.scope != self.map.scope && pt.scope != "user";
        let pulse = ((format::now_ms() / 900.) % 1.) as f32;
        // What the canvas paints: the dotted ground, the links, the points.
        let painted_links: Vec<(usize, usize, bool, bool)> = data
            .links
            .iter()
            .zip(pairs.iter())
            .filter(|(_, (a, b))| shown[*a] && shown[*b])
            .map(|(l, (a, b))| {
                (
                    *a,
                    *b,
                    l.bridge,
                    near.as_ref().is_some_and(|n| n.contains(a) && n.contains(b)),
                )
            })
            .collect();
        let painted_points: Vec<(usize, Rgba, f32, bool, bool, bool)> = data
            .points
            .iter()
            .enumerate()
            .filter(|(i, _)| shown[*i])
            .map(|(i, pt)| {
                let dim = near.as_ref().is_some_and(|n| !n.contains(&i));
                let waiting = pt.pending > 0. && pt.pending == pt.facts;
                (i, color(&pt.kind, p), radius(i), far(pt), dim, waiting)
            })
            .collect();
        let selected = self.map.selected.as_deref().and_then(index);
        let (ground, line, text, project, view) = (p.text_dim, p.text, p.text, color("project", p), self.map.view);
        let bounds = self.map.bounds.clone();
        let positions = screen.clone();
        let focused = near.is_some();
        let plot = canvas(
            move |b, _, _| bounds.set(b),
            move |b, _, window, _| {
                let o = b.origin;
                let at = |x: f32, y: f32| point(o.x + px(x), o.y + px(y));
                // The dotted ground, moving with the view.
                let (w, h) = (f32::from(b.size.width), f32::from(b.size.height));
                let gap = 28. * view.2;
                let ox = ((-view.0 * view.2 + w / 2.) % gap + gap) % gap;
                let oy = ((-view.1 * view.2 + h / 2.) % gap + gap) % gap;
                let mut y = oy;
                while y < h {
                    let mut x = ox;
                    while x < w {
                        window.paint_quad(fill(Bounds::new(at(x, y), size(px(1.), px(1.))), fade(ground, 0.25)));
                        x += gap;
                    }
                    y += gap;
                }
                for (a, bb, bridge, lit) in &painted_links {
                    let (x1, y1) = positions[*a];
                    let (x2, y2) = positions[*bb];
                    let alpha = match (lit, focused, bridge) {
                        (true, _, _) => 0.6,
                        (false, true, _) => 0.06,
                        (_, _, true) => 0.45,
                        _ => 0.18,
                    };
                    let mut path = if *bridge {
                        PathBuilder::stroke(px(1.5)).dash_array(&[px(5.), px(4.)])
                    } else {
                        PathBuilder::stroke(px(1.))
                    };
                    path.move_to(at(x1, y1));
                    path.line_to(at(x2, y2));
                    if let Ok(path) = path.build() {
                        window.paint_path(path, fade(if *bridge { project } else { line }, alpha));
                    }
                }
                for (i, c, r, hollow, dim, waiting) in &painted_points {
                    let (x, y) = positions[*i];
                    let alpha = if *dim { 0.25 } else { 1. };
                    if *waiting {
                        let ring = r + 3. + pulse * 9.;
                        window.paint_quad(quad(
                            Bounds::new(at(x - ring, y - ring), size(px(ring * 2.), px(ring * 2.))),
                            px(ring),
                            transparent_black(),
                            px(2.),
                            fade(project, alpha * (1. - pulse)),
                            BorderStyle::default(),
                        ));
                    }
                    let circle = Bounds::new(at(x - r, y - r), size(px(r * 2.), px(r * 2.)));
                    if *hollow {
                        window.paint_quad(quad(
                            circle,
                            px(*r),
                            transparent_black(),
                            px(2.),
                            fade(*c, alpha),
                            BorderStyle::default(),
                        ));
                    } else {
                        window.paint_quad(quad(
                            circle,
                            px(*r),
                            fade(*c, alpha),
                            px(0.),
                            transparent_black(),
                            BorderStyle::default(),
                        ));
                    }
                    if selected == Some(*i) {
                        let s = r + 3.;
                        window.paint_quad(quad(
                            Bounds::new(at(x - s, y - s), size(px(s * 2.), px(s * 2.))),
                            px(s),
                            transparent_black(),
                            px(2.),
                            text,
                            BorderStyle::default(),
                        ));
                    }
                }
            },
        )
        .absolute()
        .size_full();
        // The names, under their points (and a link's relation while it's lit).
        let names = data
            .points
            .iter()
            .enumerate()
            .filter(|(i, _)| shown[*i])
            .map(|(i, pt)| {
                let (x, y) = screen[i];
                let dim = near.as_ref().is_some_and(|n| !n.contains(&i));
                let r = radius(i);
                div()
                    .absolute()
                    .left(px(x - 80.))
                    .top(px(y + r + 3.))
                    .w(px(160.))
                    .flex()
                    .flex_col()
                    .items_center()
                    .text_xs()
                    .text_color(if dim { p.text_dim } else { p.text_secondary })
                    .when(pt.kind == "project", |d| d.font_weight(FontWeight::SEMIBOLD))
                    .child(div().truncate().child(pt.name.clone()))
                    .when(far(pt), |d| {
                        let store = self.store.read(cx);
                        d.child(
                            div()
                                .truncate()
                                .text_color(p.text_dim)
                                .child(owner_name(&pt.scope, store)),
                        )
                    })
            });
        let relations = data.links.iter().zip(pairs.iter()).filter_map(|(l, (a, b))| {
            let lit = near.as_ref().is_some_and(|n| n.contains(a) && n.contains(b)) && !l.rel.is_empty() && k > 0.8;
            lit.then(|| {
                let (x, y) = ((screen[*a].0 + screen[*b].0) / 2., (screen[*a].1 + screen[*b].1) / 2.);
                div()
                    .absolute()
                    .left(px(x - 70.))
                    .top(px(y - 16.))
                    .w(px(140.))
                    .flex()
                    .justify_center()
                    .text_xs()
                    .text_color(p.text_muted)
                    .child(div().truncate().child(l.rel.clone()))
            })
        });
        let shown_down = shown.clone();
        let shown_move = shown.clone();
        let ground = div()
            .id("memory-map")
            .relative()
            .flex_1()
            .min_w_0()
            .h_full()
            .overflow_hidden()
            .cursor(if self.map.hover.is_some() {
                CursorStyle::PointingHand
            } else {
                CursorStyle::OpenHand
            })
            .child(plot)
            .children(names)
            .children(relations)
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, e: &MouseDownEvent, _, cx| {
                    this.map.moved = false;
                    this.map.drag = Some(match this.map.hit(e.position, &shown_down) {
                        Some(i) => Drag::Point(i),
                        None => Drag::Pan {
                            at: Point2 {
                                x: f32::from(e.position.x),
                                y: f32::from(e.position.y),
                            },
                            view: (this.map.view.0, this.map.view.1),
                        },
                    });
                    cx.notify();
                }),
            )
            .on_mouse_move(cx.listener(move |this, e: &MouseMoveEvent, _, cx| {
                let m = &mut this.map;
                let k = m.view.2;
                match m.drag {
                    Some(Drag::Point(i)) => {
                        let r = m.bounds.get();
                        m.bodies[i].x = f32::from(e.position.x - r.origin.x - r.size.width / 2.) / k + m.view.0;
                        m.bodies[i].y = f32::from(e.position.y - r.origin.y - r.size.height / 2.) / k + m.view.1;
                        m.moved = true;
                        m.warm = WARM;
                    }
                    Some(Drag::Pan { at, view }) => {
                        m.view.0 = view.0 - (f32::from(e.position.x) - at.x) / k;
                        m.view.1 = view.1 - (f32::from(e.position.y) - at.y) / k;
                        m.moved = true;
                    }
                    None => {
                        let hover = m.hit(e.position, &shown_move);
                        if hover == m.hover {
                            return;
                        }
                        m.hover = hover;
                    }
                }
                cx.notify();
            }))
            .on_mouse_up(
                MouseButton::Left,
                cx.listener(|this, _: &MouseUpEvent, _, cx| {
                    let m = &mut this.map;
                    let ids: Vec<String> = match &m.data {
                        Remote::Ready(d) => d.points.iter().map(|p| p.id.clone()).collect(),
                        _ => Vec::new(),
                    };
                    match (m.drag.take(), m.moved) {
                        (Some(Drag::Point(i)), false) => m.selected = ids.get(i).cloned(),
                        (Some(Drag::Pan { .. }), false) => m.selected = None,
                        _ => {}
                    }
                    cx.notify();
                }),
            )
            .on_scroll(cx.listener(|this, e: &ScrollEvent, window, cx| {
                let dy = f32::from(e.delta.pixel_delta(window.line_height()).y);
                if dy != 0. {
                    let m = &mut this.map;
                    m.view.2 = (m.view.2 * if dy > 0. { 1.06 } else { 0.94 }).clamp(0.3, 3.);
                    cx.notify();
                }
            }))
            .child(self.zoom_buttons(p, cx))
            .child(
                div()
                    .absolute()
                    .bottom(px(space::X4))
                    .left(px(space::X6))
                    .text_xs()
                    .text_color(p.text_dim)
                    .child(t!("memory.mapCount", points = data.points.len(), links = data.links.len()).into_owned()),
            );
        let panel = self
            .map
            .selected
            .clone()
            .and_then(|id| data.points.iter().find(|pt| pt.id == id).cloned())
            .map(|pt| self.point_panel(&pt, &data, p, window, cx));
        div()
            .flex()
            .flex_col()
            .size_full()
            .child(self.kind_filters(p, cx))
            .child(div().flex().flex_1().min_h_0().child(ground).children(panel))
            .into_any_element()
    }

    /// The kinds to show, as toggles over the map.
    fn kind_filters(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        div()
            .flex()
            .items_center()
            .justify_end()
            .gap(px(space::X1_5))
            .px(px(space::X6))
            .pt(px(space::X4))
            .children(KINDS.iter().map(|k| {
                let on = !self.map.hidden.contains(k);
                let k: &'static str = k;
                div()
                    .id(SharedString::from(format!("map-kind-{k}")))
                    .role(Role::Switch)
                    .aria_label(t!(format!("memory.kind.{k}")).into_owned())
                    .aria_toggled(if on { Toggled::True } else { Toggled::False })
                    .flex()
                    .items_center()
                    .gap(px(space::X1_5))
                    .px(px(space::X2_5))
                    .h(px(theme::tokens::CONTROL_H_SM))
                    .rounded_full()
                    .border_1()
                    .border_color(p.border_strong)
                    .bg(p.bg_field)
                    .text_sm()
                    .cursor_pointer()
                    .when(!on, |d| d.opacity(0.45))
                    .child(div().size(px(8.)).rounded_full().bg(color(k, p)))
                    .child(t!(format!("memory.kind.{k}")).into_owned())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if !this.map.hidden.remove(k) {
                            this.map.hidden.insert(k);
                        }
                        this.map.warm = WARM;
                        cx.notify();
                    }))
            }))
            .into_any_element()
    }

    fn zoom_buttons(&self, p: &Palette, cx: &mut Context<Self>) -> AnyElement {
        let zoom = |f: f32| {
            move |this: &mut MemoryScreen, _: &ClickEvent, _: &mut Window, cx: &mut Context<MemoryScreen>| {
                this.map.view.2 = (this.map.view.2 * f).clamp(0.3, 3.);
                cx.notify();
            }
        };
        div()
            .absolute()
            .right(px(space::X4))
            .bottom(px(space::X4))
            .flex()
            .rounded(px(theme::tokens::RADIUS_CONTROL))
            .border_1()
            .border_color(p.border_strong)
            .bg(p.bg_surface)
            .child(
                Button::icon_only("map-out", IconName::Minus, t!("memory.zoomOut").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(zoom(1. / 1.2))),
            )
            .child(
                Button::icon_only("map-fit", IconName::Maximize2, t!("memory.zoomFit").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.map.view = (0., 0., 1.);
                        cx.notify();
                    })),
            )
            .child(
                Button::icon_only("map-in", IconName::Plus, t!("memory.zoomIn").into_owned())
                    .size(Size::Sm)
                    .on_click(cx.listener(zoom(1.2))),
            )
            .into_any_element()
    }

    /// A point's panel: the facts that prove it, what it's linked to, and bridges to other projects' points.
    fn point_panel(
        &mut self,
        pt: &Point,
        data: &MapData,
        p: &Palette,
        _window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let store = self.store.read(cx);
        let now = format::now_ms();
        let facts: Vec<AnyElement> = pt
            .memory_ids
            .iter()
            .filter_map(|id| store.memories.iter().find(|m| &m.id == id))
            .map(|m| {
                let pending = matches!(m.state, MemoryState::Pending);
                let chat = m
                    .chat_id
                    .as_ref()
                    .and_then(|c| store.chat(c))
                    .map(crate::labels::chat_title);
                let meta = [
                    Some(
                        if pending {
                            t!("memory.waitsReview")
                        } else {
                            t!("memory.learned")
                        }
                        .into_owned(),
                    ),
                    chat,
                    Some(format::age(m.created_at, now, format::lang())),
                ]
                .into_iter()
                .flatten()
                .collect::<Vec<_>>()
                .join(" · ");
                div()
                    .flex()
                    .flex_col()
                    .gap(px(space::X0_5))
                    .px(px(space::X3))
                    .py(px(space::X2_5))
                    .child(
                        div()
                            .text_color(if pending { p.text_secondary } else { p.text })
                            .child(m.text.clone()),
                    )
                    .child(div().text_sm().text_color(p.text_dim).child(meta))
                    .into_any_element()
            })
            .collect();
        let mine: Vec<&Link> = data.links.iter().filter(|l| l.a == pt.id || l.b == pt.id).collect();
        let mine_links: Vec<Link> = mine.iter().map(|l| (*l).clone()).collect();
        let linked: Vec<AnyElement> = mine
            .iter()
            .filter_map(|l| {
                let other = data
                    .points
                    .iter()
                    .find(|x| x.id == *if l.a == pt.id { &l.b } else { &l.a })?;
                let id = other.id.clone();
                let detail = if l.bridge {
                    owner_name(&other.scope, store)
                } else if l.a == pt.id {
                    l.rel.clone()
                } else if l.rel.is_empty() {
                    String::new()
                } else {
                    format!("← {}", l.rel)
                };
                Some(
                    div()
                        .id(SharedString::from(format!("linked-{}", other.id)))
                        .flex()
                        .items_center()
                        .gap(px(space::X2))
                        .px(px(space::X3))
                        .py(px(space::X2))
                        .rounded(px(theme::tokens::RADIUS_ROW))
                        .cursor_pointer()
                        .hover(|d| d.bg(p.bg_control))
                        .child(div().size(px(8.)).flex_none().rounded_full().bg(color(&other.kind, p)))
                        .child(div().flex_1().min_w_0().truncate().child(other.name.clone()))
                        .child(div().text_sm().text_color(p.text_dim).child(detail))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.map.selected = Some(id.clone());
                            cx.notify();
                        }))
                        .into_any_element(),
                )
            })
            .collect();
        let bridges: Vec<AnyElement> = mine
            .iter()
            .filter(|l| l.bridge)
            .filter_map(|l| {
                let other = data
                    .points
                    .iter()
                    .find(|x| x.id == *if l.a == pt.id { &l.b } else { &l.a })?;
                let body = json!({ "a": l.a, "b": l.b });
                Some(
                    Button::new(
                        SharedString::from(format!("unlink-{}", other.id)),
                        t!("memory.disconnect", name = other.name).into_owned(),
                    )
                    .icon(IconName::Unlink)
                    .variant(Variant::Ghost)
                    .size(Size::Sm)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.map_write("/api/memories/map/links/remove", body.clone(), cx)
                    }))
                    .into_any_element(),
                )
            })
            .collect();
        let pending = pt.memory_ids.iter().any(|id| {
            store
                .memories
                .iter()
                .any(|m| &m.id == id && matches!(m.state, MemoryState::Pending))
        });
        let connect = (pt.scope != "user")
            .then(|| self.connect_menu(pt, &mine_links.iter().collect::<Vec<_>>(), cx))
            .flatten();
        div()
            .id("map-panel")
            .flex()
            .flex_col()
            .flex_none()
            .w(px(360.))
            .h_full()
            .gap(px(space::X4))
            .px(px(space::X5))
            .py(px(space::X4))
            .border_l_1()
            .border_color(p.border)
            .overflow_y_scroll()
            .child(
                div()
                    .flex()
                    .items_start()
                    .gap(px(space::X2))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .text_xs()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(color(&pt.kind, p))
                                    .child(t!(format!("memory.kind.{}", pt.kind)).into_owned().to_uppercase()),
                            )
                            .child(
                                div()
                                    .text_size(px(18.))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .child(pt.name.clone()),
                            ),
                    )
                    .child(
                        Button::icon_only("map-panel-close", IconName::X, t!("common.close").into_owned())
                            .size(Size::Sm)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.map.selected = None;
                                cx.notify();
                            })),
                    ),
            )
            .child(list(t!("memory.knows").into_owned(), facts, space::X3, p))
            .child(
                div().flex().child(
                    Button::new("map-open-list", t!("memory.openList").into_owned())
                        .variant(Variant::Ghost)
                        .size(Size::Sm)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.view = super::View::Facts;
                            this.review = pending;
                            cx.notify();
                        })),
                ),
            )
            .child(crate::ui::layout::heading(p, tn("memory.linkedTo", mine.len() as i64)))
            .child(list(String::new(), linked, space::X3, p))
            .child(
                div()
                    .flex()
                    .flex_wrap()
                    .gap(px(space::X1))
                    .children(bridges)
                    .children(connect),
            )
            .into_any_element()
    }

    /// "Connect to another project": other projects' points, the ones sharing a word with this one first.
    fn connect_menu(&self, pt: &Point, mine: &[&Link], cx: &mut Context<Self>) -> Option<AnyElement> {
        let words: HashSet<String> = pt
            .name
            .to_lowercase()
            .split(|c: char| !c.is_alphanumeric())
            .filter(|w| w.len() >= 3)
            .map(str::to_string)
            .collect();
        let shares = |x: &Point| {
            x.name
                .to_lowercase()
                .split(|c: char| !c.is_alphanumeric())
                .any(|w| words.contains(w))
        };
        let linked: Vec<&str> = mine
            .iter()
            .map(|l| if l.a == pt.id { l.b.as_str() } else { l.a.as_str() })
            .collect();
        let mut others: Vec<Point> = self
            .map
            .all
            .iter()
            .filter(|x| x.scope != pt.scope && x.scope != "user" && !linked.contains(&x.id.as_str()))
            .cloned()
            .collect();
        others.sort_by(|a, b| shares(b).cmp(&shares(a)).then(b.weight.total_cmp(&a.weight)));
        others.truncate(30);
        if others.is_empty() {
            return None;
        }
        let store = self.store.read(cx);
        let entries: Vec<(String, String)> = others
            .iter()
            .map(|x| (x.id.clone(), format!("{} · {}", x.name, owner_name(&x.scope, store))))
            .collect();
        let (view, from) = (cx.entity().downgrade(), pt.id.clone());
        let items: menu::Items = Rc::new(move || {
            let mut m = Menu::default();
            for (id, label) in entries.clone() {
                let (view, from) = (view.clone(), from.clone());
                m = m.item(label, move |_, cx| {
                    let body = json!({ "a": from, "b": id });
                    let _ = view.update(cx, |this, cx| this.map_write("/api/memories/map/links", body, cx));
                });
            }
            m.build()
        });
        Some(
            menu::dropdown(
                "map-connect",
                Button::new("map-connect-btn", t!("memory.connect").into_owned())
                    .icon(IconName::Link)
                    .variant(Variant::Ghost)
                    .size(Size::Sm),
                items,
            )
            .into_any_element(),
        )
    }

    fn map_write(&mut self, path: &str, body: serde_json::Value, cx: &mut Context<Self>) {
        let sent = self.write(Method::Post, path.to_string(), body, cx);
        cx.spawn(async move |this, cx| {
            sent.await;
            let _ = this.update(cx, |this, cx| this.load_map(cx));
        })
        .detach();
    }
}
