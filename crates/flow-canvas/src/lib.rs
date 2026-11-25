//! A node graph canvas for GPUI, in the spirit of React Flow: the app owns the nodes' look and the graph's meaning;
//! the canvas owns the interaction.
//!
//! The core is plain Rust with no GPUI in it, always built and tested without a window: the graph ([`Graph`], its
//! [`Node`]s with their [`Handle`]s, and [`Edge`]s), edge routes, the layered layout, the [`Viewport`], the colours and
//! measures ([`FlowStyle`]) and the interaction state ([`FlowModel`]), which records what the owner must hear as
//! [`FlowEvent`]s. The `gpui` feature (on by default) adds the view: `FlowState` (an entity over a `FlowModel`),
//! `FlowCanvas` (dot backdrop, curved or stepped labelled edges, the app's nodes scaled with the zoom, handles, the
//! connection being drawn, the selection box) and `MiniMap`. Built without it, GPUI is not in the build.
//!
//! Interaction: drag the background to pan (Shift-drag draws a selection box); a mouse wheel zooms around the pointer
//! (Shift-wheel pans sideways), a trackpad's scroll pans and its pinch or Cmd/Ctrl-scroll zooms; click or Shift/Cmd-click
//! selects; drag a node (or the selection) to move it; drag from a handle to another to connect; double-click or Enter
//! opens a node; Delete asks to remove the selection; Tab/Shift-Tab walk the nodes; arrows nudge them (Shift: ten steps);
//! Cmd/Ctrl-A selects all, = and - zoom, 0 fits.
//!
//! Colours and measures come from [`FlowStyle`]; nothing here reads a theme.

mod geometry;
mod graph;
mod layout;
mod model;
mod path;
mod style;
mod viewport;

#[cfg(feature = "gpui")]
mod canvas;
#[cfg(feature = "gpui")]
mod convert;
#[cfg(feature = "gpui")]
mod minimap;
#[cfg(feature = "gpui")]
mod state;

#[cfg(feature = "gpui")]
pub use canvas::{FlowCanvas, NodeView};
pub use geometry::{Bounds, Point, Size, point, size};
pub use graph::{
    Connection, DEFAULT_NODE_SIZE, Edge, EdgeId, Graph, Handle, HandleKind, HandleRef, Node, NodeId, Side, Text,
};
pub use layout::{Spacing, layered};
#[cfg(feature = "gpui")]
pub use minimap::MiniMap;
pub use model::{Effect, FlowEvent, FlowModel, Gesture, Overlay, Pointer, Pressed, Scroll, VIEW_ANIMATION};
pub use path::{EdgeKind, EdgePath};
#[cfg(feature = "gpui")]
pub use state::FlowState;
pub use style::{FlowStyle, Hsla};
pub use viewport::Viewport;
