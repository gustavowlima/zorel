//! An edge's route between two handles, in canvas units: a cubic curve or right-angled steps. The canvas draws it;
//! hit-testing and labels read it here.

use crate::geometry::{Point, point};

use crate::graph::{Side, distance};

/// How an edge is drawn.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum EdgeKind {
    /// A cubic curve leaving and arriving along each handle's side.
    #[default]
    Bezier,
    /// Right-angled segments with rounded corners.
    SmoothStep,
}

/// How far a step route first leaves its handle (canvas units).
const STEP_OUT: f32 = 20.;
const SAMPLES: usize = 24;

/// An edge's route.
#[derive(Clone, Debug, PartialEq)]
pub enum EdgePath {
    /// From, first control, second control, to.
    Cubic([Point; 4]),
    /// Corner points, first to last.
    Polyline(Vec<Point>),
}

impl EdgePath {
    pub fn new(kind: EdgeKind, from: Point, from_side: Side, to: Point, to_side: Side) -> Self {
        match kind {
            EdgeKind::Bezier => {
                let reach = (distance(from, to) * 0.4).clamp(24., 180.);
                let (a, b) = (from_side.normal(), to_side.normal());
                Self::Cubic([
                    from,
                    point(from.x + a.x * reach, from.y + a.y * reach),
                    point(to.x + b.x * reach, to.y + b.y * reach),
                    to,
                ])
            }
            EdgeKind::SmoothStep => Self::Polyline(step(from, from_side, to, to_side)),
        }
    }

    /// Points along the route, ends included.
    pub fn points(&self) -> Vec<Point> {
        match self {
            Self::Polyline(p) => p.clone(),
            Self::Cubic(c) => (0..=SAMPLES).map(|i| cubic(c, i as f32 / SAMPLES as f32)).collect(),
        }
    }

    /// The shortest distance from a point to the route.
    pub fn distance_to(&self, p: Point) -> f32 {
        self.points()
            .windows(2)
            .map(|w| segment_distance(p, w[0], w[1]))
            .fold(f32::INFINITY, f32::min)
    }

    /// The route's middle (by length), where its label goes.
    pub fn midpoint(&self) -> Point {
        if let Self::Cubic(c) = self {
            return cubic(c, 0.5);
        }
        self.point_at(0.5)
    }

    /// The point `fraction` (0–1) of the way along the route, by length.
    pub fn point_at(&self, fraction: f32) -> Point {
        let pts = self.points();
        let total: f32 = pts.windows(2).map(|w| distance(w[0], w[1])).sum();
        let mut left = total * fraction.clamp(0., 1.);
        for w in pts.windows(2) {
            let d = distance(w[0], w[1]);
            if d >= left && d > 0. {
                let t = left / d;
                return point(w[0].x + (w[1].x - w[0].x) * t, w[0].y + (w[1].y - w[0].y) * t);
            }
            left -= d;
        }
        pts.first().copied().unwrap_or(point(0., 0.))
    }
}

fn cubic(c: &[Point; 4], t: f32) -> Point {
    let u = 1. - t;
    let (a, b, cc, d) = (u * u * u, 3. * u * u * t, 3. * u * t * t, t * t * t);
    point(
        a * c[0].x + b * c[1].x + cc * c[2].x + d * c[3].x,
        a * c[0].y + b * c[1].y + cc * c[2].y + d * c[3].y,
    )
}

fn segment_distance(p: Point, a: Point, b: Point) -> f32 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let len = dx * dx + dy * dy;
    if len == 0. {
        return distance(p, a);
    }
    let t = (((p.x - a.x) * dx + (p.y - a.y) * dy) / len).clamp(0., 1.);
    distance(p, point(a.x + dx * t, a.y + dy * t))
}

fn vertical(side: Side) -> bool {
    matches!(side, Side::Top | Side::Bottom)
}

/// Right-angled corners from one handle to the other: out of each handle first, then across through the middle.
fn step(from: Point, from_side: Side, to: Point, to_side: Side) -> Vec<Point> {
    let (a, b) = (from_side.normal(), to_side.normal());
    let s = point(from.x + a.x * STEP_OUT, from.y + a.y * STEP_OUT);
    let t = point(to.x + b.x * STEP_OUT, to.y + b.y * STEP_OUT);
    let middle = match (vertical(from_side), vertical(to_side)) {
        (true, true) => {
            let y = (s.y + t.y) / 2.;
            vec![point(s.x, y), point(t.x, y)]
        }
        (false, false) => {
            let x = (s.x + t.x) / 2.;
            vec![point(x, s.y), point(x, t.y)]
        }
        (true, false) => vec![point(s.x, t.y)],
        (false, true) => vec![point(t.x, s.y)],
    };
    let mut pts = vec![from, s];
    pts.extend(middle);
    pts.extend([t, to]);
    pts.dedup_by(|x, y| distance(*x, *y) < 0.01);
    // Drop points in the middle of a straight run (a corner that isn't one).
    let mut out: Vec<Point> = Vec::with_capacity(pts.len());
    for p in pts {
        if out.len() >= 2 {
            let (a, b) = (out[out.len() - 2], out[out.len() - 1]);
            let cross = (b.x - a.x) * (p.y - b.y) - (b.y - a.y) * (p.x - b.x);
            if cross.abs() < 0.01 {
                out.pop();
            }
        }
        out.push(p);
    }
    out
}

#[cfg(test)]
mod tests {
    use crate::geometry::point;

    use super::{EdgeKind, EdgePath};
    use crate::graph::Side;

    #[test]
    fn a_curve_leaves_and_arrives_along_its_sides() {
        let EdgePath::Cubic(c) = EdgePath::new(
            EdgeKind::Bezier,
            point(0., 0.),
            Side::Bottom,
            point(0., 200.),
            Side::Top,
        ) else {
            panic!("a curve")
        };
        assert_eq!(c[1].x, 0.);
        assert!(c[1].y > 0. && c[2].y < 200.);
        let path = EdgePath::new(
            EdgeKind::Bezier,
            point(0., 0.),
            Side::Bottom,
            point(0., 200.),
            Side::Top,
        );
        assert!(path.distance_to(point(0., 100.)) < 0.5);
        assert!(path.distance_to(point(30., 100.)) > 25.);
        assert!((path.midpoint().y - 100.).abs() < 0.5);
    }

    #[test]
    fn steps_turn_at_right_angles_through_the_middle() {
        let path = EdgePath::new(
            EdgeKind::SmoothStep,
            point(0., 0.),
            Side::Bottom,
            point(100., 200.),
            Side::Top,
        );
        let EdgePath::Polyline(pts) = &path else {
            panic!("corners")
        };
        assert_eq!(
            pts,
            &vec![point(0., 0.), point(0., 100.), point(100., 100.), point(100., 200.)]
        );
        for w in pts.windows(2) {
            assert!(w[0].x == w[1].x || w[0].y == w[1].y, "only right angles");
        }
        assert_eq!(path.midpoint(), point(50., 100.));
        // Straight down: no corners at all.
        let straight = EdgePath::new(
            EdgeKind::SmoothStep,
            point(0., 0.),
            Side::Bottom,
            point(0., 200.),
            Side::Top,
        );
        assert_eq!(straight, EdgePath::Polyline(vec![point(0., 0.), point(0., 200.)]));
    }
}
