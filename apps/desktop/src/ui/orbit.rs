// The new chat's backdrop (the web app's src/ui/orbit.tsx, grown into an instrument after Zorel's mark): five
// barely-there concentric orbits in the border's tone, two of them carrying dial ticks, two dashed orbits turning very
// slowly in opposite directions, two spokes coming in from opposite corners ending in accent dots, a sparse field of
// twinkling motes, and four agents (accent dots) gliding on their orbits with short fading trails. Every ten seconds a
// faint ping ripples out of the centre. The pointer leans the whole set a few pixels the other way (the motes, nearer,
// a little more). The first run's backdrop (`opening`) is livelier: the orbits open out of the centre one after the
// other, and its agents are faces in their own hues that pop onto their orbits; on the steps after it the whole set
// dims (`dim`, eased) so the card in front reads. Drawn on a canvas in the SVG's own coordinates (viewBox -600..600,
// "slice"), faded toward the edges by the web's radial mask (ellipse 60% 55% at 50% 45%: .25 in the middle, full at
// 35%, gone at 72%). Decoration only: no hit testing.
//
// Idle (AGENTS.md rule 6, spec 022 FR-008): it moves only while its window is active and shown and motion is not
// reduced. Then it draws itself (its own entity: the screen under it does not draw again) at most every
// `motion::AMBIENT_FRAME_MS`, or every display frame during the opening and a dim. Otherwise it schedules nothing and
// draws one still frame; its clock stops with it, so the motion picks up where it left off when the window comes back.
use std::{
    cell::{Cell, RefCell},
    f32::consts::TAU,
    rc::Rc,
    sync::LazyLock,
    time::Instant,
};

use gpui_kit::*;

use crate::{
    theme,
    ui::{
        mark::within,
        motion::{self, ease_out_cubic, fade},
    },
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
/// Segments per ring: the mask's fade varies along each one.
const SEGMENTS: usize = 96;
/// Alpha levels the fade is drawn in (one path each).
const LEVELS: usize = 16;
/// The longest step the clock takes between two frames (a late frame does not make the agents jump).
const MAX_STEP: f32 = 0.1;

/// The dials: which ring carries ticks, how many, every how many a long one; their lengths (outward) and strength.
const TICKS: [(usize, usize, usize); 2] = [(2, 72, 6), (4, 120, 10)];
const TICK: f32 = 5.;
const TICK_LONG: f32 = 12.;
const TICK_ALPHA: f32 = 0.8;
/// The dashed orbits: radius, the ring they open with, how many dashes, seconds per turn (negative: anticlockwise).
const DASHED: [(f32, usize, usize, f32); 2] = [(255., 2, 96, 360.), (470., 4, 140, -480.)];
/// How much of each dash's share of the circle is drawn, and how strong the dashes are.
const DASH_FILL: f32 = 0.42;
const DASH_ALPHA: f32 = 0.7;
/// An agent's trail: how far behind it reaches (degrees), in how many steps, and how strong it starts.
const TRAIL_DEG: f32 = 18.;
const TRAIL_STEPS: usize = 9;
const TRAIL_ALPHA: f32 = 0.32;
/// An agent dot's strength, and its soft halo (radius times the dot's, strength).
const AGENT_ALPHA: f32 = 0.4;
const HALO: f32 = 2.6;
const HALO_ALPHA: f32 = 0.07;
/// The ping: every how many seconds, how long it travels, from and to which radius, how strong at most.
const PING_EVERY: f32 = 10.;
const PING_S: f32 = 4.5;
const PING_FROM: f32 = 60.;
const PING_TO: f32 = 560.;
const PING_ALPHA: f32 = 0.35;
const PING_SEGMENTS: usize = 72;
/// The motes: how many, the seed that places them, the calm radius around the centre none falls in, their strength,
/// and how much more than the orbits they lean with the pointer (nearer).
const MOTES: usize = 56;
const MOTE_SEED: u64 = 0x2026_1117;
const MOTE_CALM: f32 = 120.;
const MOTE_ALPHA: f32 = 0.45;
const MOTE_DEPTH: f32 = 1.6;
/// The pointer's lean: how far at most (SVG units, the other way from the pointer), and how fast it follows (seconds).
const PARALLAX: f32 = 9.;
const PARALLAX_S: f32 = 0.45;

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
/// The first run's stages: how long a ring takes to open or close and the set to zoom, and the agent (of `AGENTS`)
/// that becomes the person's first agent, with its face's radius (SVG units).
const STAGE_S: f32 = 0.9;
const GUEST: usize = 1;
const GUEST_R: f32 = 14.;

pub struct Orbit {
    /// Seconds of motion so far: it runs only while the set moves, so the motion resumes where it stopped.
    clock: f32,
    /// When the last moving frame drew (None while still).
    last: Option<Instant>,
    /// The orbits open out of the centre when it appears.
    opening: bool,
    /// The agents are faces in their hues (popping in after the orbits), not accent dots.
    faces: bool,
    /// How much of the set shows: from, to, since when.
    dim: (f32, f32, Instant),
    /// How many orbits show (the first run opens one more per step) and how near the set is: from, to, since when.
    rings: (f32, f32, Instant),
    zoom: (f32, f32, Instant),
    /// The person's first agent: one of the agents drawn as a face in this colour (the first run's last step).
    guest: Option<Rgba>,
    /// The next ambient frame, while one is due.
    frame: Option<Task<()>>,
    /// Draws again when the window gains or loses focus (subscribed on the first draw).
    activation: Option<Subscription>,
    /// The pointer's lean, written by the paint's mouse listener.
    lean: Rc<Cell<Lean>>,
    /// The lines that never move (rings, dials, spokes), built once per size.
    statics: Rc<RefCell<Option<Statics>>>,
}

impl Orbit {
    pub fn new(cx: &mut Context<Self>) -> Self {
        Self {
            clock: 0.,
            last: None,
            opening: false,
            faces: false,
            dim: (1., 1., cx.background_executor().now()),
            rings: (RINGS.len() as f32, RINGS.len() as f32, cx.background_executor().now()),
            zoom: (1., 1., cx.background_executor().now()),
            guest: None,
            frame: None,
            activation: None,
            lean: Rc::default(),
            statics: Rc::default(),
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
            let now = cx.background_executor().now();
            self.dim = (self.shown(now), to, now);
            cx.notify();
        }
    }

    /// How much of the set shows at `now` (the executor's clock, which tests drive).
    fn shown(&self, now: Instant) -> f32 {
        eased(self.dim, now, DIM_S)
    }

    /// Eases to `rings` orbits shown (0..5, one more per first-run step) and `zoom` (1: as drawn).
    pub fn stage(&mut self, rings: usize, zoom: f32, cx: &mut Context<Self>) {
        let now = cx.background_executor().now();
        let rings = rings.min(RINGS.len()) as f32;
        if (self.rings.1 - rings).abs() > f32::EPSILON {
            self.rings = (eased(self.rings, now, STAGE_S), rings, now);
            cx.notify();
        }
        if (self.zoom.1 - zoom).abs() > f32::EPSILON {
            self.zoom = (eased(self.zoom, now, STAGE_S), zoom, now);
            cx.notify();
        }
    }

    /// The person's first agent, as a face in `hue` on its orbit (None: the plain dot again). It appears whole: the
    /// first run flies the face there first.
    pub fn guest(&mut self, hue: Option<Rgba>, cx: &mut Context<Self>) {
        if self.guest != hue {
            self.guest = hue;
            cx.notify();
        }
    }

    /// Where the first agent's face is now in a `w`×`h` box (its centre, in the box's pixels) and its radius in pixels:
    /// the first run lands its flying face exactly there.
    pub fn guest_at(&self, w: f32, h: f32, now: Instant, still: bool) -> ((f32, f32), f32) {
        let zoom = if still {
            self.zoom.1
        } else {
            eased(self.zoom, now, STAGE_S)
        };
        let geo = Geo::new(w, h, zoom);
        let (r, start, _, turn) = AGENTS[GUEST];
        let (x, y) = geo.to_box(agent_at(r, start, turn, if still { 0. } else { self.clock }));
        let lean = if still { (0., 0.) } else { self.lean.get().now };
        let shift = PARALLAX * geo.scale;
        ((x - lean.0 * shift, y - lean.1 * shift), GUEST_R * geo.scale)
    }

    /// A stage or zoom is still easing at `now`.
    fn staging(&self, now: Instant) -> bool {
        [self.rings, self.zoom]
            .iter()
            .any(|(from, to, at)| from != to && now.saturating_duration_since(*at).as_secs_f32() < STAGE_S)
    }

    /// An ambient frame is due (tests: nothing is scheduled while the set is still).
    #[cfg(test)]
    fn scheduled(&self) -> bool {
        self.frame.is_some()
    }

    /// Moves the clock (only while live) and asks for the next frame: every display frame while the opening plays or a
    /// dim eases, else an ambient one; nothing at all while still.
    fn tick(&mut self, live: bool, now: Instant, window: &mut Window, cx: &mut Context<Self>) -> f32 {
        let dt = match (live, self.last) {
            (true, Some(last)) => now.duration_since(last).as_secs_f32().min(MAX_STEP),
            _ => 0.,
        };
        self.last = live.then_some(now);
        self.clock += dt;
        if !live {
            self.frame = None;
            return dt;
        }
        let faces_at = if self.opening { FACES_AT } else { FACES_SOON };
        let opening_done = faces_at + FACES_EACH * AGENTS.len() as f32 + FACE_POP;
        let fast = ((self.opening || self.faces) && self.clock < opening_done)
            || (self.dim.0 != self.dim.1 && now.saturating_duration_since(self.dim.2).as_secs_f32() < DIM_S)
            || self.staging(now);
        if fast {
            window.request_animation_frame();
        } else if self.frame.is_none() {
            self.frame = Some(cx.spawn(async move |this, cx| {
                cx.background_executor()
                    .timer(motion::ms(motion::AMBIENT_FRAME_MS))
                    .await;
                let _ = this.update(cx, |orbit, cx| {
                    orbit.frame = None;
                    cx.notify();
                });
            }));
        }
        dt
    }
}

impl Render for Orbit {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        crate::bind::rendered("orbit");
        if self.activation.is_none() {
            self.activation = Some(cx.observe_window_activation(window, |_, _, cx| cx.notify()));
        }
        let p = theme::palette(window);
        let still = cx.reduce_motion();
        let live = !still && window.is_window_active() && window.visibility() == WindowVisibility::Visible;
        let now = cx.background_executor().now();
        let dt = self.tick(live, now, window, cx);
        let t = if still { 0. } else { self.clock };
        let shown = if live { self.shown(now) } else { self.dim.1 };
        let faces_at = if self.opening { FACES_AT } else { FACES_SOON };
        let (rings, zoom) = if live {
            (eased(self.rings, now, STAGE_S), eased(self.zoom, now, STAGE_S))
        } else {
            (self.rings.1, self.zoom.1)
        };
        let look = Look {
            line: p.border,
            dash: p.border_strong,
            mote: p.text_muted,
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
            rings,
            zoom,
            settled: !self.staging(now) || !live,
            guest: self.guest.map(|hue| (hue, p.eye, p.bg_canvas)),
            t,
            dt,
            live,
            still,
        };
        let (lean, statics) = (self.lean.clone(), self.statics.clone());
        canvas(
            |_, _, _| (),
            move |bounds, _, window, _| paint(bounds, &look, &lean, &statics, window),
        )
        .size_full()
    }
}

/// A (from, to, since) pair eased over `secs` at `now`.
fn eased((from, to, at): (f32, f32, Instant), now: Instant, secs: f32) -> f32 {
    let k = ease_out_cubic((now.saturating_duration_since(at).as_secs_f32() / secs).min(1.));
    from + (to - from) * k
}

/// The web's mask at a point of a `w`×`h` box: how much of the drawing shows there (0..1).
fn mask(x: f32, y: f32, w: f32, h: f32) -> f32 {
    let (rx, ry) = (0.6 * w, 0.55 * h);
    if rx <= 0. || ry <= 0. {
        return 0.;
    }
    // Centred on the box, like the rings and the mark: the native splash puts its logo in the middle.
    let (dx, dy) = ((x - 0.5 * w) / rx, (y - 0.5 * h) / ry);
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

/// A point `back` degrees behind an agent on its orbit (where it was a moment ago): its trail.
fn behind(r: f32, at: f32, turn: f32, t: f32, back: f32) -> (f32, f32) {
    agent_at(r, at - back, turn, t)
}

/// The ping at `t`: its radius and how much of it shows (0..1), or None between pings (the first comes one period in).
fn ping(t: f32) -> Option<(f32, f32)> {
    if t < PING_EVERY {
        return None;
    }
    let k = (t % PING_EVERY) / PING_S;
    if k >= 1. {
        return None;
    }
    let r = PING_FROM + (PING_TO - PING_FROM) * ease_out_cubic(k);
    Some((r, (1. - k) * (k * 6.).min(1.)))
}

/// A mote of the field: where (SVG units), its radius, its twinkle's period and phase, and whether it takes the accent.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Mote {
    x: f32,
    y: f32,
    r: f32,
    period: f32,
    phase: f32,
    accent: bool,
}

/// The field, placed by `seed` (the same seed, the same field), clear of the calm centre.
fn scatter(seed: u64) -> [Mote; MOTES] {
    let mut state = seed;
    let mut next = move || {
        state = state
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (state >> 40) as f32 / (1u64 << 24) as f32
    };
    std::array::from_fn(|i| {
        loop {
            let (x, y) = ((2. * next() - 1.) * 0.95 * HALF, (2. * next() - 1.) * 0.95 * HALF);
            if x.hypot(y) < MOTE_CALM {
                continue;
            }
            break Mote {
                x,
                y,
                r: 0.8 + 0.8 * next(),
                period: 3. + 5. * next(),
                phase: TAU * next(),
                accent: i % 7 == 0,
            };
        }
    })
}

static FIELD: LazyLock<[Mote; MOTES]> = LazyLock::new(|| scatter(MOTE_SEED));

/// How much of a mote shows at `t` (0.3..1, softly).
fn twinkle(mote: &Mote, t: f32) -> f32 {
    let s = 0.5 + 0.5 * (TAU * t / mote.period + mote.phase).sin();
    0.3 + 0.7 * s * s
}

/// The pointer's lean: where it aims (each axis -1..1, from the box's centre) and where it is now.
#[derive(Clone, Copy, Default)]
struct Lean {
    aim: (f32, f32),
    now: (f32, f32),
}

/// Where the pointer at `at` aims the lean, in a box of half size `half` around `centre`: each axis clamped to -1..1.
fn aim(at: (f32, f32), centre: (f32, f32), half: (f32, f32)) -> (f32, f32) {
    let axis = |p: f32, c: f32, h: f32| if h > 0. { ((p - c) / h).clamp(-1., 1.) } else { 0. };
    (axis(at.0, centre.0, half.0), axis(at.1, centre.1, half.1))
}

/// The lean `dt` seconds on, eased toward `aim` (never past it).
fn ease_toward(now: (f32, f32), aim: (f32, f32), dt: f32) -> (f32, f32) {
    let k = 1. - (-dt.max(0.) / PARALLAX_S).exp();
    (now.0 + (aim.0 - now.0) * k, now.1 + (aim.1 - now.1) * k)
}

/// What the set is drawn with: the lines', dashes', motes' and dots' colours, the faces (their hues, the eyes, the
/// ground they cut out of the orbit) when the agents are faces, whether the opening plays, how much of it all shows,
/// and the frame's time.
struct Look {
    line: Rgba,
    dash: Rgba,
    mote: Rgba,
    accent: Rgba,
    faces: Option<([Rgba; 4], Rgba, Rgba)>,
    opening: bool,
    /// The faces pop in, from this second on.
    pop: Option<f32>,
    shown: f32,
    /// How many orbits show (fractional while one opens) and how near the set is.
    rings: f32,
    zoom: f32,
    /// No stage or zoom is easing (the still lines can be kept).
    settled: bool,
    /// The first agent's face: its hue, the eyes, the ground.
    guest: Option<(Rgba, Rgba, Rgba)>,
    t: f32,
    /// Seconds since the last moving frame (eases the lean).
    dt: f32,
    /// The set moves this frame (the pointer is followed).
    live: bool,
    /// Reduced motion: no lean.
    still: bool,
}

/// The box the set is drawn in: its size and how many pixels an SVG unit is.
#[derive(Clone, Copy)]
struct Geo {
    w: f32,
    h: f32,
    scale: f32,
}

impl Geo {
    /// "slice": the square covers the box, centred; `zoom` brings it nearer.
    fn new(w: f32, h: f32, zoom: f32) -> Self {
        Self {
            w,
            h,
            scale: w.max(h) / (2. * HALF) * zoom,
        }
    }

    /// An SVG point in the box's own pixels.
    fn to_box(self, (x, y): (f32, f32)) -> (f32, f32) {
        (self.w / 2. + x * self.scale, self.h / 2. + y * self.scale)
    }

    fn mask(self, (x, y): (f32, f32)) -> f32 {
        mask(x, y, self.w, self.h)
    }
}

/// Hairline segments grouped by how much of them the mask lets through: one path per level, in the box's pixels.
struct Levels([Option<PathBuilder>; LEVELS]);

impl Levels {
    fn new() -> Self {
        Self(std::array::from_fn(|_| None))
    }

    /// A segment between two SVG points, at `k` of what the mask lets through at its middle.
    fn segment(&mut self, geo: Geo, a: (f32, f32), b: (f32, f32), k: f32) {
        let (a, b) = (geo.to_box(a), geo.to_box(b));
        let alpha = geo.mask(((a.0 + b.0) / 2., (a.1 + b.1) / 2.)) * k;
        let level = (alpha * (LEVELS - 1) as f32).round() as usize;
        if level == 0 {
            return;
        }
        let path = self.0[level.min(LEVELS - 1)].get_or_insert_with(hairline);
        path.move_to(pt(a.0, a.1));
        path.line_to(pt(b.0, b.1));
    }

    /// An arc of radius `r` from angle `from` to `to` (radians), in `steps` segments.
    fn arc(&mut self, geo: Geo, r: f32, (from, to): (f32, f32), steps: usize, k: f32) {
        for i in 0..steps {
            let (a0, a1) = (
                from + (to - from) * i as f32 / steps as f32,
                from + (to - from) * (i + 1) as f32 / steps as f32,
            );
            self.segment(geo, (r * a0.cos(), r * a0.sin()), (r * a1.cos(), r * a1.sin()), k);
        }
    }

    /// The built paths with the alpha each is drawn at.
    fn build(self) -> Vec<(f32, Path<Pixels>)> {
        self.0
            .into_iter()
            .enumerate()
            .filter_map(|(level, path)| Some((level as f32 / (LEVELS - 1) as f32, path?.build().ok()?)))
            .collect()
    }
}

/// The lines that never move, built for one size, stage and zoom.
struct Statics {
    size: (f32, f32, f32, f32),
    paths: Vec<(f32, Path<Pixels>)>,
}

/// The rings, the dials and the spokes, each orbit opened by `open` (by its index).
fn still_lines(geo: Geo, open: &dyn Fn(usize) -> f32, frame: f32) -> Vec<(f32, Path<Pixels>)> {
    let mut levels = Levels::new();
    let grown = |n: usize| RINGS[n] * (0.55 + 0.45 * open(n));
    for n in 0..RINGS.len() {
        if open(n) > 0. {
            levels.arc(geo, grown(n), (0., TAU), SEGMENTS, open(n));
        }
    }
    // The dials: short ticks outward, a long one every few.
    for (n, count, long) in TICKS {
        if open(n) <= 0. {
            continue;
        }
        let r = grown(n);
        for i in 0..count {
            let a = i as f32 / count as f32 * TAU;
            let len = if i % long == 0 { TICK_LONG } else { TICK };
            let (c, s) = (a.cos(), a.sin());
            levels.segment(
                geo,
                (r * c, r * s),
                ((r + len) * c, (r + len) * s),
                open(n) * TICK_ALPHA,
            );
        }
    }
    // The two spokes, as the mark's arcs meet its core from opposite corners.
    for sign in [-1., 1.] {
        for i in 0..16 {
            let (f0, f1) = (i as f32 / 16., (i + 1) as f32 / 16.);
            let along = |f: f32| sign * (420. - 340. * f);
            levels.segment(geo, (along(f0), along(f0)), (along(f1), along(f1)), frame);
        }
    }
    levels.build()
}

fn hairline() -> PathBuilder {
    PathBuilder::stroke(px(1.))
}

fn pt(x: f32, y: f32) -> Point<Pixels> {
    point(px(x), px(y))
}

/// A disc of radius `r` (px) around `c`.
fn disc(c: Point<Pixels>, r: f32, color: Rgba) -> PaintQuad {
    fill(Bounds::centered_at(c, size(px(2. * r), px(2. * r))), color).corner_radii(px(r))
}

/// `path` moved by `by` (the box's origin and the lean): a kept path is drawn anywhere without being built again.
fn moved(mut path: Path<Pixels>, by: Point<Pixels>) -> Path<Pixels> {
    for vertex in &mut path.vertices {
        vertex.xy_position += by;
    }
    path.bounds.origin += by;
    path
}

fn paint_lines(paths: &[(f32, Path<Pixels>)], color: Rgba, k: f32, by: Point<Pixels>, window: &mut Window) {
    for (alpha, path) in paths {
        window.paint_path(moved(path.clone(), by), fade(color, alpha * k));
    }
}

fn paint(
    bounds: Bounds<Pixels>,
    look: &Look,
    lean: &Rc<Cell<Lean>>,
    statics: &RefCell<Option<Statics>>,
    window: &mut Window,
) {
    let (w, h) = (f32::from(bounds.size.width), f32::from(bounds.size.height));
    if w <= 0. || h <= 0. || look.shown <= 0. {
        return;
    }
    let (t, shown) = (look.t, look.shown);
    let geo = Geo::new(w, h, look.zoom);
    // How far each orbit has opened: the opening's sweep (1 when there is none), times the stage's share of it.
    let opened = |i: usize| {
        if look.opening {
            ease_out_cubic(within(
                t,
                (OPEN_AT + OPEN_EACH * i as f32, OPEN_AT + OPEN_EACH * i as f32 + OPEN_MS),
            ))
        } else {
            1.
        }
    };
    let open = |i: usize| opened(i) * (look.rings - i as f32).clamp(0., 1.);
    // The frame around the orbits (motes, spokes, their dots) comes with the opening, whatever the stage.
    let frame = opened(RINGS.len() - 1);

    // The lean: eased toward where the pointer last aimed, which a listener for this frame keeps up to date.
    if look.live {
        let mut now = lean.get();
        now.now = ease_toward(now.now, now.aim, look.dt);
        lean.set(now);
        let (lean, origin) = (lean.clone(), bounds.origin);
        window.on_mouse_event(move |event: &MouseMoveEvent, phase, _, _| {
            if phase == DispatchPhase::Bubble {
                let at = (
                    f32::from(event.position.x - origin.x),
                    f32::from(event.position.y - origin.y),
                );
                let mut now = lean.get();
                now.aim = aim(at, (w / 2., h / 2.), (w / 2., h / 2.));
                lean.set(now);
            }
        });
    }
    let leaned = if look.still { (0., 0.) } else { lean.get().now };
    let (ox, oy) = (f32::from(bounds.origin.x), f32::from(bounds.origin.y));
    // Where the box's (0, 0) lands for a layer `depth` deep in the lean (the pointer pushes the set the other way).
    let base = |depth: f32| {
        (
            ox - leaned.0 * PARALLAX * geo.scale * depth,
            oy - leaned.1 * PARALLAX * geo.scale * depth,
        )
    };
    let (bx, by) = base(1.);
    let at = |(x, y): (f32, f32)| pt(bx + x, by + y);

    // The motes, furthest back.
    let (mx, my) = base(MOTE_DEPTH);
    let motes = frame;
    for mote in FIELD.iter() {
        let (x, y) = geo.to_box((mote.x, mote.y));
        let alpha = geo.mask((x, y)) * MOTE_ALPHA * twinkle(mote, t) * motes * shown;
        if alpha <= 0. {
            continue;
        }
        let color = if mote.accent { look.accent } else { look.mote };
        window.paint_quad(disc(
            pt(mx + x, my + y),
            (mote.r * geo.scale).max(0.6),
            fade(color, alpha),
        ));
    }

    // The lines that never move: kept once every orbit is open, built per frame while they open.
    let settled = look.settled && (0..RINGS.len()).all(|n| opened(n) >= 1.);
    let key = (w, h, look.rings, look.zoom);
    let mut kept = statics.borrow_mut();
    if settled && kept.as_ref().is_none_or(|k| k.size != key) {
        *kept = Some(Statics {
            size: key,
            paths: still_lines(geo, &open, frame),
        });
    }
    let opening;
    let lines = match kept.as_ref() {
        Some(k) if settled => &k.paths,
        _ => {
            opening = still_lines(geo, &open, frame);
            &opening
        }
    };
    paint_lines(lines, look.line, shown, at((0., 0.)), window);
    drop(kept);

    // The dashed orbits, turning.
    let mut dashes = Levels::new();
    for (r, n, count, turn) in DASHED {
        if open(n) <= 0. {
            continue;
        }
        let r = r * (0.55 + 0.45 * open(n));
        let spin = TAU * (t / turn).fract();
        for i in 0..count {
            let from = spin + i as f32 / count as f32 * TAU;
            dashes.arc(geo, r, (from, from + DASH_FILL / count as f32 * TAU), 2, open(n));
        }
    }
    paint_lines(&dashes.build(), look.dash, DASH_ALPHA * shown, at((0., 0.)), window);

    // The ping, out of the centre.
    if let Some((r, k)) = ping(t) {
        let mut ring = Levels::new();
        ring.arc(geo, r, (0., TAU), PING_SEGMENTS, 1.);
        paint_lines(&ring.build(), look.accent, PING_ALPHA * k * shown, at((0., 0.)), window);
    }

    let dot = |window: &mut Window, (x, y): (f32, f32), r: f32, opacity: f32| {
        let p = geo.to_box((x, y));
        let alpha = geo.mask(p) * opacity * shown;
        if alpha <= 0. {
            return;
        }
        let r = (r * geo.scale).max(1.);
        window.paint_quad(disc(at(p), r, fade(look.accent, alpha)));
    };
    let ends = frame;
    dot(window, (-300., -300.), 4., 0.35 * ends);
    dot(window, (300., 300.), 4., 0.35 * ends);
    // The person's first agent, on its orbit (the first run's last step): whole, as the flying face left it.
    if let Some((hue, eye, ground)) = look.guest {
        let (r, start, _, turn) = AGENTS[GUEST];
        let p = geo.to_box(agent_at(r, start, turn, t));
        face(
            window,
            at(p),
            GUEST_R * geo.scale,
            5. * geo.scale,
            (hue, eye, ground),
            shown,
        );
    }
    let Some((hues, eye, ground)) = look.faces else {
        // The agents: a soft halo, the dot, and a trail fading behind it along its orbit.
        for (i, (r, start, size, turn)) in AGENTS.into_iter().enumerate() {
            if i == GUEST && look.guest.is_some() {
                continue;
            }
            let here = agent_at(r, start, turn, t);
            dot(window, here, size * HALO, HALO_ALPHA);
            dot(window, here, size, AGENT_ALPHA);
            let fade_here = geo.mask(geo.to_box(here)) * TRAIL_ALPHA * shown;
            if fade_here <= 0. {
                continue;
            }
            for s in 0..TRAIL_STEPS {
                let step = |s: usize| geo.to_box(behind(r, start, turn, t, TRAIL_DEG * s as f32 / TRAIL_STEPS as f32));
                let mut path = hairline();
                path.move_to(at(step(s)));
                path.line_to(at(step(s + 1)));
                let k = 1. - s as f32 / TRAIL_STEPS as f32;
                if let Ok(path) = path.build() {
                    window.paint_path(path, fade(look.accent, fade_here * k * k));
                }
            }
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
        let p = geo.to_box(agent_at(r, start, turn, t));
        // Faces stay vivid: only the very edge of the mask fades them.
        let alpha = (geo.mask(p) * 4.).min(1.) * shown;
        let radius = FACE_R * geo.scale * grown;
        if alpha <= 0. || radius <= 0.5 {
            continue;
        }
        face(window, at(p), radius, 5. * geo.scale, (hues[i], eye, ground), alpha);
    }
}

/// A face at `c`: a disc of the hue (cut out of the orbit by a ring of the ground `cut` px wide) with two eyes.
fn face(
    window: &mut Window,
    c: Point<Pixels>,
    radius: f32,
    cut: f32,
    (hue, eye, ground): (Rgba, Rgba, Rgba),
    alpha: f32,
) {
    window.paint_quad(disc(c, radius + cut, fade(ground, alpha)));
    window.paint_quad(disc(c, radius, fade(hue, alpha)));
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

#[cfg(test)]
mod tests {
    use super::{
        HALF, MOTE_CALM, MOTE_SEED, PING_EVERY, PING_FROM, PING_S, agent_at, aim, behind, ease_toward, mask, ping,
        scatter, twinkle,
    };

    #[test]
    fn the_mask_is_quiet_in_the_middle_full_around_it_and_gone_at_the_edges() {
        let (w, h) = (1000., 400.);
        assert!((mask(500., 200., w, h) - 0.25).abs() < 1e-4);
        assert!(mask(500. + 0.35 * 600., 200., w, h) > 0.99);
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

    #[test]
    fn a_trail_lies_where_its_agent_just_was() {
        let (r, start, turn, t) = (300., 40., 200., 50.);
        assert_eq!(behind(r, start, turn, t, 0.), agent_at(r, start, turn, t));
        // 18 degrees behind on a 200 s turn is where the agent was 10 s ago.
        let (x, y) = behind(r, start, turn, t, 18.);
        let (ex, ey) = agent_at(r, start, turn, t - 10.);
        assert!((x - ex).abs() < 1e-2 && (y - ey).abs() < 1e-2);
    }

    #[test]
    fn the_ping_comes_once_a_period_grows_and_fades_out() {
        assert_eq!(ping(0.), None, "no ping in the first period");
        assert_eq!(ping(PING_EVERY - 0.1), None);
        let (r0, a0) = ping(PING_EVERY).expect("a ping as the period turns");
        assert!((r0 - PING_FROM).abs() < 1e-3 && a0 < 1e-3, "it starts small and unseen");
        let (r1, a1) = ping(PING_EVERY + PING_S / 4.).expect("travelling");
        let (r2, a2) = ping(PING_EVERY + PING_S * 0.9).expect("nearly gone");
        assert!(r1 > r0 && r2 > r1, "it only grows");
        assert!(a1 > a2 && a1 <= 1., "it fades as it grows");
        assert_eq!(
            ping(PING_EVERY + PING_S + 0.1),
            None,
            "and is gone until the next period"
        );
        assert!(ping(2. * PING_EVERY + 0.5).is_some());
    }

    #[test]
    fn the_motes_are_the_same_for_a_seed_inside_the_square_and_clear_of_the_centre() {
        let field = scatter(MOTE_SEED);
        assert_eq!(field, scatter(MOTE_SEED));
        assert_ne!(field, scatter(MOTE_SEED + 1));
        for mote in field {
            assert!(mote.x.abs() <= HALF && mote.y.abs() <= HALF);
            assert!(mote.x.hypot(mote.y) >= MOTE_CALM);
            for t in [0., 1.3, 7.9] {
                let k = twinkle(&mote, t);
                assert!((0.3..=1.).contains(&k), "a mote never goes out nor glares: {k}");
            }
        }
        assert!(field.iter().any(|m| m.accent) && field.iter().any(|m| !m.accent));
    }

    #[test]
    fn the_lean_is_clamped_and_eases_without_overshooting() {
        assert_eq!(aim((10_000., -10_000.), (500., 200.), (500., 200.)), (1., -1.));
        assert_eq!(aim((750., 200.), (500., 200.), (500., 200.)), (0.5, 0.));
        assert_eq!(aim((5., 5.), (0., 0.), (0., 0.)), (0., 0.), "an empty box aims nowhere");
        assert_eq!(ease_toward((0., 0.), (1., -1.), 0.), (0., 0.), "no time, no move");
        let mut now = (0., 0.);
        for _ in 0..200 {
            let next = ease_toward(now, (1., -1.), 1. / 30.);
            assert!(next.0 >= now.0 && next.0 <= 1. && next.1 <= now.1 && next.1 >= -1.);
            now = next;
        }
        assert!((now.0 - 1.).abs() < 1e-3, "it arrives");
    }
}

/// The idle rule (AGENTS.md rule 6): the backdrop schedules frames only while its window is active and motion is not
/// reduced, and its frames draw it alone.
#[cfg(test)]
mod frames {
    use std::time::Duration;

    use gpui_kit::{
        AnyWindowHandle, AppContext as _, Context, Entity, IntoElement, ParentElement as _, Render, Styled,
        TestAppContext, VisualTestContext, Window, div,
    };

    use super::Orbit;
    use crate::{bind::counts, state::prefs::Prefs};

    /// The screen under the backdrop: it counts its draws as "orbit-host".
    struct Host(Entity<Orbit>);

    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            crate::bind::rendered("orbit-host");
            div().size_full().child(self.0.clone())
        }
    }

    fn open(cx: &mut TestAppContext, reduce_motion: bool) -> (AnyWindowHandle, Entity<Orbit>) {
        cx.update(|cx| {
            gpui_kit::init(cx);
            crate::theme::install(cx);
            cx.set_global(Prefs::default());
            cx.set_reduce_motion(reduce_motion);
        });
        let host = cx.add_window(|_, cx| Host(cx.new(Orbit::new)));
        let window: AnyWindowHandle = host.into();
        let orbit = host.read_with(cx, |h, _| h.0.clone()).expect("the window is open");
        cx.update_window(window, |_, window, _| window.activate_window())
            .expect("the window is open");
        cx.run_until_parked();
        (window, orbit)
    }

    /// One frame: what changed draws again.
    fn frame(cx: &mut TestAppContext, window: AnyWindowHandle) {
        cx.update_window(window, |_, window, cx| window.draw(cx).clear(cx))
            .expect("the window is open");
    }

    /// `seconds` of the clock, drawing the window whenever something asked for it (as the app does).
    fn run(cx: &mut TestAppContext, window: AnyWindowHandle, seconds: u64) {
        for _ in 0..seconds * 30 {
            cx.executor().advance_clock(Duration::from_millis(33));
            cx.run_until_parked();
            frame(cx, window);
        }
    }

    #[gpui_kit::test]
    async fn an_active_window_animates_the_orbit_alone_at_a_capped_rate(cx: &mut TestAppContext) {
        let (window, orbit) = open(cx, false);
        frame(cx, window);
        assert!(
            orbit.read_with(cx, |o, _| o.scheduled()),
            "a live backdrop asks for its next frame"
        );
        let (host, drawn) = (counts::of("orbit-host"), counts::of("orbit"));
        run(cx, window, 2);
        let (host, drawn) = (counts::of("orbit-host") - host, counts::of("orbit") - drawn);
        eprintln!("ORBIT two seconds: orbit {drawn}, host {host}");
        assert!(drawn >= 20, "it moves: {drawn} frames in two seconds");
        assert!(drawn <= 62, "about 30 a second at most: {drawn}");
        assert_eq!(host, 0, "the screen under it never draws for its motion");
    }

    #[gpui_kit::test]
    async fn an_inactive_window_schedules_no_orbit_frame(cx: &mut TestAppContext) {
        let (window, orbit) = open(cx, false);
        frame(cx, window);
        VisualTestContext::from_window(window, cx).deactivate_window();
        // The frame already due lands, sees the window inactive, and asks for nothing more.
        run(cx, window, 1);
        assert!(!orbit.read_with(cx, |o, _| o.scheduled()), "nothing is due");
        let drawn = counts::of("orbit");
        run(cx, window, 10);
        assert_eq!(counts::of("orbit") - drawn, 0, "ten idle seconds draw nothing");
        let clock = orbit.read_with(cx, |o, _| o.clock);

        // Focus again: it resumes where it stopped.
        cx.update_window(window, |_, window, _| window.activate_window())
            .expect("the window is open");
        run(cx, window, 1);
        assert!(orbit.read_with(cx, |o, _| o.scheduled()), "focus resumes the motion");
        let resumed = orbit.read_with(cx, |o, _| o.clock) - clock;
        assert!(resumed < 1.5, "the clock skipped the idle time: {resumed}s");
    }

    #[gpui_kit::test]
    async fn reduced_motion_draws_a_still_orbit_and_schedules_nothing(cx: &mut TestAppContext) {
        let (window, orbit) = open(cx, true);
        frame(cx, window);
        run(cx, window, 1);
        assert!(!orbit.read_with(cx, |o, _| o.scheduled()));
        let drawn = counts::of("orbit");
        run(cx, window, 10);
        assert_eq!(counts::of("orbit") - drawn, 0, "a still backdrop draws once and rests");
        assert_eq!(orbit.read_with(cx, |o, _| o.clock), 0., "its clock never ran");
    }
}
