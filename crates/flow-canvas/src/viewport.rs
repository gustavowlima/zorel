//! Where the canvas looks: a pan offset and a zoom. Canvas coordinates are the graph's own (a node's position); screen
//! coordinates are the canvas element's, origin at its top-left corner. `screen = canvas * zoom + offset`.

use crate::geometry::{Bounds, Point, Size, point, size};

const MIN_ZOOM: f32 = 0.2;
const MAX_ZOOM: f32 = 2.0;

/// The visible part of the canvas: `offset` (screen pixels) and `zoom` (screen pixels per canvas unit).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Viewport {
    offset: Point,
    zoom: f32,
}

impl Default for Viewport {
    fn default() -> Self {
        Self {
            offset: point(0., 0.),
            zoom: 1.,
        }
    }
}

impl Viewport {
    /// A view at `offset` and `zoom` (clamped to 0.2–2).
    pub fn new(offset: Point, zoom: f32) -> Self {
        Self {
            offset,
            zoom: clamp(zoom),
        }
    }

    pub fn offset(&self) -> Point {
        self.offset
    }

    pub fn zoom(&self) -> f32 {
        self.zoom
    }

    /// A canvas point on the screen.
    pub fn to_screen(&self, p: Point) -> Point {
        point(p.x * self.zoom + self.offset.x, p.y * self.zoom + self.offset.y)
    }

    /// A screen point on the canvas.
    pub fn to_canvas(&self, p: Point) -> Point {
        point((p.x - self.offset.x) / self.zoom, (p.y - self.offset.y) / self.zoom)
    }

    /// A canvas rectangle on the screen.
    pub fn rect_to_screen(&self, r: Bounds) -> Bounds {
        Bounds::new(
            self.to_screen(r.origin),
            size(r.size.width * self.zoom, r.size.height * self.zoom),
        )
    }

    /// The canvas rectangle a screen area of `screen` size shows.
    pub fn visible(&self, screen: Size) -> Bounds {
        Bounds::new(
            self.to_canvas(point(0., 0.)),
            size(screen.width / self.zoom, screen.height / self.zoom),
        )
    }

    /// Moved by `delta` screen pixels.
    pub fn panned(&self, delta: Point) -> Self {
        Self {
            offset: point(self.offset.x + delta.x, self.offset.y + delta.y),
            zoom: self.zoom,
        }
    }

    /// Zoomed by `factor` keeping the canvas point under `anchor` (a screen point) where it is: the pointer, a pinch's
    /// centre, or the middle of the screen for buttons.
    pub fn zoomed_at(&self, anchor: Point, factor: f32) -> Self {
        let zoom = clamp(self.zoom * factor);
        let under = self.to_canvas(anchor);
        Self {
            zoom,
            offset: point(anchor.x - under.x * zoom, anchor.y - under.y * zoom),
        }
    }

    /// The view that shows `content` (canvas units) whole and centred on a `screen` area, `padding` screen pixels from
    /// its edges, never zoomed past 1 (a small graph stays at its size).
    pub fn fitting(&self, content: Bounds, screen: Size, padding: f32) -> Self {
        let room = size(
            (screen.width - 2. * padding).max(1.),
            (screen.height - 2. * padding).max(1.),
        );
        let fit = (room.width / content.size.width.max(1.))
            .min(room.height / content.size.height.max(1.))
            .min(1.);
        let zoom = clamp(fit);
        let centre = point(
            content.origin.x + content.size.width / 2.,
            content.origin.y + content.size.height / 2.,
        );
        Self {
            zoom,
            offset: point(
                screen.width / 2. - centre.x * zoom,
                screen.height / 2. - centre.y * zoom,
            ),
        }
    }

    /// The view `t` (0–1) of the way from `self` to `to`, for an animated move.
    pub fn lerp(&self, to: &Self, t: f32) -> Self {
        let t = t.clamp(0., 1.);
        Self {
            offset: point(
                self.offset.x + (to.offset.x - self.offset.x) * t,
                self.offset.y + (to.offset.y - self.offset.y) * t,
            ),
            zoom: self.zoom + (to.zoom - self.zoom) * t,
        }
    }
}

fn clamp(zoom: f32) -> f32 {
    zoom.clamp(MIN_ZOOM, MAX_ZOOM)
}

#[cfg(test)]
mod tests {
    use crate::geometry::{Bounds, point, size};

    use super::Viewport;

    #[test]
    fn screen_and_canvas_are_inverse() {
        let v = Viewport::new(point(40., -10.), 1.5);
        let p = point(12., 7.);
        let back = v.to_canvas(v.to_screen(p));
        assert!((back.x - p.x).abs() < 1e-4 && (back.y - p.y).abs() < 1e-4);
        assert_eq!(v.to_screen(point(0., 0.)), point(40., -10.));
    }

    #[test]
    fn zooming_keeps_the_point_under_the_pointer() {
        let v = Viewport::new(point(10., 20.), 1.);
        let anchor = point(300., 200.);
        let under = v.to_canvas(anchor);
        let z = v.zoomed_at(anchor, 1.5);
        assert_eq!(z.zoom(), 1.5);
        let still = z.to_screen(under);
        assert!((still.x - anchor.x).abs() < 1e-3 && (still.y - anchor.y).abs() < 1e-3);
        assert_eq!(v.zoomed_at(anchor, 100.).zoom(), 2.); // clamped
        assert_eq!(v.zoomed_at(anchor, 0.01).zoom(), 0.2);
    }

    #[test]
    fn fitting_centres_and_never_magnifies_a_small_graph() {
        let screen = size(800., 600.);
        let small = Viewport::default().fitting(Bounds::new(point(0., 0.), size(100., 50.)), screen, 40.);
        assert_eq!(small.zoom(), 1.);
        assert_eq!(small.to_screen(point(50., 25.)), point(400., 300.));
        let big = Viewport::default().fitting(Bounds::new(point(-1000., 0.), size(2000., 500.)), screen, 40.);
        assert!((big.zoom() - 720. / 2000.).abs() < 1e-4);
        let left = big.to_screen(point(-1000., 0.));
        assert!((left.x - 40.).abs() < 1e-3);
    }

    #[test]
    fn panning_and_lerp() {
        let a = Viewport::new(point(0., 0.), 1.);
        let b = Viewport::new(point(100., -50.), 2.);
        let mid = a.lerp(&b, 0.5);
        assert_eq!(mid.offset(), point(50., -25.));
        assert_eq!(mid.zoom(), 1.5);
        assert_eq!(a.lerp(&b, 2.), b); // clamped
    }
}
