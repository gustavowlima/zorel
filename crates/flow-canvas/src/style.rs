//! How the canvas looks: every colour and measure comes from the app (its theme), none is decided here. Measures are
//! in canvas units and scale with the zoom, as the nodes do.

/// A colour as hue, saturation, lightness and alpha, each 0–1: the numbers GPUI's `Hsla` carries.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hsla {
    pub h: f32,
    pub s: f32,
    pub l: f32,
    pub a: f32,
}

/// As GPUI's `hsla`: each channel clamped to 0–1.
fn hsla(h: f32, s: f32, l: f32, a: f32) -> Hsla {
    Hsla {
        h: h.clamp(0., 1.),
        s: s.clamp(0., 1.),
        l: l.clamp(0., 1.),
        a: a.clamp(0., 1.),
    }
}

/// The canvas's colours and measures.
#[derive(Clone, Debug, PartialEq)]
#[non_exhaustive]
pub struct FlowStyle {
    pub background: Hsla,
    pub grid: Hsla,
    /// Distance between grid dots (and the snap step when snapping); `0.` hides the grid.
    pub grid_gap: f32,
    pub edge: Hsla,
    pub edge_selected: Hsla,
    pub edge_width: f32,
    /// The line drawn while connecting; turns `connection_valid` over a handle it can end on.
    pub connection: Hsla,
    pub connection_valid: Hsla,
    pub handle: Hsla,
    pub handle_border: Hsla,
    pub handle_radius: f32,
    pub selection_fill: Hsla,
    pub selection_border: Hsla,
    pub label_background: Hsla,
    pub label_text: Hsla,
}

impl Default for FlowStyle {
    /// A neutral dark look, to be replaced by the app's theme.
    fn default() -> Self {
        let accent = hsla(217. / 360., 0.91, 0.6, 1.);
        Self {
            background: hsla(220. / 360., 0.13, 0.08, 1.),
            grid: hsla(220. / 360., 0.1, 0.3, 0.5),
            grid_gap: 20.,
            edge: hsla(220. / 360., 0.1, 0.45, 1.),
            edge_selected: accent,
            edge_width: 1.5,
            connection: hsla(220. / 360., 0.1, 0.6, 1.),
            connection_valid: accent,
            handle: hsla(220. / 360., 0.13, 0.14, 1.),
            handle_border: hsla(220. / 360., 0.1, 0.55, 1.),
            handle_radius: 5.,
            selection_fill: Hsla { a: 0.12, ..accent },
            selection_border: Hsla { a: 0.7, ..accent },
            label_background: hsla(220. / 360., 0.13, 0.14, 1.),
            label_text: hsla(220. / 360., 0.1, 0.8, 1.),
        }
    }
}
