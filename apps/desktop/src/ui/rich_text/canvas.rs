// The editor's canvas: the blocks, laid out by the host, inside a custom element. While the blocks prepaint, the host
// reports where each text leaf landed (`collect_leaf_geometry`), so the caret is drawn where its text is, the selection
// is painted behind it (the decorations), and the mouse and the platform's text input can be answered from the same
// frame. The element also registers the view as the focused input handler (IME and typed text) while it is painted.
use std::{cell::RefCell, collections::HashMap, ops::Range, rc::Rc};

use gpui_kit::{
    AnyElement, App, Bounds, Element, ElementId, ElementInputHandler, Entity, FocusHandle, GlobalElementId, Hsla,
    InspectorElementId, IntoElement, LayoutId, Pixels, Window,
    base::text::editor_host::{Caret, LeafGeometry, collect_leaf_geometry},
    fill, px, size,
};

use super::RichText;
use crate::ui::space;

/// The leaf layout of the last frame, shared with the view (its mouse and input answers read it).
pub type Layout = Rc<RefCell<HashMap<u64, LeafGeometry>>>;

pub struct Canvas {
    child: AnyElement,
    focus: FocusHandle,
    view: Entity<RichText>,
    /// The leaf and offset to draw the caret at, when the editor is focused.
    caret: Option<(u64, usize)>,
    /// Selection ranges per leaf key, painted behind the text.
    decorations: HashMap<u64, Vec<(Range<usize>, Hsla)>>,
    caret_color: Hsla,
    layout: Layout,
}

impl Canvas {
    pub fn new(
        child: AnyElement,
        focus: FocusHandle,
        view: Entity<RichText>,
        caret: Option<(u64, usize)>,
        decorations: HashMap<u64, Vec<(Range<usize>, Hsla)>>,
        caret_color: Hsla,
        layout: Layout,
    ) -> Self {
        Self {
            child,
            focus,
            view,
            caret,
            decorations,
            caret_color,
            layout,
        }
    }
}

impl IntoElement for Canvas {
    type Element = Self;

    fn into_element(self) -> Self::Element {
        self
    }
}

impl Element for Canvas {
    type RequestLayoutState = ();
    type PrepaintState = Option<Bounds<Pixels>>;

    fn id(&self) -> Option<ElementId> {
        None
    }

    fn source_location(&self) -> Option<&'static std::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        (self.child.request_layout(window, cx), ())
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        window: &mut Window,
        cx: &mut App,
    ) -> Self::PrepaintState {
        let decorations = std::mem::take(&mut self.decorations);
        let child = &mut self.child;
        let ((), leaves) = collect_leaf_geometry(decorations, || {
            child.prepaint(window, cx);
        });
        let caret = self.caret.and_then(|(key, at)| {
            let leaf = leaves.get(&key)?;
            let origin = leaf.position_for_caret(Caret::new(at));
            Some(Bounds::new(origin, size(px(space::X0_5 / 2.), leaf.caret_height())))
        });
        *self.layout.borrow_mut() = leaves;
        caret
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        bounds: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        caret: &mut Self::PrepaintState,
        window: &mut Window,
        cx: &mut App,
    ) {
        window.handle_input(&self.focus, ElementInputHandler::new(bounds, self.view.clone()), cx);
        self.child.paint(window, cx);
        if let Some(rect) = caret.take().filter(|_| self.focus.is_focused(window)) {
            window.paint_quad(fill(rect, self.caret_color));
        }
    }
}
