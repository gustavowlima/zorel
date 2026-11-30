// Zorel's mark, alive (the prototype's opening, Onb1): it draws itself (the core pops, the two arcs sweep round it,
// the two dots land at their ends) and, while something loads, turns half a turn at a time with a short rest. The
// mark is symmetric under a half turn, so it always comes to rest looking exactly like the logo: when the work ends
// mid-turn it finishes that turn and stops. Painted on a canvas in the SVG's own 100×100 units (assets::LOGO), so it
// needs no loader beside it. Under reduced motion it is the plain mark, still.
use std::time::Instant;

use gpui_kit::*;

/// The SVG's geometry: the core, the arcs' radius (around the core), their width, and the dots at their ends.
const CENTER: f32 = 50.;
const CORE: f32 = 11.;
const ARC: f32 = 32.;
const ARC_W: f32 = 8.;
const DOT: f32 = 7.;
/// Where each arc starts (degrees, y down, clockwise): one from the left round to the top, one from the right round to
/// the bottom; each a quarter turn, ending in its dot.
const ARCS: [f32; 2] = [180., 0.];

/// The drawing, in seconds: core, then arcs, then dots.
const CORE_IN: (f32, f32) = (0., 0.38);
const ARCS_IN: (f32, f32) = (0.18, 0.78);
const DOTS_IN: (f32, f32) = (0.62, 0.98);
const DRAWN: f32 = 1.;
/// One half turn while busy, and the rest after it.
const TURN: f32 = 1.1;
const REST: f32 = 0.45;

pub struct Mark {
    born: Instant,
    /// Draws itself on first show (false: shows drawn).
    draw: bool,
    busy: bool,
    /// When the turning started (after the drawing), and how many half turns are done for good.
    turning: Option<Instant>,
}

impl Mark {
    pub fn new(draw: bool, _cx: &mut Context<Self>) -> Self {
        Self {
            born: Instant::now(),
            draw,
            busy: false,
            turning: None,
        }
    }

    /// Turns while `busy`; a turn under way finishes after it ends.
    pub fn busy(&mut self, busy: bool, cx: &mut Context<Self>) {
        if self.busy != busy {
            self.busy = busy;
            cx.notify();
        }
    }

    /// Seconds since it appeared, or "drawn long ago" when it shows already drawn.
    fn age(&self) -> f32 {
        if self.draw {
            self.born.elapsed().as_secs_f32()
        } else {
            DRAWN + 10.
        }
    }
}

/// `t` through the window `(from, to)`, 0..1.
pub(crate) fn within(t: f32, (from, to): (f32, f32)) -> f32 {
    ((t - from) / (to - from)).clamp(0., 1.)
}

/// A pop: overshoots a little, then settles (easeOutBack).
pub fn pop(t: f32) -> f32 {
    let c = 1.6;
    let u = t - 1.;
    1. + (c + 1.) * u * u * u + c * u * u
}

fn ease_in_out(t: f32) -> f32 {
    if t < 0.5 {
        4. * t * t * t
    } else {
        1. - (-2. * t + 2.).powi(3) / 2.
    }
}

/// How far the mark has turned (degrees) `s` seconds after it began turning: half turns with a rest between.
pub fn turned(s: f32) -> f32 {
    let cycle = TURN + REST;
    let done = (s / cycle).floor();
    let into = ((s - done * cycle) / TURN).min(1.);
    (done + ease_in_out(into)) * 180.
}

/// Whether a turn is under way at `s` (a stop waits for it to finish).
fn mid_turn(s: f32) -> bool {
    let cycle = TURN + REST;
    s - (s / cycle).floor() * cycle < TURN
}

impl Render for Mark {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::hot::call(|| self.view(window, cx))
    }
}

impl Mark {
    // The render body, behind Subsecond's reload point (crate::hot).
    fn view(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement + use<> {
        let still = cx.reduce_motion();
        let color = crate::theme::palette(window).text;
        let t = if still { DRAWN + 10. } else { self.age() };
        // Turning: starts once drawn and busy; stops at the end of the turn under way.
        if !still && t >= DRAWN {
            match (self.busy, self.turning) {
                (true, None) => self.turning = Some(Instant::now()),
                (false, Some(at)) if !mid_turn(at.elapsed().as_secs_f32()) => self.turning = None,
                _ => {}
            }
        }
        let angle = self.turning.map(|at| turned(at.elapsed().as_secs_f32())).unwrap_or(0.);
        if !still && (t < DRAWN || self.turning.is_some() || self.busy) {
            window.request_animation_frame();
        }
        canvas(
            |_, _, _| (),
            move |bounds, _, window, _| paint(bounds, color, t, angle, window),
        )
        .size_full()
    }
}

fn paint(bounds: Bounds<Pixels>, color: Rgba, t: f32, angle: f32, window: &mut Window) {
    let side = f32::from(bounds.size.width).min(f32::from(bounds.size.height));
    if side <= 0. {
        return;
    }
    let scale = side / 100.;
    let origin = bounds.center();
    // A point of the SVG, turned `angle` round the centre, on screen.
    let at = |x: f32, y: f32| {
        let (dx, dy) = (x - CENTER, y - CENTER);
        let (s, c) = angle.to_radians().sin_cos();
        point(
            origin.x + px((dx * c - dy * s) * scale),
            origin.y + px((dx * s + dy * c) * scale),
        )
    };
    let on_ring = |deg: f32| {
        let (s, c) = deg.to_radians().sin_cos();
        (CENTER + ARC * c, CENTER + ARC * s)
    };
    let disc = |window: &mut Window, (x, y): (f32, f32), r: f32| {
        if r <= 0.01 {
            return;
        }
        let r = r * scale;
        window.paint_quad(fill(Bounds::centered_at(at(x, y), size(px(2. * r), px(2. * r))), color).corner_radii(px(r)));
    };

    disc(window, (CENTER, CENTER), CORE * pop(within(t, CORE_IN)));
    let sweep = crate::ui::motion::ease_out_cubic(within(t, ARCS_IN));
    if sweep > 0. {
        let mut path = PathBuilder::stroke(px(ARC_W * scale));
        for start in ARCS {
            let steps = 24;
            for i in 0..=steps {
                let (x, y) = on_ring(start + 90. * sweep * i as f32 / steps as f32);
                if i == 0 {
                    path.move_to(at(x, y))
                } else {
                    path.line_to(at(x, y))
                }
            }
        }
        if let Ok(path) = path.build() {
            window.paint_path(path, color);
        }
        // Round ends where the arcs begin (the dots cap the other end once they land).
        for start in ARCS {
            disc(window, on_ring(start), ARC_W / 2.);
            disc(window, on_ring(start + 90. * sweep), ARC_W / 2.);
        }
    }
    let dot = DOT * pop(within(t, DOTS_IN));
    for start in ARCS {
        disc(window, on_ring(start + 90.), dot);
    }
}

/// The mark (`side` px) at the very centre of the box, on the orbits' centre, with `under` hanging below it: the
/// splash and the first run's opening both stand this way, so one carries on into the other.
pub fn centred(mark: impl IntoElement, side: f32, under: impl IntoElement) -> Div {
    div()
        .size_full()
        .flex()
        .flex_col()
        .items_center()
        .child(div().flex_1())
        .child(div().flex_none().size(px(side)).child(mark))
        .child(div().flex_1().flex().flex_col().items_center().child(under))
}

#[cfg(test)]
mod tests {
    use super::{mid_turn, pop, turned};

    #[test]
    fn a_pop_starts_at_nothing_overshoots_and_settles() {
        assert!(pop(0.).abs() < 1e-5);
        assert!((pop(1.) - 1.).abs() < 1e-5);
        assert!(
            (1..10).any(|i| pop(0.6 + i as f32 * 0.04) > 1.),
            "it overshoots before settling"
        );
    }

    #[test]
    fn the_mark_turns_by_half_turns_and_rests_between() {
        assert_eq!(turned(0.), 0.);
        assert!((turned(1.1) - 180.).abs() < 1e-3, "one turn takes 1.1 s");
        assert!((turned(1.4) - 180.).abs() < 1e-3, "then it rests");
        assert!(mid_turn(0.5) && !mid_turn(1.3));
    }
}
