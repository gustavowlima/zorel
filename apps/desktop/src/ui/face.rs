// The agent's face (spec 018/019, the web app's src/ui/face.tsx): a circle in its hue with two white pill eyes a touch
// above centre; its state lives on it. Working = a flat ring in the hue (35%) with one dot travelling round it;
// waiting = an amber dot at the top right; failed = a red dot at the bottom right. Geometry from the
// --z-eye-* / --z-ring-* tokens. GPUI animations stop under reduced motion (cx.reduce_motion()).
// ponytail: the alive eyes (glance, blink) and the waiting dot's breathing come with T067.
use std::{f32::consts::TAU, time::Duration};

use gpui_kit::{prelude::FluentBuilder, *};

use crate::{
    theme::{self, tokens},
    ui::motion,
};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum FaceState {
    Idle,
    Working,
    Waiting,
    Failed,
}

/// The four face sizes (design spec, phases 1–2; a size outside them is a one-off to fold into these): S the sidebar
/// and dense lists, M rows, replies and chips, L Home's and Pendências' cards and rows, XL an agent's page and the
/// first run's moments.
pub const FACE_S: f32 = 20.;
pub const FACE_M: f32 = 26.;
pub const FACE_L: f32 = 34.;
pub const FACE_XL: f32 = 44.;

/// An agent's face; `tone` picks its hue (one of six, in the agents' order).
#[derive(IntoElement)]
pub struct AgentFace {
    id: ElementId,
    tone: usize,
    size: f32,
    state: FaceState,
    /// A solid colour instead of the hue's tint, and the ring cut out of what's behind it (an illustration).
    solid: Option<(Rgba, Rgba)>,
    /// A halo of the face's own hue behind it, for the faces that stand out.
    glow: bool,
}

impl AgentFace {
    pub fn new(id: impl Into<ElementId>, tone: usize) -> Self {
        Self {
            id: id.into(),
            tone,
            size: FACE_S,
            state: FaceState::Idle,
            solid: None,
            glow: false,
        }
    }

    /// Filled with `color`, a ring of `cut` (the background behind it) around it.
    pub fn solid(mut self, color: Rgba, cut: Rgba) -> Self {
        self.solid = Some((color, cut));
        self
    }

    /// The agent's hue as a halo behind the face: a 4px ring at 14% and a soft glow at 35%.
    pub fn glow(mut self, on: bool) -> Self {
        self.glow = on;
        self
    }

    pub fn size(mut self, size: f32) -> Self {
        self.size = size;
        self
    }

    pub fn state(mut self, state: FaceState) -> Self {
        self.state = state;
        self
    }
}

/// The colour a tone draws (`zorel_model::hue`: a plain position is its derived hue, a chosen one its named hue or the
/// person's own colour).
pub fn hue(palette: &tokens::Palette, tone: usize) -> Rgba {
    crate::ui::color_pick::color(palette, zorel_model::hue::Hue::of_tone(tone))
}

/// `color-mix(in srgb, a share, b)`: faces in lists overlap, so the tint is mixed into the raised tone and stays opaque.
/// (The web mixes in oklab; sRGB is close enough at 26% and costs nothing.)
pub fn mix(a: Rgba, share: f32, b: Rgba) -> Rgba {
    let m = |x: f32, y: f32| x * share + y * (1. - share);
    Rgba {
        r: m(a.r, b.r),
        g: m(a.g, b.g),
        b: m(a.b, b.b),
        a: 1.,
    }
}

// How much of its hue a face takes over the surface: vivid, so each agent reads at a glance.
const TINT: f32 = 0.85;

/// Where the pointer is and where every face was drawn: faces look toward a pointer that comes near.
#[derive(Default)]
struct Gaze {
    pointer: Option<Point<Pixels>>,
    faces: std::collections::HashMap<ElementId, Bounds<Pixels>>,
}

impl Global for Gaze {}

/// How near the pointer must come for a face to look at it: a few faces' widths from its centre.
const REACH: f32 = 3.;

fn reach(size: f32) -> f32 {
    size * REACH
}

/// The window's pointer moved (Root calls this): faces near it redraw to follow it.
pub fn follow(position: Point<Pixels>, window: &mut Window, cx: &mut App) {
    let gaze = cx.default_global::<Gaze>();
    let near = |p: Point<Pixels>| {
        gaze.faces
            .values()
            .any(|b| distance(b.center(), p) < reach(f32::from(b.size.width)) * 1.2)
    };
    let wake = near(position) || gaze.pointer.is_some_and(near);
    gaze.pointer = Some(position);
    if wake {
        window.refresh();
    }
}

fn distance(a: Point<Pixels>, b: Point<Pixels>) -> f32 {
    let (dx, dy) = (f32::from(a.x - b.x), f32::from(a.y - b.y));
    (dx * dx + dy * dy).sqrt()
}

/// Where the eyes look: toward the pointer, up to `max` px, more the nearer it is; centred when it's far.
fn look(center: Point<Pixels>, pointer: Option<Point<Pixels>>, size: f32) -> (f32, f32) {
    let Some(p) = pointer else { return (0., 0.) };
    let (dx, dy) = (f32::from(p.x - center.x), f32::from(p.y - center.y));
    let d = (dx * dx + dy * dy).sqrt();
    let range = reach(size);
    if d < 1. || d > range {
        return (0., 0.);
    }
    let pull = size * 0.08 * (1. - d / range).clamp(0.35, 1.);
    (dx / d * pull, dy / d * pull)
}

/// How a blink feels: the eyes close to a line and open again in BLINK_MS, at the start of each EVERY_MS while the
/// pointer stays on the face (so it blinks as you arrive, then now and then, like a person).
const BLINK_MS: f32 = 200.;
const EVERY_MS: u64 = 2600;

/// The eyes' height (1 = open) at `t` of a blink cycle.
fn blink(t: f32) -> f32 {
    let at = t * EVERY_MS as f32;
    if at >= BLINK_MS {
        return 1.;
    }
    1. - 0.88 * (at / BLINK_MS * std::f32::consts::PI).sin()
}

impl RenderOnce for AgentFace {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let p = theme::palette(window);
        // Zorel's face is its mark, white on the graphite tile (never a hue, never eyes): one resolver, `Store::tone`.
        let zorel = self.tone == zorel_model::store::ZOREL_TONE;
        let hue = if zorel { p.text_secondary } else { hue(p, self.tone) };
        let s = self.size;
        // It looks toward the pointer when it comes near (springing), and blinks when the pointer lands on it.
        let bounds = cx.default_global::<Gaze>().faces.get(&self.id).copied();
        let pointer = cx.default_global::<Gaze>().pointer;
        let (lx, ly) = bounds.map_or((0., 0.), |b| look(b.center(), pointer, s));
        let key = self.id.to_string();
        let ox = gpui_kit::base::spring(
            SharedString::from(format!("{key}-look-x")),
            px(lx),
            motion::settle(motion::SETTLE_MS),
            window,
            cx,
        );
        let oy = gpui_kit::base::spring(
            SharedString::from(format!("{key}-look-y")),
            px(ly),
            motion::settle(motion::SETTLE_MS),
            window,
            cx,
        );
        let hover = motion::pointer(&self.id, window, cx);
        let hovered = hover.read(cx).hovered;
        let blinks = window.use_keyed_state(ElementId::from(format!("{key}-blinks")), cx, |_, _| (false, 0u32));
        let (was, mut count) = *blinks.read(cx);
        if hovered && !was {
            count += 1;
        }
        if hovered != was {
            blinks.update(cx, |b, _| *b = (hovered, count));
        }
        let eye_h = s * tokens::EYE_H;
        let eye = |n: usize| {
            let e = div()
                .w(px(s * tokens::EYE_W))
                .h(px(eye_h))
                .mt(px(-s * tokens::EYE_LIFT))
                .rounded_full()
                .bg(p.eye);
            // Blinks while the pointer is on it (a new hover starts the rhythm again).
            if !hovered {
                return e.into_any_element();
            }
            e.with_animation(
                SharedString::from(format!("{key}-blink-{count}-{n}")),
                Animation::new(motion::ms(EVERY_MS)).repeat(),
                move |el, t| el.h(px(eye_h * blink(t))),
            )
            .into_any_element()
        };
        let mark = |color: Rgba, top: bool| {
            let d = (s * 0.28).round().max(6.);
            div()
                .absolute()
                .right(px(-2.))
                .when(top, |m| m.top(px(-2.)))
                .when(!top, |m| m.bottom(px(-2.)))
                .size(px(d))
                .rounded_full()
                .bg(color)
                .border_2()
                .border_color(p.bg_canvas)
        };
        let id = self.id.clone();
        let face = div()
            .id(self.id)
            .relative()
            .flex()
            .flex_none()
            .items_center()
            .justify_center()
            .size(px(s))
            .when(!zorel, |f| f.rounded_full())
            .when(!zorel, |f| {
                f.bg(match self.solid {
                    Some((color, _)) => color,
                    None => mix(hue, TINT, p.bg_raised),
                })
            })
            // Zorel's face is the brand tile (the providers' and connectors' family): its mark, white on graphite.
            .when(zorel, |f| {
                f.child(crate::ui::brand::tile(
                    Some(crate::assets::LOGO),
                    "Zorel",
                    crate::assets::GRAPHITE,
                    s,
                ))
            })
            .when(!zorel, |f| {
                f.child(
                    div()
                        .relative()
                        .left(ox)
                        .top(oy)
                        .flex()
                        .items_center()
                        .gap(px(s * tokens::EYE_GAP))
                        .child(eye(0))
                        .child(eye(1)),
                )
            })
            .when(self.state == FaceState::Working, |f| {
                f.child(ring(hue, s, if s <= 20. { 3. } else { 4. }, 5.))
            })
            .when(self.state == FaceState::Waiting, |f| f.child(mark(p.warning, true)))
            .when(self.state == FaceState::Failed, |f| f.child(mark(p.danger, false)));
        let face = motion::track(face, &hover);
        // Cut out of what's behind it: a disc of that colour under the face (a fill, smoothly edged; a thick border on
        // a small circle comes out jagged).
        let face: AnyElement = match self.solid {
            Some((_, cut)) => div()
                .flex()
                .flex_none()
                .items_center()
                .justify_center()
                .size(px(s + 6.))
                .rounded_full()
                .bg(cut)
                .child(face)
                .into_any_element(),
            None => face.into_any_element(),
        };
        // Where it was drawn, so it knows where to look next frame.
        div()
            .flex_none()
            .relative()
            .on_children_prepainted(move |b, _, cx| {
                // The face is the last child: the halo, when there is one, comes before it.
                if let Some(b) = b.last() {
                    cx.default_global::<Gaze>().faces.insert(id.clone(), *b);
                }
            })
            .when(self.glow && !zorel, |d| d.child(halo_disc(hue)))
            .child(face)
    }
}

/// The halo: a disc behind the face, a 4px ring at 14% and a soft glow at 35% in its hue. It is a circle of its own: a
/// shadow on the face squares off around its spread, because the spread does not follow the corner radius.
fn halo_disc(hue: Rgba) -> impl IntoElement {
    div()
        .absolute()
        .left(px(-crate::theme::tokens::HALO_RING))
        .top(px(-crate::theme::tokens::HALO_RING))
        .right(px(-crate::theme::tokens::HALO_RING))
        .bottom(px(-crate::theme::tokens::HALO_RING))
        .rounded_full()
        .bg(Rgba { a: 0.14, ..hue })
        .shadow(vec![BoxShadow {
            color: Rgba { a: 0.35, ..hue }.into(),
            offset: point(Pixels::ZERO, px(crate::theme::tokens::HALO_GLOW_Y)),
            blur_radius: px(crate::theme::tokens::HALO_GLOW_BLUR),
            spread_radius: Pixels::ZERO,
            inset: false,
        }])
}

/// The working ring on its own (a step, a status line).
#[derive(IntoElement)]
pub struct WorkingRing {
    id: ElementId,
    size: f32,
}

impl WorkingRing {
    pub fn new(id: impl Into<ElementId>) -> Self {
        Self {
            id: id.into(),
            size: 14.,
        }
    }

    pub fn size(mut self, size: f32) -> Self {
        self.size = size;
        self
    }
}

impl RenderOnce for WorkingRing {
    fn render(self, window: &mut Window, _: &mut App) -> impl IntoElement {
        let color = theme::palette(window).text_secondary;
        div()
            .id(self.id)
            .relative()
            .flex_none()
            .size(px(self.size))
            .child(ring(color, self.size, 0., 4.))
    }
}

// A ring `gap` px outside a box of `size`, with a dot of `dot` px going round it once per --z-ring-turn.
fn ring(color: Rgba, size: f32, gap: f32, dot: f32) -> impl IntoElement {
    let d = size + gap * 2.;
    let r = d / 2.;
    let faint = Rgba { a: 0.35, ..color };
    div()
        .absolute()
        .top(px(-gap))
        .left(px(-gap))
        .size(px(d))
        .rounded_full()
        .border(px(tokens::RING_W))
        .border_color(faint)
        .child(div().absolute().size(px(dot)).rounded_full().bg(color).with_animation(
            "turn",
            Animation::new(Duration::from_millis(tokens::RING_TURN as u64)).repeat(),
            move |dot_el, t| {
                // Clockwise from 12 o'clock, centred on the ring's line.
                let angle = t * TAU;
                let (x, y) = (r + (r - 0.75) * angle.sin(), r - (r - 0.75) * angle.cos());
                dot_el
                    .left(px(x - dot / 2. - tokens::RING_W))
                    .top(px(y - dot / 2. - tokens::RING_W))
            },
        ))
}

#[cfg(test)]
mod gaze_tests {
    use gpui_kit::{point, px};

    use super::{blink, look, reach};

    #[test]
    fn a_blink_closes_then_the_eyes_stay_open_until_the_next() {
        assert!(blink(0.) > 0.99);
        assert!(blink(0.1 / 2.6 * 1.) > 0.); // ~100ms in: closing
        assert!(blink(100. / 2600.) < 0.2); // the middle of the blink: nearly shut
        assert!((blink(0.5) - 1.).abs() < 1e-6); // between blinks: open
    }

    #[test]
    fn eyes_look_toward_a_near_pointer_and_rest_when_it_is_far() {
        let center = point(px(100.), px(100.));
        let (x, y) = look(center, Some(point(px(130.), px(100.))), 20.);
        assert!(x > 0. && x <= 1.6 && y.abs() < 1e-5); // at most 8% of a 20px face
        assert_eq!(
            look(center, Some(point(px(100. + reach(20.) + 1.), px(100.))), 20.),
            (0., 0.)
        );
        assert_eq!(look(center, None, 20.), (0., 0.));
    }
}
