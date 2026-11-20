//! Conversions between the crate's plain values and GPUI's (the `gpui` feature). Points, sizes, rectangles and colours
//! are copied field for field, so a value reaches GPUI exactly as the canvas computed it. The one that is not a copy,
//! GPUI's `Rgba` into a colour, goes through GPUI's own conversion first.

use crate::{
    geometry::{Bounds, Point, Size},
    style::Hsla,
};

impl From<Point> for gpui_kit::Point<f32> {
    fn from(p: Point) -> Self {
        gpui_kit::point(p.x, p.y)
    }
}

impl From<Point> for gpui_kit::Point<gpui_kit::Pixels> {
    fn from(p: Point) -> Self {
        gpui_kit::point(gpui_kit::px(p.x), gpui_kit::px(p.y))
    }
}

impl From<gpui_kit::Point<f32>> for Point {
    fn from(p: gpui_kit::Point<f32>) -> Self {
        Self { x: p.x, y: p.y }
    }
}

impl From<Size> for gpui_kit::Size<f32> {
    fn from(s: Size) -> Self {
        gpui_kit::size(s.width, s.height)
    }
}

impl From<gpui_kit::Size<f32>> for Size {
    fn from(s: gpui_kit::Size<f32>) -> Self {
        Self {
            width: s.width,
            height: s.height,
        }
    }
}

impl From<Bounds> for gpui_kit::Bounds<f32> {
    fn from(b: Bounds) -> Self {
        Self::new(b.origin.into(), b.size.into())
    }
}

impl From<gpui_kit::Bounds<f32>> for Bounds {
    fn from(b: gpui_kit::Bounds<f32>) -> Self {
        Self::new(b.origin.into(), b.size.into())
    }
}

impl From<Hsla> for gpui_kit::Hsla {
    fn from(c: Hsla) -> Self {
        Self {
            h: c.h,
            s: c.s,
            l: c.l,
            a: c.a,
        }
    }
}

impl From<gpui_kit::Hsla> for Hsla {
    fn from(c: gpui_kit::Hsla) -> Self {
        Self {
            h: c.h,
            s: c.s,
            l: c.l,
            a: c.a,
        }
    }
}

/// The theme's colours are GPUI's `Rgba`: converted the way GPUI converts them, then copied.
impl From<gpui_kit::Rgba> for Hsla {
    fn from(c: gpui_kit::Rgba) -> Self {
        gpui_kit::Hsla::from(c).into()
    }
}

/// A canvas colour where GPUI paints one: a solid background, or a fill (the label pills).
impl From<Hsla> for gpui_kit::Background {
    fn from(c: Hsla) -> Self {
        gpui_kit::Hsla::from(c).into()
    }
}

impl From<Hsla> for gpui_kit::Fill {
    fn from(c: Hsla) -> Self {
        gpui_kit::Hsla::from(c).into()
    }
}
