//! The GPUI entity over a [`FlowModel`]: what a flow canvas keeps between frames, with its focus handle. Every change
//! goes through the model, and what the model records (events for the owner, redraws) is sent on in the order it was
//! recorded.

use gpui_kit::{Context, EventEmitter, FocusHandle};

use crate::{
    geometry::{Point, Size},
    graph::{EdgeId, Graph, NodeId},
    layout::Spacing,
    model::{Effect, FlowEvent, FlowModel, Gesture, Overlay, Pointer, Scroll},
    viewport::Viewport,
};

/// The canvas's retained state; hold it in an `Entity` and give it to [`crate::FlowCanvas`].
pub struct FlowState<N: 'static> {
    model: FlowModel<N>,
    focus: FocusHandle,
}

impl<N: 'static> EventEmitter<FlowEvent> for FlowState<N> {}

impl<N: Clone + 'static> FlowState<N> {
    pub fn new(graph: Graph<N>, cx: &mut Context<Self>) -> Self {
        Self {
            model: FlowModel::new(graph),
            focus: cx.focus_handle(),
        }
    }

    // ---------- configuration ----------

    /// Snaps dragged nodes to a grid of `step` canvas units.
    pub fn with_snap(mut self, step: f32) -> Self {
        self.model = self.model.with_snap(step);
        self
    }

    // ---------- reading ----------

    pub fn graph(&self) -> &Graph<N> {
        self.model.graph()
    }

    pub fn focus_handle(&self) -> &FocusHandle {
        &self.focus
    }

    /// The view now (mid-glide when one is under way).
    pub fn viewport(&self) -> Viewport {
        self.model.viewport()
    }

    pub fn selected_nodes(&self) -> &[NodeId] {
        self.model.selected_nodes()
    }

    pub fn selected_edges(&self) -> &[EdgeId] {
        self.model.selected_edges()
    }

    pub fn is_selected(&self, id: &NodeId) -> bool {
        self.model.is_selected(id)
    }

    // ---------- changing ----------

    /// Changes the graph (data, nodes, edges); the selection drops what is gone.
    pub fn update_graph(&mut self, change: impl FnOnce(&mut Graph<N>), cx: &mut Context<Self>) {
        self.apply(cx, |m| m.update_graph(change));
    }

    /// Replaces the graph, keeping the view and whatever of the selection is still there.
    pub fn set_graph(&mut self, graph: Graph<N>, cx: &mut Context<Self>) {
        self.update_graph(|g| *g = graph, cx);
    }

    /// Removes nodes (with their edges) and edges: what the owner agreed to after a [`FlowEvent::DeleteRequested`].
    pub fn remove(&mut self, nodes: &[NodeId], edges: &[EdgeId], cx: &mut Context<Self>) {
        self.apply(cx, |m| m.remove(nodes, edges));
    }

    pub fn clear_selection(&mut self, cx: &mut Context<Self>) {
        self.apply(cx, FlowModel::clear_selection);
    }

    /// Lays the graph out downward by itself (layers along the flow) and fits it in view.
    pub fn arrange(&mut self, spacing: Spacing, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.arrange(spacing));
    }

    /// Shows the whole graph.
    pub fn fit_view(&mut self, cx: &mut Context<Self>) {
        self.apply(cx, FlowModel::fit_view);
    }

    /// Zooms around the middle of the canvas (the zoom buttons).
    pub fn zoom_by(&mut self, factor: f32, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.zoom_by(factor));
    }

    /// Moves the view to `to`, gliding unless animation is off.
    pub fn set_viewport(&mut self, to: Viewport, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.set_viewport(to));
    }

    // ---------- the canvas's side ----------

    pub(crate) fn screen(&self) -> Size {
        self.model.screen()
    }

    pub(crate) fn gesture(&self) -> &Gesture {
        self.model.gesture()
    }

    pub(crate) fn overlay(&self) -> Overlay {
        self.model.overlay()
    }

    pub(crate) fn measuring_all(&self) -> bool {
        self.model.measuring_all()
    }

    pub(crate) fn resized(&mut self, screen: Size, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.resized(screen));
    }

    /// Node sizes as drawn; records nothing for the owner, so it needs no context.
    pub(crate) fn measured(&mut self, sizes: Vec<(NodeId, Size)>) -> bool {
        self.model.measured(sizes)
    }

    pub(crate) fn settle(&mut self, cx: &mut Context<Self>) {
        self.apply(cx, FlowModel::settle);
    }

    /// Ends a finished glide; true while one is still under way. Records nothing for the owner.
    pub(crate) fn tick(&mut self) -> bool {
        self.model.tick()
    }

    pub(crate) fn pointer_down(&mut self, p: Pointer, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.pointer_down(p));
    }

    pub(crate) fn context_press(&mut self, position: Point, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.context_press(position));
    }

    pub(crate) fn pointer_move(&mut self, position: Point, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.pointer_move(position));
    }

    pub(crate) fn pointer_up(&mut self, cx: &mut Context<Self>) {
        self.apply(cx, FlowModel::pointer_up);
    }

    pub(crate) fn wheel(&mut self, at: Point, scroll: Scroll, shift: bool, secondary: bool, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.wheel(at, scroll, shift, secondary));
    }

    pub(crate) fn pinch(&mut self, at: Point, delta: f32, cx: &mut Context<Self>) {
        self.apply(cx, |m| m.pinch(at, delta));
    }

    /// A key while the canvas has focus; true when it was the canvas's.
    pub(crate) fn key(&mut self, key: &str, shift: bool, secondary: bool, cx: &mut Context<Self>) -> bool {
        self.apply(cx, |m| m.key(key, shift, secondary))
    }

    /// Runs a change on the model, then sends what it recorded (events, redraws) in the order it happened.
    fn apply<R>(&mut self, cx: &mut Context<Self>, change: impl FnOnce(&mut FlowModel<N>) -> R) -> R {
        let out = change(&mut self.model);
        for effect in self.model.take_effects() {
            match effect {
                Effect::Event(event) => cx.emit(event),
                Effect::Notify => cx.notify(),
            }
        }
        out
    }
}

#[cfg(all(test, feature = "gpui-tests"))]
mod tests {
    use std::{cell::RefCell, rc::Rc};

    use gpui_kit::{AppContext as _, Entity, TestAppContext};

    use super::FlowState;
    use crate::{
        geometry::{point, size},
        graph::{Graph, Node},
        model::{FlowEvent, Pointer},
    };

    /// The entity sends what its model records to its subscribers, in order: a drag selects the node, then reports
    /// where it was dropped.
    #[gpui_kit::test]
    fn the_entity_sends_what_the_model_records(cx: &mut TestAppContext) {
        let graph = Graph::new(vec![Node::new("a", point(0., 0.), ()).size(size(100., 40.))], vec![]);
        let flow: Entity<FlowState<()>> = cx.new(|cx| FlowState::new(graph, cx));
        let events = Rc::new(RefCell::new(Vec::new()));
        let seen = events.clone();
        cx.update(|cx| {
            cx.subscribe(&flow, move |_, e: &FlowEvent, _| seen.borrow_mut().push(e.clone()))
                .detach();
        });
        flow.update(cx, |f, cx| {
            f.pointer_down(
                Pointer {
                    position: point(10., 10.),
                    shift: false,
                    secondary: false,
                    clicks: 1,
                },
                cx,
            );
            f.pointer_move(point(60., 90.), cx);
            f.pointer_up(cx);
        });
        assert_eq!(
            events.borrow().as_slice(),
            &[
                FlowEvent::SelectionChanged,
                FlowEvent::NodesMoved(vec![("a".into(), point(50., 80.))]),
            ]
        );
    }
}
