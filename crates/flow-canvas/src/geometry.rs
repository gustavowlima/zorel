//! The canvas's own points, sizes and rectangles, in f32: canvas units on the canvas, screen pixels on the screen. They
//! have GPUI's shape and no GPUI in them; `convert.rs` maps them to and from GPUI's types, field for field.

/// A position.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

pub const fn point(x: f32, y: f32) -> Point {
    Point { x, y }
}

/// A width and a height.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Size {
    pub width: f32,
    pub height: f32,
}

pub const fn size(width: f32, height: f32) -> Size {
    Size { width, height }
}

/// A rectangle: its top-left corner and its size.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bounds {
    pub origin: Point,
    pub size: Size,
}

impl Bounds {
    pub const fn new(origin: Point, size: Size) -> Self {
        Self { origin, size }
    }
}
