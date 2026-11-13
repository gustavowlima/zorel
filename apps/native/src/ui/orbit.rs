// The new chat's backdrop (apps/web/src/ui/orbit.tsx), after Zorel's mark: five barely-there concentric orbits in the
// border's tone, two spokes coming in from opposite corners ending in accent dots, and four agents (accent dots)
// slowly circling. The first run's backdrop (`opening`) is livelier: the orbits open out of the centre one after the
// other, and its agents are faces in their own hues that pop onto their orbits; on the steps after it the whole set
// dims (`dim`, eased) so the card in front reads. Drawn on a canvas in the SVG's own coordinates (viewBox -600..600, "slice"), faded toward the edges
// by the web's radial mask (ellipse 60% 55% at 50% 45%: .25 in the middle, full at 35%, gone at 72%). Decoration only:
// no hit testing, and the agents stand still under reduced motion.
use std::time::{Duration, Instant};

use gpui_kit::*;

use crate::{
    theme,
    ui::{mark::within, motion::fade},
};

const RINGS: [f32; 5] = [110., 200., 300., 410., 530.];
/// Each agent: its orbit, where on it it starts (degrees), its radius, and how long one turn takes (seconds).
const AGENTS: [(f32, f32, f32, f32); 4] = [
    (200., 215., 2.5, 140.),
    (300., 40., 2., 200.),
    (410., 160., 1.75, 260.),
    (300., 290., 1.5, 200.),
];
/// Half the SVG's square viewBox.
const HALF: f32 = 600.;
/// How often the agents step: they move under a pixel per step, so this reads as a glide without redrawing every frame.
const STEP: Duration = Duration::from_millis(125);
/// Segments per ring: the mask's fade varies along each one.
const SEGMENTS: usize = 96;
/// Alpha levels the fade is drawn in (one path each).
const LEVELS: usize = 16;

/// The opening: when the orbits start opening (each a little after the one inside it), how long each takes, and when
/// the faces start landing (one after another).
const OPEN_AT: f32 = 0.55;
const OPEN_EACH: f32 = 0.09;
const OPEN_MS: f32 = 0.9;
const FACES_AT: f32 = 1.2;
/// When the faces start landing on orbits already open.
const FACES_SOON: f32 = 0.3;
const FACES_EACH: f32 = 0.16;
const FACE_POP: f32 = 0.5;
/// A face's radius on its orbit, in SVG units, and how long a dim takes.
const FACE_R: f32 = 11.;
const DIM_S: f32 = 0.5;

pub struct Orbit {
    start: Instant,
    /// The orbits open out of the centre when it appears.
    opening: bool,
    /// The agents are faces in their hues (popping in after the orbits), not accent dots.
    faces: bool,
    /// How much of the set shows: from, to, since when.
    dim: (f32, f32, Instant),
    _tick: Option<Task<()>>,
}

impl Orbit {
    pub fn new(cx: &mut Context<Self>) -> Self {
        let tick = (!cx.reduce_motion()).then(|| {
            cx.spawn(async move |this, cx| {
                loop {
                    cx.background_executor().timer(STEP).await;
                    if this.update(cx, |_, cx| cx.notify()).is_err() {
                        break;
                    }
                }
            })
        });
        Self {
            start: Instant::now(),
            opening: false,
            faces: false,
            dim: (1., 1., Instant::now()),
            _tick: tick,
        }
    }

    /// The splash's and the first run's backdrop: the orbits open out of the centre (`open`) and, with `faces`, the
    /// agents land on them as faces.
    pub fn opening(open: bool, faces: bool, cx: &mut Context<Self>) -> Self {
        Self {
            opening: open,
            faces,
            ..Self::new(cx)
        }
    }

    /// Eases the whole set toward `to` (1 full, 0 gone).
    pub fn dim(&mut self, to: f32, cx: &mut Context<Self>) {
        if (self.dim.1 - to).abs() > f32::EPSILON {
            self.dim = (self.shown(), to, Instant::now());
            cx.notify();
        }
    }

    fn shown(&self) -> f32 {
        let (from, to, at) = self.dim;
        let k = crate::ui::motion::ease_out_cubic((at.elapsed().as_secs_f32() / DIM_S).min(1.));
        from + (to - from) * k
    }
}

impl Render for Orbit {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = theme::palette(window);
        let still = cx.reduce_motion();
        let t = if still { 0. } else { self.start.elapsed().as_secs_f32() };
        let shown = if still { self.dim.1 } else { self.shown() };
        // The opening plays at full frame rate; afterwards the tick's slow steps are enough.
        let faces_at = if self.opening { FACES_AT } else { FACES_SOON };
        let opening_done = faces_at + FACES_EACH * AGENTS.len() as f32 + FACE_POP;
        if !still && (((self.opening || self.faces) && t < opening_done) || self.dim.2.elapsed().as_secs_f32() < DIM_S)
        {
            window.request_animation_frame();
        }
        let look = Look {
            line: p.border,
            accent: p.accent,
            faces: self.faces.then(|| {
                (
                    [0, 1, 4, 3].map(|tone| crate::ui::face::hue(p, tone)),
                    p.eye,
                    p.bg_canvas,
                )
            }),
            opening: self.opening && !still,
            pop: (self.faces && !still).then_some(faces_at),
            shown,
        };
        canvas(
            |_, _, _| (),
            move |bounds, _, window, _| paint(bounds, &look, t, window),
        )
        .size_full()
    }
}

/// The web's mask at a point of a `w`×`h` box: how much of the drawing shows there (0..1).
fn mask(x: f32, y: f32, w: f32, h: f32) -> f32 {
    let (rx, ry) = (0.6 * w, 0.55 * h);
    if rx <= 0. || ry <= 0. {
        return 0.;
    }
    let (dx, dy) = ((x - 0.5 * w) / rx, (y - 0.45 * h) / ry);
    let d = (dx * dx + dy * dy).sqrt();
    if d <= 0.35 {
        0.25 + 0.75 * d / 0.35
    } else if d <= 0.72 {
        1. - (d - 0.35) / 0.37
    } else {
        0.
    }
}

/// Where an agent is after `t` seconds, in SVG units (y down, clockwise as CSS rotates).
fn agent_at(r: f32, at: f32, turn: f32, t: f32) -> (f32, f32) {
    let angle = (at + 360. * (t / turn).fract()).to_radians();
    (r * angle.cos(), r * angle.sin())
}

/// What the set is drawn with: the lines' and dots' colours, the faces (their hues, the eyes, the ground they cut
/// out of the orbit) when the agents are faces, whether the opening plays, and how much of it all shows.
struct Look {
    line: Rgba,
    accent: Rgba,
    faces: Option<([Rgba; 4], Rgba, Rgba)>,
    opening: bool,
    /// The faces pop in, from this second on.
    pop: Option<f32>,
    shown: f32,
}

fn paint(bounds: Bounds<Pixels>, look: &Look, t: f32, window: &mut Window) {
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    if w <= 0. || h <= 0. || look.shown <= 0. {
        return;
    }
    let (line, accent, shown) = (look.line, look.accent, look.shown);
    // How far each orbit has opened (1 when there is no opening).
    let open = |i: usize| {
        if look.opening {
            crate::ui::motion::ease_out_cubic(within(
                t,
                (OPEN_AT + OPEN_EACH * i as f32, OPEN_AT + OPEN_EACH * i as f32 + OPEN_MS),
            ))
        } else {
            1.
        }
    };
    // "slice": the square covers the box, centred.
    let scale = w.max(h) / (2. * HALF);
    let to_box = |x: f32, y: f32| (w / 2. + x * scale, h / 2. + y * scale);
    let at = |(x, y): (f32, f32)| point(bounds.origin.x + px(x), bounds.origin.y + px(y));

    // The lines (rings and spokes) in short segments, grouped by how much of them the mask lets through.
    let mut levels: Vec<Option<PathBuilder>> = (0..LEVELS).map(|_| None).collect();
    let mut segment = |a: (f32, f32), b: (f32, f32), opened: f32| {
        let (a, b) = (to_box(a.0, a.1), to_box(b.0, b.1));
        let alpha = mask((a.0 + b.0) / 2., (a.1 + b.1) / 2., w, h) * opened;
        let level = (alpha * (LEVELS - 1) as f32).round() as usize;
        if level == 0 {
            return;
        }
        let path = levels[level].get_or_insert_with(|| PathBuilder::stroke(px(1.)));
        path.move_to(at(a));
        path.line_to(at(b));
    };
    for (n, r) in RINGS.into_iter().enumerate() {
        let opened = open(n);
        if opened <= 0. {
            continue;
        }
        let r = r * (0.55 + 0.45 * opened);
        for i in 0..SEGMENTS {
            let (a0, a1) = (
                i as f32 / SEGMENTS as f32 * std::f32::consts::TAU,
                (i + 1) as f32 / SEGMENTS as f32 * std::f32::consts::TAU,
            );
            segment((r * a0.cos(), r * a0.sin()), (r * a1.cos(), r * a1.sin()), opened);
        }
    }
    // The two spokes, as the mark's arcs meet its core from opposite corners.
    for sign in [-1., 1.] {
        for i in 0..16 {
            let (f0, f1) = (i as f32 / 16., (i + 1) as f32 / 16.);
            let along = |f: f32| sign * (420. - 340. * f);
            segment((along(f0), along(f0)), (along(f1), along(f1)), open(RINGS.len() - 1));
        }
    }
    for (level, path) in levels.into_iter().enumerate() {
        let Some(Ok(path)) = path.map(PathBuilder::build) else {
            continue;
        };
        let alpha = level as f32 / (LEVELS - 1) as f32;
        window.paint_path(path, fade(line, alpha * shown));
    }

    let mut dot = |(x, y): (f32, f32), r: f32, opacity: f32| {
        let (bx, by) = to_box(x, y);
        let alpha = mask(bx, by, w, h) * opacity * shown;
        if alpha <= 0. {
            return;
        }
        let r = (r * scale).max(1.);
        window.paint_quad(
            fill(
                Bounds::centered_at(at((bx, by)), size(px(2. * r), px(2. * r))),
                fade(accent, alpha),
            )
            .corner_radii(px(r)),
        );
    };
    let ends = open(RINGS.len() - 1);
    dot((-300., -300.), 4., 0.35 * ends);
    dot((300., 300.), 4., 0.35 * ends);
    let Some((hues, eye, ground)) = look.faces else {
        for (r, start, size, turn) in AGENTS {
            dot(agent_at(r, start, turn, t), size, 0.3);
        }
        return;
    };
    // The faces: a disc of the hue (cut out of the orbit by a ring of the ground) with two white eyes, popping in.
    for (i, (r, start, _, turn)) in AGENTS.into_iter().enumerate() {
        let grown = look.pop.map_or(1., |at| {
            crate::ui::mark::pop(within(
                t,
                (at + FACES_EACH * i as f32, at + FACES_EACH * i as f32 + FACE_POP),
            ))
        });
        let (x, y) = agent_at(r, start, turn, t);
        let (bx, by) = to_box(x, y);
        // Faces stay vivid: only the very edge of the mask fades them.
        let alpha = (mask(bx, by, w, h) * 4.).min(1.) * shown;
        let radius = FACE_R * scale * grown;
        if alpha <= 0. || radius <= 0.5 {
            continue;
        }
        let c = at((bx, by));
        let disc =
            |r: f32, color: Rgba| fill(Bounds::centered_at(c, size(px(2. * r), px(2. * r))), color).corner_radii(px(r));
        window.paint_quad(disc(radius + 5. * scale, fade(ground, alpha)));
        window.paint_quad(disc(radius, fade(hues[i], alpha)));
        // Eyes as on ui/face: 12% wide, 30% tall, 14% apart, a touch above the middle.
        let d = 2. * radius;
        let (ew, eh) = (0.12 * d, 0.3 * d);
        for side in [-1., 1.] {
            let ex = c.x + px(side * (0.07 * d + ew / 2.));
            let ey = c.y - px(0.06 * d);
            window.paint_quad(
                fill(
                    Bounds::centered_at(point(ex, ey), size(px(ew), px(eh))),
                    fade(eye, alpha),
                )
                .corner_radii(px(ew / 2.)),
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{agent_at, mask};

    #[test]
    fn the_mask_is_quiet_in_the_middle_full_around_it_and_gone_at_the_edges() {
        let (w, h) = (1000., 400.);
        assert!((mask(500., 180., w, h) - 0.25).abs() < 1e-4);
        assert!(mask(500. + 0.35 * 600., 180., w, h) > 0.99);
        assert_eq!(mask(0., 0., w, h), 0.);
    }

    #[test]
    fn an_agent_comes_back_after_one_turn() {
        let (x0, y0) = agent_at(200., 215., 140., 0.);
        let (x1, y1) = agent_at(200., 215., 140., 140.);
        assert!((x0 - x1).abs() < 1e-3 && (y0 - y1).abs() < 1e-3);
        let (x, y) = agent_at(200., 0., 140., 35.);
        assert!(
            x.abs() < 1e-3 && (y - 200.).abs() < 1e-3,
            "a quarter turn clockwise lands below the centre"
        );
    }
}
