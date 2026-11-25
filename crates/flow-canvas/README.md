# flow-canvas

A node graph canvas for [GPUI](https://www.gpui.rs) through gpui-kit, in the spirit of React Flow: the app owns what
the nodes look like and what the graph means; the canvas owns the interaction.

```text
cargo run -p flow-canvas --example basic
cargo test -p flow-canvas                           # every test, with the GPUI ones
cargo test -p flow-canvas --no-default-features     # the core alone: no GPUI in the build
```

## Shape

Two layers. The core (always built, no GPUI) is the graph, the routes, the layout, the view maths, the colours and the
interaction state. The `gpui` feature (on by default) adds the entity, the element and the minimap.

| Piece | What it is |
|---|---|
| `Graph<N, E>` | `Node<N>`s (position, the app's data, `Handle`s on their sides) and `Edge<E>`s (source and target handles, kind, label, animated). Plain data, tested alone. |
| `FlowModel<N, E>` | The interaction state without GPUI: the graph, the `Viewport`, the selection and the gesture under way. Moves, pans and zooms by itself; records what the app decides as `FlowEvent`s, in order (`take_effects`). Core. |
| `FlowState<N, E>` | `gpui`: an entity over a `FlowModel`. Sends the model's events on to its subscribers and notifies them. |
| `FlowCanvas<N, E>` | `gpui`: the element. Backdrop, edges, the app's nodes, handles, the connection being drawn, the selection box. `render(node, NodeView, window, cx)` draws one node. |
| `MiniMap<N, E>` | `gpui`: the whole graph and the visible part; a press moves the view there. |
| `FlowStyle` | Every colour and measure. Nothing reads a theme. |
| `layered()` / `FlowState::arrange` | A layered layout (top-down or left-right), waiting for the nodes' measured sizes. |

Geometry (`Point`, `Size`, `Bounds`) and colours (`Hsla`) are the crate's own f32 types; the `gpui` feature converts them
to and from GPUI's field for field.

Controlled where it matters: a drawn connection is `FlowEvent::Connect` (the app adds the edge or not, optionally
filtered by `with_validator`); Delete is `FlowEvent::DeleteRequested` (the app calls `remove`); positions after a drag
or a nudge are `FlowEvent::NodesMoved` (already applied, for the app to save); double-click/Enter is
`NodeActivated`.

## Nodes and zoom

Nodes are laid out at the zoom's rem size: size a node in `rems` and it scales with the view (text, padding, radius).
Something sized in `px` keeps its size; `NodeView::zoom` gives the factor to scale it. A press inside a node that
must stay there (a text field) stops propagation on mouse-down, and the canvas leaves it alone. Keys reach the canvas
only when the canvas itself has focus, so a field inside a node keeps Backspace and the arrows.

## Interaction

| Input | Does |
|---|---|
| Drag the background | Pan (Shift-drag: selection box) |
| Mouse wheel | Zoom around the pointer, 10% a notch (Shift: pan sideways) |
| Trackpad scroll | Pan (Cmd/Ctrl held: zoom; `with_scroll_zoom(true)`: always zoom) |
| Pinch | Zoom around the pinch |
| Click, Shift/Cmd-click | Select, add/remove |
| Drag a node | Move it (or the whole selection); snaps with `with_snap` |
| Drag from a handle to another | Connect (source to target; the target lights when it fits) |
| Double-click, Enter | Open the node |
| Delete / Backspace | Ask to remove the selection |
| Tab / Shift-Tab | Next / previous node in reading order, brought into view |
| Arrows (Shift: ×10) | Nudge the selection |
| Cmd/Ctrl + A, =, -, 0 | Select all, zoom in, zoom out, fit |

View changes from buttons and fitting glide (240 ms ease-out) unless `with_animation(false)` (reduced motion).

## Limits (v0.1)

- One level: no grouped or nested nodes (sub-flows), no edge reconnection by dragging its end.
- Nodes off screen are not drawn (and not measured until seen, except while an arrange waits for sizes).
- The accessibility tree sees the nodes the app draws, not the edges.

## Depends on

The core has no dependencies. The `gpui` feature (on by default) adds `gpui-kit` (`default-features = false`), pinned with
the app that uses it so both build on one GPUI; `apps/desktop` takes it with `default-features = false, features = ["gpui"]`.
