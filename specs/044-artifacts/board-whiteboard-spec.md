# Board: whiteboard capability and polish (spec 044, board addendum)

status: draft 2026-12-06. Research + spec only; nothing here is built. Extends spec 044 Appendix A and the board slice of
`plan.md` (W7). Source of truth for the scene is `packages/board-core`; the web editor is `apps/web/src/artifacts/editors/board/**`.

Goal: the board reaches the capability and polish of a modern collaborative whiteboard tool: connectors that route
themselves with right angles and merge cleanly, a contextual selection bar, real shape / stroke / text styling, quick
"+" creation of the next connected shape, and agents that can use every one of these through the same ops.

Constraints that do not move (owner decisions, memory): tokens not free colours; own Canvas 2D engine + rbush; no React
in the render loop; zorel-board v1 files keep opening; all UI strings in en + pt-BR through `m()`; kebab-case files;
shared components (`Dock`, `FloatingPanel`, `Menu`) and tokens only; dictionaries over chained conditions; cross-platform
(no OS-specific shortcut without the `keys()` helper).

---

## 1. Research summary (what the reference tool does, and what we copy)

Sources are in the chat report of the research task (official help-centre pages). Details worth copying:

| Area | Reference behaviour | We copy |
|---|---|---|
| Sticky notes | Press `S`, click, type. Square or index-card rectangle; height grows with text; colour picker in the bar; name of the author at the bottom (toggle); cannot rotate; text size/weight/lists in the bar; quick create `Mod+Enter` puts a new blank sticky next to the selected one with its text field active; `Mod+D` / Alt+drag duplicates. | Two note presets (square, card), auto-grow height, author line (later), quick create, no rotation for notes. |
| Shapes | 14 basic (square, ellipse, diamond, triangle, down triangle, rounded rect, pentagon, octagon, plus, left/right arrow, chevron, star, speech bubble) + 16 flowchart (parallelograms, cylinder, document, hexagon, trapezoid, ...). Fill from picker; outline solid/dashed; text size from the bar; resizing changes text room, not text size; corner drag scales proportionally, side drag changes one dimension; rotation in 15 degree steps; `R` square, `O` ellipse. | A restrained 12-shape table, fill + stroke tokens, text size tokens, proportional corner resize with Shift, fixed text size on resize. |
| Connectors | Straight, bent (elbow), curved. `X` / Shift+L elbow, `L` straight. Snap to sides of shapes/stickies and follow them; either end may stay free; blue dot at each end to move; drag an end to another side re-glues; Mod held = place the end anywhere on the object; path handles reshape the route, dragging an end portion adds a segment. Toolbar: colour (also label background), line solid/dashed, weight thin/thick, label text (small chip, draggable along the path), 5 end styles (none, solid arrow, line arrow, triangle, diamond) set per end; Shift+click to bulk edit; default grey, solid, thin. Hovering a shape shows "+" buttons that add a joined shape; the joined shape stays connected when moved. Recent release notes: wider routing margins, tidier arrowheads, clearer dashed ends. | Everything, plus merging of parallel entries (seen in the owner's reference screenshot, not documented in the help pages). |
| Sections | `Shift+S` or drag; title editable by double click; moving a section moves contents; objects dragged in/out join/leave; Lock all / Lock background only; Delete removes with contents, Mod+Delete keeps contents. | Frames get title, colour, fill, lock modes; "delete keep contents". |
| Text | `T`; point text grows horizontally, area text has fixed width and wraps; sizes 16 / 24 / 40 / 64 / 96 px; bold, strike, lists, left/centre/right, 8 curated colours, links. | Point/area text, 5 size tokens, bold, align, palette colours. No lists/links in v1.1 (a board label is short text). |
| Drawing | Marker `M`, highlighter `Shift+M` (semi-transparent), washi tape `W`, eraser `Shift+Delete`; thin/thick; Shift = straight line; tool stays active until Esc; highlighter sticks to objects it touches. | Pen weight + colour, highlighter (opacity token), Shift straight line, sticky tool mode. Tape and eraser-as-tool: later. |
| Stamps / emotes / high five | `E` stamp wheel, stamps attach to objects and move with them, hover shows who; emotes are temporary bursts (Shift+click). | Stamps (reactions) as a later workstream; no emotes/high five. |
| Voting | Facilitator sets votes per person; votes hidden until the session ends; cursors hidden during the session. | Out of scope (later, own spec). |
| Tables / stickers / templates / media | CSV table (500 cell cap) convertible to stickies; sticker libraries; templates; images with crop and replace. | Out of scope except images (exist). |
| Cursor chat / comments / audio | `/` opens a transient message by the cursor, not logged; comments with @. | Cursor chat later (cheap with awareness); comments belong to the artifacts comment spec. |
| Order / lock / group / align | Bring forward/back, to front/back (`]`, `[` with Mod); group, lock; six alignments and distribute among objects; tidy up. | All, plus smart guides (section 6.5). |
| Quick actions | `Mod+/` palette to insert by name. | Later (the app command palette can host it). |

Reference screenshot (owner): elbow connectors with rounded corners and arrowheads that merge when two lines enter the
same target; connector labels in small chips; selected shape with small square corner handles, a round "+" on each
side and a top handle; flat filled shapes (circles, squares, diamonds) with dark text; remote cursors with name chips.

---

## 2. Audit of the current board (working tree, 2026-12-06)

Legend: OK exists, PART partial, NO missing.

| Capability | State | Evidence |
|---|---|---|
| Element types note, text, rect, ellipse, diamond, arrow, freehand, frame, image | OK | `packages/board-core/src/types.ts:4`, DRAWERS `apps/web/.../board/draw.ts:187` |
| Style | PART: only `{color}` | `types.ts:11`; `json.ts:20` writes `style:{color}` only; `yjs.ts:11` stores `style` as one value (whole-object last writer wins) |
| Colours | PART: 10 ids, 9 swatches (`palette.ts:36`); no ink / tan / terracotta; arrows ignore colour (`draw.ts:222` uses `p.text`) | |
| Stroke width / style / fill mode / corner / font size / align / bold | NO | `paint()` fixed 2 px edge `draw.ts:117`; `TEXT_SPEC` per type only `draw.ts:15-29` |
| Shapes | PART: rect, ellipse, diamond only | `types.ts:4`, `tools.ts:103` |
| Rotation | NO: field exists, never drawn or editable | `types.ts:17`, no use in `draw.ts` |
| Connectors | PART: straight line between side midpoints, no routing, one open head, no style, label only as centred chip, label not editable (arrow not in TEXTUAL, `controller.ts:36`) | `geometry.ts:60` ("ponytail: straight segment"), `draw.ts:222` |
| Connector glue | PART: `{shape, side}` or point; side "auto" only by UI; free end not draggable after creation (ends have 4.5 px dots only, no drag handler) | `tools.ts:68`, `draw.ts:395` |
| Connector handles ("+" spawn, path handle, end re-glue) | NO | `handles.ts` has 4 corners only (`handles.ts:5`) |
| Merge of parallel entries | NO | |
| Handles | PART: 4 round corner handles; no side handles, no aspect lock, resize skipped for arrows/freehand (`tools.ts:21`) | `handles.ts`, `draw.ts:402` |
| Selection toolbar (contextual) | NO: only the global `Dock` (`board-toolbar.tsx`) and a context menu with 10 colour rows (`menus.ts:20-26`) | |
| Alignment / distribute / smart guides / snapping | NO (grep: no snap/align in editor) | |
| Order | PART: front/back only (`menus.ts:21`, `scene-sync.ts:13`); no forward/backward | |
| Lock, group | NO | |
| Copy/paste style | NO (copy/paste of elements OK: `clipboard.ts`, `controller.ts:250`) | |
| Quick create (next connected shape) | NO | |
| Shortcuts | PART: v h n t r o d f a p, Mod+Z/Y/D/A/0/=/-, Delete, Enter, Esc, arrows (`input.ts:12-30`). Missing: x / l connector modes, Mod+Enter, Mod+B, order, align, lock, group | |
| Sticky defaults | PART: note yellow 160x120 (`geometry.ts:7`, `edit-ops.ts:8`); no size presets, no author line, no stacking tray | |
| Frames | PART: title tab (`draw.ts:162`), children move with frame; no colour, no fill, no lock, no "delete keep contents" | `ops.ts:62` |
| Pen | PART: one weight, no colour, no highlighter, no straight line (`tools.ts:81`, `draw.ts:257`) | |
| Presence | OK: cursors with name chips, selections, agent working ring (`draw.ts:405-444`) | |
| Text editing | PART: textarea overlay, one font size per type (`text-edit.tsx`), no align/bold | |
| Agent tools | PART: add (note/text/shape(rect)/frame), update (text, colour, move), connect (label), arrange, delete (`boards.ts:35-70`, `ops.ts:60-105`, `contracts/src/board.ts:8`) | |
| SVG export | PART: parity with canvas is loose (INK stroke, 14 px font, straight arrows, `svg.ts:30-52`) | |
| Perf | PART: culling by rbush + 2 canvases, but the scene layer redraws fully on any change (`canvas-renderer.ts:68-92`, no bitmap cache); budget test is 50 ms @1k and 120 ms @5k (`render-budget.test.ts:23`), not 16.7 ms | |

---

## 3. Style model v1.1

### 3.1 Compatibility rules (hard)

1. File format stays `zorel-board` **version 1**. Every new field is optional; absent = the type's default (section 3.6) which
   reproduces today's rendering exactly (golden fixtures built from v1 files must render and export byte-identically,
   test in W1/W6).
2. `parseBoard` ignores unknown keys, drops unknown enum values to "absent" (never throws), keeps unknown colour ids as
   strings (renderer falls back to `default`). An older client re-saving a newer file loses the new fields (accepted:
   server and web ship together; a file with a *newer* `version` still opens read-only).
3. `normalize()` writes new fields in one fixed order after the existing ones, and **omits a field equal to its default**
   so a v1 board round-trips to the same bytes (`serialize(parse(v1)) === v1`). Order, `style` object:
   `color, stroke, strokeWidth, strokeStyle, fill, corner, fontSize, textAlign, bold`. Order, element extras after
   `artifactId`: `shape, route, startHead, endHead, bend, labelAt, locked, groupId, author, noteSize`.
4. Stored colour ids keep working; ids may be **added** to `COLORS`, never renamed or removed.

### 3.2 Style fields

```
ElementStyle = {
  color: ColorId                      // fill (shapes, notes, frames) / line colour (arrows, freehand) / text colour (text)
  stroke?: ColorId | "auto"           // outline colour; "auto" (default) = the swatch edge of `color` (today)
  strokeWidth?: "thin"|"regular"|"bold"|"heavy"      // 1 | 2 | 4 | 6 world units, never under 1 screen px
  strokeStyle?: "solid"|"dashed"|"dotted"|"none"     // none = no outline (flat filled shape)
  fill?: "solid"|"subtle"|"none"      // subtle = colour at 18% alpha over the canvas
  corner?: "sharp"|"rounded"          // 0 | type radius (note 10, shape 8, frame 14)
  fontSize?: "auto"|"s"|"m"|"l"|"xl"  // auto = today's shrink-to-fit (TEXT_SPEC); s 14, m 18, l 28, xl 44; no shrink when set
  textAlign?: "left"|"center"|"right"
  bold?: boolean                      // whole element; no italic, no strike, no rich text (restraint)
}
```

Decisions:
- **Colours are palette ids OR custom hex (owner decision 2026-12-06, replaces "palette ids only").** A colour value (fill, stroke,
  arrow, text, frame, background) is either a palette id (unchanged keys) or a canonical lowercase `#rrggbb`. `normalizeCustomColor`
  accepts `#rgb` and `#RRGGBB`, rejects alpha, names and anything else; an invalid colour reads as the element default (never throws), an
  unknown non-hex id is kept as written (newer file). Readable text on any fill comes from `inkFor` (WCAG relative luminance, dark or
  light), the SVG derives edge and ink for a custom hex the same way (`swatchOf`).
- **Picker requirements (later UI workstream):** (1) the 14 palette swatches; (2) a "Recents" row = `colorsUsed(board)` (colours present in
  this artifact, derived from content so it is shared and synced) followed by the person's last custom colours kept locally
  (`localStorage`, per person); (3) a custom colour input: hex field + native colour picker, committing a normalised `#rrggbb`.
- New colour ids: `ink` (near-black, default line/text colour on light fills), `tan`, `terracotta`, and `white`. Final set
  of 14: default, yellow, orange, red, terracotta, pink, purple, blue, teal, green, tan, gray, ink, white. Each needs
  `SWATCHES` (fill, edge, ink) in `palette.ts` and a hex in `COLORS` for SVG.
- `strokeWidth` and `fontSize` are tokens so a global scale change is one table edit.
- `bold` is the only text emphasis; italic/strike/lists/links are out (labels are short).
- Yjs: style is stored as **one Y.Map key per field** (`s.color`, `s.stroke`, ...) instead of one `style` object, so two
  people changing colour and weight at once both win. `readBoard` reads legacy `style` (object) when the per-field keys
  are absent; `writeBoard` writes per-field keys and deletes the legacy key on the first change of that element.

### 3.3 Shapes: one table, geometry shared by canvas and SVG

New optional `shape?: ShapeKind` on `rect` elements (the existing type that means "a shape"). `ellipse` and `diamond` stay valid
types forever (v1 files); a table `SHAPE_OF_TYPE = {rect:"rect", ellipse:"ellipse", diamond:"diamond"}` gives their kind. The
toolbar's "shape" picker writes `type:"rect", shape:<kind>`; converting an old ellipse rewrites its type to `rect`.

Restrained set (12): `rect` (with `corner`), `ellipse`, `diamond`, `triangle`, `triangle-down`, `hexagon`, `pentagon`,
`parallelogram`, `cylinder`, `document`, `chevron`, `speech`. (Star, plus, octagon, arrows: later; the table makes adding
one a data change.) Notes and frames are not shapes; the "square" of a note is a size preset, not a shape.

```
// packages/board-core/src/shapes.ts (new, pure)
type PathCmd = ["M",x,y] | ["L",x,y] | ["Q",cx,cy,x,y] | ["C",...] | ["A",rx,ry,rot,large,sweep,x,y] | ["Z"]
SHAPES: Record<ShapeKind, {
  path(w: number, h: number, r: number): PathCmd[]        // local coords, 0..w, 0..h; r = corner radius
  inset: { l: number; t: number; r: number; b: number }    // text box as fractions of w/h (ellipse .15, diamond .25, ...)
  ports?: Partial<Record<Side, {x: number; y: number}>>    // normalised, default bbox side midpoints (triangle: edge midpoints)
  contains(x: number, y: number, w: number, h: number): boolean   // hit test (rbush gives the box, this refines)
}>
```
The canvas renderer turns `PathCmd[]` into a `Path2D` (cached per kind+w+h+r key, LRU 256); `svg.ts` turns it into `d=""`.
One geometry, so preview/export parity is structural, not hand-kept.

### 3.4 Notes, text, frames, freehand

- Note sizes: `noteSize?: "card"|"square"|"wide"` (default `card` = today's 160x120; `square` 160x160; `wide` 240x160). A preset only sets
  `w,h` when chosen; the stored geometry stays `w,h`. Height auto-grows with text when `fontSize` is not `auto` (minimum = preset). Notes never rotate.
- `author?: string` (member id of the creator, footer line with the display name): field reserved, **not built in v1.1** (needs a member lookup in the renderer).
- Frames: `style.color` becomes the frame tint (default = today's neutral); `fill` solid/subtle/none (default subtle = today);
  `locked?: "all"|"background"`; title already is `text`. Delete variants: Delete removes contents, Mod+Delete keeps them
  (re-parent children to null).
- Freehand: `strokeWidth` (default regular=2 as today), `color` is the pen colour (today: edge of `default` = muted),
  **decision**: highlighter is `style.fill:"subtle"` on a freehand (semi-transparent 35% alpha, width x3); no new field.
- Text: `fontSize` default `m` (today 16 -> map "auto" for type text to 16 px exactly), `textAlign` default left, point text vs
  area text = `w` set by drag (today's behaviour: click gives default box); no new field.

### 3.5 Connectors (arrow element)

New optional fields (arrow only):
```
route?:     "straight"|"elbow"|"curved"       // absent = "straight" (all v1 arrows). UI/agent-created default: "elbow".
startHead?: Head                              // absent = "none"
endHead?:   Head                              // absent = "open" (today's round open head). UI/agent-created default: "arrow".
bend?:      number                            // elbow: position of the middle segment, 0..1 between the two stubs, default 0.5
labelAt?:   number                            // 0..1 along the path, default 0.5
Head = "none"|"arrow"(solid triangle)|"open"(line arrow)|"triangle"(hollow)|"dot"|"diamond"|"bar"
```
- Line colour = `style.color` (absent/"default" => `ink`-on-light, `text` token on the dark canvas, i.e. today's `p.text`),
  weight = `strokeWidth` (default regular today 2.5 -> map to `regular` = 2.5 for arrows: arrow table overrides),
  dash = `strokeStyle` (`none` invalid for arrows, treated solid).
- Label = `text` (existing). Chip: 22 px high, 11 px radius, 12 px text, 8 px side padding, fill `surface`, border
  `line`; with `style.fill:"none"` no chip fill (label directly on the line). Dragging the chip sets `labelAt`.
  Label size is fixed (not zoom-scaled below `DETAIL_ZOOM`, as today).
- Ends: `ArrowEnd = {shape, side} | Point` stays. `side:"auto"` picks the facing side at route time. A new end
  variant is **not** added (free "anywhere on the object" gluing is later).
- Merging (default and only mode): see 4.5.

### 3.6 Defaults table (data, `defaults.ts`)

`STYLE_DEFAULTS: Record<ElementType, Required<ElementStyle>>`-like table; the reader fills absent fields from it and the
writer omits values equal to it. "Legacy" column = what v1 files render as; "New" = what a tool/agent creates.

| type | legacy (absent fields) | new element created by UI/agent |
|---|---|---|
| note | yellow, no outline, rounded 10, fontSize auto (18..11), center | same, fontSize `m`, noteSize card, keeps colour of the last note used (sticky tray memory) |
| rect/ellipse/diamond/... | colour default, stroke auto, regular, solid, solid fill, rounded 8, auto, center | flat: fill solid, `strokeStyle:"none"`, colour = last used shape colour (default `blue`), `fontSize m`, centre, text colour = swatch ink |
| text | colour default (text token), auto 16, left | `fontSize m` (18), left |
| frame | subtle tint, rounded 14, stroke line 1.5 | same |
| arrow | straight, none/open, regular 2.5, solid | elbow, none/arrow, regular, solid, colour default |
| freehand | regular 2, muted edge | regular, colour last used pen colour, default `ink`/text token |

---

## 4. Connector routing (board-core `route.ts`, pure)

Replaces `route()` in `geometry.ts:60`. API:
```
routeArrow(arrow, shapes): { points: Point[]; radius: number; kind: "poly"|"curve"; ctrl?: Point[]; labelAt: Point; headDir: {start: Vec, end: Vec} } | null
roundedPath(points: Point[], r: number): PathCmd[]     // same PathCmd as shapes: canvas + SVG
```
`boundsOf`, hit testing (`distToSegment` over the polyline; the curve is flattened to 12 segments) and the spatial index keep
calling one function. A route cache keyed by `arrow.id` + a hash of (from box, to box, route, bend, side) is invalidated
per changed element (`Board` diff), so a drag recomputes only the arrows touching moved shapes.

### 4.1 Ports and stubs
1. Resolve each end to a port point and an outward unit normal `n`: for `{shape, side}`: the shape's port for that side
   (`SHAPES[kind].ports` or the bbox side midpoint); `auto`: choose the side whose normal best faces the other end's
   centre (today's `anchor()` rule, scaled by w/h so wide shapes prefer left/right). A free point end has no normal.
2. Stub length `L = 20` world units (`min(20, gap/2)`, never below 8): `p1 = p + n_p*L`, `q1 = q + n_q*L`. The line always leaves and enters
   perpendicular to the side. Heads point along `-n` at the target.
3. Obstacles: the two glued shapes' boxes inflated by `M = 12` (margin). Other shapes are **not** avoided (ceiling: see 4.6).

### 4.2 Elbow candidates (no grid search; a fixed small set, O(1))
Let `axis(n)` be H for left/right normals, V for top/bottom.
- **Z** (axes equal, normals face each other, e.g. p right, q left, `p1.x <= q1.x`): points `p, (mx, p.y), (mx, q.y), q` with
  `mx = p1.x + (q1.x - p1.x) * bend`. If `p.y == q.y` the route is the straight segment. Same for V.
- **L** (axes perpendicular): `p, (q.x, p.y), q` (H first) valid when the corner is beyond `p1` along `n_p` and beyond `q1` along `n_q`.
- **U** (same axis, same direction, e.g. both exit right; or facing away): `p, (c, p.y), (c, q.y), q` with
  `c = max(p1.x, q1.x, box edges on that axis) + L` (outermost edge in the exit direction, mirrored for left/up/down).
- **C/S fallback** (any case where the above cross an obstacle): 5 segments around the union of the two inflated boxes: leave by the
  stub, run along the free side of the union at `unionEdge + L`, enter by the stub.
Validity test: no segment (shrunk by 0.5) intersects an inflated box interior except the ones containing its own port. Each family is tried
with both mid-axis choices (H-first / V-first); **cost = total length + 40 * bends**; pick the cheapest valid, ties by fewer bends then H-first
(deterministic). Free-point ends: skip the box test for that end and use Z/L from its position, its normal being the dominant axis towards the other end.
Same-shape connectors (from == to) are refused at creation (`bad_target`, as today).

### 4.3 Simplify and round
Drop zero-length segments, merge collinear points. Corner radius `R = 12` world units (`strokeWidth` heavy: 14); at each corner
`r = min(R, len(prev)/2, len(next)/2)`; `roundedPath` emits `L` to `corner - u*r` then `Q corner, corner + v*r`. Straight keeps `radius 0`.

### 4.4 Curved
Cubic from `p` to `q`, controls `p + n_p*k` and `q + n_q*k`, `k = clamp(dist/2, 40, 200)`; free end: control toward the other end.
Head direction = tangent at the end (`q - c2`).

### 4.5 Merging of parallel entries
Group connectors by `(targetShapeId, targetSide)`. For each group of size >= 2 (same for starts when heads are on the start):
- All members already end at the same port `q` with the same normal, so the final stub `q1 -> q` is common. Force their
  last bend onto the shared stub (`mx` / `c` clamp: the last mid-segment is computed from `q1`, not from each source), so the
  members visually join at `q1` and run together into `q`.
- Draw: lines normally (alpha 1, overlap is invisible); **arrowheads are drawn once per group key** `(target, side, endHead, colour, strokeWidth)`, so
  two lines entering one side end in one head. Members with different head/colour/width do not merge (each draws its own, the
  later z on top).
- Selecting one member highlights its full path including the shared stub (overlay), so editing stays unambiguous.
- Merging never changes stored data: it is a pure render + route rule, therefore agent- and Yjs-neutral.

### 4.6 Out of scope / ceiling
Avoiding unrelated shapes in the path needs obstacle-aware search; the upgrade path is a sparse orthogonal visibility grid (nodes only where
a bend can occur: the corners of inflated boxes and the stub points) + A* with bend penalty, run only when a candidate crosses a third shape.
`routeArrow` keeps its signature, so it is a drop-in later. Marked `ponytail:` in code.

### 4.7 Connector editing interactions (details in W5)
- **Ends**: 8 px round dots (hit 14 px) at both ends of the selected connector; drag to move; over a shape's side zone (outer 24 px band, or the whole shape) it glues with a side highlight
  (side highlighted by a 2 px accent bar); released over empty canvas leaves a free point. Mod held while dragging: no snapping to sides (free point even over a shape).
- **Path handle** (elbow): a 8 px square handle at the middle segment's midpoint; dragging sets `bend` (clamped 0.1..0.9). Curved: no handle in v1.1.
- **Label**: double click the line or the chip, or Enter on a selected connector, opens the text overlay at the chip; Enter commits, Shift+Enter newline, Esc commits (as today); drag the chip along the path to set `labelAt`.
- **Re-glue to another side** of the same shape: drag the end onto the other side zone.
- **Spawn "+"**: see 5.3.

---

## 5. UI

### 5.1 Selection toolbar (floating bar above the selection)

One component `SelectionBar` in `apps/web/src/artifacts/editors/board/selection-bar.tsx`, built from `FloatingPanel` (position) +
`Dock` rows/`DockMenu` for popovers (the existing shared pieces) and `ToolButton`. It is DOM, outside the render loop; the
controller exposes `selectionAnchor` (screen rect of the union box) and `selectionStyle` (resolved style of the primary element, with "mixed" per field).
- Placement: 12 px above the top edge of the selection box, centred; flips below when no room; hidden while dragging, resizing,
  editing text (the text editor has its own mini bar: size, bold, align), panning, or when read-only. Re-positions on viewport change in the same frame as the overlay.
- Height 40 px, 8 px padding, 28 px buttons, 4 px gap, groups separated by hairlines; label + `aria-pressed`/`aria-expanded` on all buttons; roving focus; `Esc` returns focus to the canvas.
- Colour control: a button showing the current swatch; popover = the 14 swatches in a 7x2 grid (24 px cells, 8 px gap, check on current, "mixed" shows a dashed ring). Same popover for fill, stroke and line colour (the button knows its field).

Controls per selection (table in `selection-bar-model.ts`, pure: `controlsFor(elements) -> ControlId[]`, tested):

| Selection | Controls (left to right) |
|---|---|
| note | colour, size (card/square/wide), font size, bold, align, (author later), lock, more |
| shape | shape kind (popover grid), fill colour, fill mode (solid/subtle/none), stroke (colour, weight, style), corner (sharp/rounded, rect only), font size, bold, align, lock, more |
| text | text colour, font size, bold, align, more |
| frame | title colour, fill mode, lock (none/background/all), more |
| connector | route (straight/elbow/curved), start head, end head, line colour, weight, style, label (focuses editor), more |
| freehand | colour, weight, highlighter toggle, more |
| image | replace, lock, more |
| mixed | the controls common to all types (colour, lock, order) |
| 2+ | adds: align (6 + distribute 2), group / ungroup |
`more` menu (`Menu`): Duplicate, Copy style, Paste style, Order (front, forward, backward, back), Group/Ungroup, Delete, Ask the agent.
Applying a control writes one command (one undo unit) for all selected elements that support the field; unsupported ones are skipped.

### 5.2 Tool options (when a tool is active)
The same `FloatingPanel` shows above the dock while a tool is active (no selection): note (colour, size), shape (kind, fill colour, stroke), connector (route, end head,
colour, style), pen (colour, weight, highlighter), text (size). Values persist per tool in `localStorage` (key `board.toolOptions.v1`, per person) and feed `newElement`. A tool stays
active after placing when Shift was held or the tool was chosen by double click/`Shift+key`; otherwise it returns to select (today).

### 5.3 Handles on a selected shape
- 4 corner handles become **8 px squares** (white fill, 1.5 px accent stroke), hit 16 px; 4 side handles (invisible hit strips, 10 px) for one-dimension resize. Corner drag keeps aspect when Shift or for notes/images; text size does not change on resize.
- **"+" connect handle**: 4 round 20 px circles (accent fill, white plus) centred 20 px outside each side midpoint, shown on hover and for a single selected shape (not for frames, images, text, or read-only). Hit 28 px.
  Click = spawn: a copy of the shape's kind/colour/size at `side` distance `GAP*2 = 48` (via `place`, avoiding overlaps), glued with a new connector `{from: shape/side, to: new/opposite side}` (route elbow, endHead arrow), new shape enters text edit; one undo unit.
  Drag from "+" = a connector from that side following the pointer (ghost, snapping to sides); release on a shape glues, on empty canvas spawns the same-kind shape there and glues.
- **Top handle**: reserved for rotation (not built in v1.1; rotation is listed under Later). Nothing is drawn until it works.
- Keyboard quick create: `Mod+Enter` = spawn right with connector; `Mod+Shift+Arrow` = spawn toward that side.

### 5.4 Context menu additions (`menus.ts`)
`element` menu gets: Copy style (`Mod+Alt+C`), Paste style (`Mod+Alt+V`), Order submenu rows (forward `Mod+]`, backward `Mod+[`, front `]`, back `[`), Align (6) and Distribute (2) rows when 2+ are selected, Group (`Mod+G`) / Ungroup (`Mod+Shift+G`), Lock / Unlock (`Mod+Shift+L`), "Add label" on connectors, "Delete, keep contents" on frames. The 10 colour rows are removed (the bar owns colour). `background` menu gains Paste, Select all, and the new shapes. All labels via `m()` in en + pt-BR.

### 5.5 Shortcuts (table in `input.ts`, additions)
`x` connector elbow, `l` connector straight (toolbar tool `arrow` gets a `route` option), `s` note (alias of `n`), `shift+m` highlighter, `shift+s` frame (alias of `f`), `mod+b` bold, `mod+enter` quick create,
`mod+shift+arrow` quick create toward a side, `mod+alt+c/v` copy/paste style, `mod+]` / `mod+[` order, `]` / `[` front/back, `mod+g` / `mod+shift+g` group, `mod+shift+l` lock, `alt+a/d/w/s/h/v` align (left, right, top, bottom, centre H/V; Windows/Linux the same
with Alt), `mod+alt+h / mod+alt+v` distribute, `shift` while drawing a pen stroke = straight line, `shift` while resizing = keep aspect, `alt+drag` duplicate, `mod` while dragging a connector end = free point. All through `keys()` for the glyphs; chords never use a key the OS reserves.

### 5.6 Align, distribute, smart guides, snapping
Pure functions in board-core `align.ts` (`alignBoxes(ids, mode)`, `distribute(ids, axis)`) as commands. Smart guides in the controller while dragging/resizing: candidate lines from the left/centre/right and top/middle/bottom of every **visible** element within 6 screen px (rbush query on the dragged box expanded by 6/zoom); snap on the closest per axis, draw
1 px accent lines to the matched elements; equal-gap guides for 3+ in a row. `Mod` held disables snapping. Grid snap: none.

### 5.7 Lock and group
`locked?: "all"|"background"` on any element (`all` for non-frames): locked elements are not hit by click or marquee, show a small lock badge on hover from the bar, cannot be moved/edited/deleted by people or agents (agents get `locked` in the outline and a refusal `bad_target`; `background` on a frame locks only the frame itself).
`groupId?: string`: elements with the same id select, move, copy and delete together (a click picks the group; double click enters it). Group nesting: one level. Distinct from frames (no title, no clip).

### 5.8 Order
`restack` gains `forward` / `backward` (one step among the elements the moved ones overlap, a new fractional index between neighbours). Existing `front`/`back` stay.

---

## 6. Agent tool parity (c)

Contracts (`packages/contracts/src/board.ts`) stay Effect Schema; every new field optional so old tool calls keep working. Aliases unchanged (`n`, `t`, `s`, `a`, `d`, `f`, `i`); locked/grouped elements are marked in the outline.

| Tool | New inputs | Notes |
|---|---|---|
| `zorel_board_add` item | `type` adds nothing new; `shape` (kind enum of 3.3, only when `type:"shape"`), `color`, `fill`, `stroke`, `strokeWidth`, `strokeStyle`, `corner`, `fontSize`, `align`, `bold`, `noteSize` (notes), `w`,`h` (clamped 24..2000) | Defaults from section 3.6 "new" column. Unknown enum -> `bad_op` listing the valid values. |
| `zorel_board_update` item | all style fields above, `shape` (converts the shape, keeps text/size), `locked`, `group` (`"new"` or an alias of a grouped element) | At least one field required (as today). Colour must be a palette id (`unknown_color` lists them). |
| `zorel_board_connect` link | `route` (`straight|elbow|curved`, default `elbow`), `startHead`, `endHead`, `color`, `strokeWidth`, `strokeStyle`, `fromSide`/`toSide` (`top|right|bottom|left|auto`), `label`; also `update` of an existing connector by alias `a1` through `zorel_board_update` (same style fields + `route`, heads, `label`) | Merging is automatic, not an input. |
| `zorel_board_arrange` | add layout `"align-left|align-center|align-right|align-top|align-middle|align-bottom|distribute-h|distribute-v"` | Reuses `align.ts`. |
| `zorel_board_read` | `kind` adds `"arrow"` filter; `verbose: true` prints style deltas | |
| exact places (2026-12-29) | `add` and `update` items take `x`, `y` (board coordinates, top-left, always together), `w`, `h` (8..20000); `read` takes `positions` and shows `@x,y wxh` | For copying a diagram: no overlap search, and the item joins the smallest frame under its middle. `x`/`y` with `place`/`target` is refused. |
| `zorel_board_look` (2026-12-29) | the board as a PNG: whole, one `frame`, or the part at `x`, `y`, `w`, `h` | Drawn from `toSvg` (dark, like the card), longest side 1568 px; says when texts are too small to read. |
| copying a whole diagram (2026-12-29) | `add` items take `key` and the call takes `links` that name them; up to 500 a batch, atomic. Arrows take `via` (corners), `labelAt`, `fromSide`/`toSide`, and a point `{x, y}` as an end; `update` takes them too, and `order` (`front`/`back`). `corner` has `pill`. A loose text without a size gets one from its words. `read` has `format: json` (elements whole, paged by `offset`); `look` has `theme: light` | From the report of an AI that copied a 16-frame, 233-arrow board. The version counts deletions, so a repeated call is refused, never doubled. |

Ops (`BoardOp`): `add` and `update` gain the optional fields; new op `restyle` is **not** needed (update covers it); `connect` gains the connector fields; new ops `group {ids}`, `ungroup {ids}`, `lock {ids, mode}`; `arrange.layout` enum extended. `MAX_BATCH` stays 100. Every handler validates against the same enum tables the UI uses (`STYLE_ENUMS` exported by board-core), so a value cannot be valid for one and not the other.

Outline (`outline.ts:line`): `n3 note(yellow){bold,l}` only for **non-default** style (compact): `s2 shape:hexagon(blue,dashed,thick) "Text"`; connectors in the arrows line: `a1: n1 -> n5 elbow "label"`; non-default heads/colour/weight appended `(end:dot, red, bold)`. Locked: the word `locked`; grouped: `group g1` (aliases `g1..` assigned per groupId). The cap (8000 chars) and frame grouping are unchanged. `summary()` in `kinds/board.ts:16` counts restyles ("restyled 3").

---

## 7. Rendering, performance, export (d)

### 7.1 Rendering
- `draw.ts` is split by responsibility, files stay under ~400 lines: `draw-shape.ts` (shape table paths, fill/stroke/dash), `draw-connector.ts` (path, heads, labels, merged heads), `draw-text.ts` (fit/wrap caches, align, bold), `draw.ts` (scene loop, overlay). DRAWERS stays a type-keyed table; arrow heads are a table `HEADS: Record<Head, (ctx, tip, dir, size, color) => void>` (the SVG twin `headSvg` lives next to it in board-core so both share `HEAD_GEOMETRY` data: points per head in local unit space).
- Sizes: head length 12 world units (min 8 screen px, as today), `bold` head x1.25, `heavy` x1.5.
- Stroke dash: dashed `[strokeWidth*4, strokeWidth*3]`, dotted `[0.1, strokeWidth*2.2]` with round caps.
- Selection overlay: selection outline follows `SHAPES.path` (replaces the ad-hoc `outline()` per type, `draw.ts:347`); connector selection draws the full path.
- Remote cursors/name chips, working rings: unchanged (already match the reference).

### 7.2 Budget and cache
Target (verified by the benchmark, not assumed): **<= 16.7 ms per frame during pan/zoom/drag at 1k elements, <= 16.7 ms at 5k with culling** on the reference machine, measured with real canvas in the app (the vitest recording-context test remains only a CPU regression guard; its budget is tightened to 12 ms @1k / 40 ms @5k once the cache lands, from the current 50/120 at `render-budget.test.ts:23`).
Plan, in order, stop when the budget holds:
1. **Static bitmap cache** of the scene layer: while only the viewport pans, translate the cached bitmap (over-draw margin `MARGIN=100` already exists) and redraw only the exposed strips; redraw fully when zoom changes by > 12 % or the board changes. Today every change redraws everything (`canvas-renderer.ts:77`).
2. **Dirty rects** for element changes: invalidate the union of old and new bounds of changed elements (+ arrows touching them), redraw that region clipped. Single-element drags use the overlay layer for the dragged elements (hidden in the scene layer) so the scene bitmap is not redrawn per pointer move.
3. `Path2D` cache per (shape kind, w, h, r); route cache (4); text wrap/fit caches already exist (`draw.ts:37,57`) and get `bold` and `fontSize` in their keys.
4. Level of detail: below `SHADOW_ZOOM` skip dash patterns and fills collapse to solid; below `DETAIL_ZOOM` labels become bars (existing); connector heads simplified to a filled triangle.
5. Pointer coalescing and one `requestAnimationFrame` per burst (exists); throttled awareness for cursor (exists).
Bench: extend the harness to mixed boards (shapes with all new styles, 30 % connectors elbow, text heavy) at 1k and 5k; record numbers in `.agent/memory/artifacts.md`. Routing budget: 500 arrows rerouted per frame under 4 ms (pure test with timing guard, generous).

### 7.3 SVG export parity
`svg.ts` is rewritten over the same tables: `SHAPES.path` -> `<path d>`, `roundedPath` for connectors, `HEAD_GEOMETRY` for heads (as `<path>`/`<polygon>`, no markers so renderers agree), dash arrays from the tokens, `stroke-width` from tokens, note/shape/frame radius from `corner`, colours from `COLORS`/`SWATCHES` (the SVG needs ink per fill: move `SWATCHES` data into board-core `COLORS`
as `{fill, edge, ink}` with the web palette importing it; the dark-surface `default` stays a web concern, SVG uses white as today), label chips for connectors, text `bold`/`align`/`fontSize`. Deterministic (no randomness, rounded numbers). Parity test: for a fixture set, render the scene with a recording canvas context and compare the sequence of primitives (path commands, colours, widths) to the SVG elements parsed back; any drift fails.

### 7.4 Mappings
- **JSON** `json.ts`: `STYLE_KEYS` table drives read/write/default-omission (no per-field branching); validate each enum against `STYLE_ENUMS`; unknown -> absent.
- **Yjs** `yjs.ts`: `KEYS` gains `shape, route, startHead, endHead, bend, labelAt, locked, groupId, noteSize` and the per-field style keys; legacy `style` object read path; `diffBoards`/`commands.ts` compare per-field.
- **Server**: `kinds/board.ts` outline/summary/preview unchanged API; `turn-tools/boards.ts` builders extended through one `STYLE_ARGS` table (name -> schema property) used for both the tool `inputSchema` and the builders, so a field is added in one place; `contracts/board.ts` ops extended.
- **Clipboard** (`clipboard.ts`): copies new fields (it serialises through `normalize`); "copy style" is a separate in-memory `StylePatch` (not in the system clipboard).

### 7.5 Tests per layer
- board-core (vitest, table-driven): `json` v1 golden round trip byte-identical; unknown fields/enums; default omission; `shapes` path/ports/contains per kind; `route` table of 40 cases (all side pairs x relative positions x overlap/touching/same-column), invariants (orthogonal segments, leaves perpendicular, no segment inside glued boxes, deterministic, symmetric for swapped ends modulo head), merge grouping, rounded radius clamp, label point; `align`/`distribute`; `ops` new fields and errors; `outline` snapshot strings; `svg` snapshot + parity; perf guard for routing.
- yjs: concurrent colour + weight edit merges; legacy `style` object reads; per-field write deletes legacy.
- web: `draw` recording-context snapshot per element kind/style; `selection-bar-model` controls per selection; `handles` hit tests (corner, side, "+"); `tools` sessions (spawn, end drag, glue/unglue, label drag); `input` chord table; palette contrast (ink on fill >= 4.5:1 for all 14); component tests for the bar (roving focus, popover, mixed state); `render-budget` mixed boards.
- server: tool schema <-> builders consistency test (every schema property has a builder and vice versa); agent adds a styled connector and the outline reads it back; locked refusal.
- QA (W6): agent-desktop capture of the reference scenario (circles/squares/diamonds with merged elbow connectors, labels, two remote cursors), alignment/spacing review with the 16-principles lens, reduced motion, two-browser sync of a style change, undo per author.

---

## 8. Work breakdown (e): 6 workstreams, ordered by dependency

File ownership is exclusive; shared interfaces are frozen by W1 first (types + `STYLE_ENUMS` + `routeArrow` signature + `SHAPES` table + `PathCmd`), then W2-W4 run in parallel, W5 follows W2+W3 contracts, W6 last (starts its fixtures at W1).

```
W1 (core) --> W2 (renderer)  --\
          \-> W3 (UI bar)      --+--> W5 (connector interactions) --> W6 (tests/QA)
          \-> W4 (server/agent) -/
```

### W1 board-core: model, json, yjs, svg, routing, align
Owns: `packages/board-core/src/**` (types, `defaults.ts`, `shapes.ts`, `route.ts`, `align.ts`, `heads.ts`, geometry, json, yjs, svg, ops, outline, aliases, commands, clipboard, spatial-index), `packages/contracts/src/board.ts`, their tests.
Scope: 3.1-3.6, 4 (all), 5.6 pure parts, 5.7/5.8 data (lock, group, restack forward/backward), 6 ops and outline, 7.3, 7.4 json/yjs.
Acceptance: v1 golden files round-trip byte-identical and render identical; all new fields parse/serialise with fixed order and default omission; `routeArrow` passes the 40-case table and the perf guard; `toSvg` parity test green against a stub canvas recorder; `bun check -p` clean; no web or server file touched. Interfaces exported and frozen in the first PR (day 1) so others can mock.

#### W1 status (built 2026-12-06)

Done in `packages/board-core` (+ `packages/contracts/src/board.ts`). Fixtures: `packages/board-core/fixtures/v1/*.json` made from the pre-change code and asserted byte-identical (json and via Yjs). 214 board-core tests.
Deviations: ellipse/diamond text insets keep today's text box (0.11 / 0.2) not the 0.15 / 0.25 of 3.3; the router shrinks its margin in tight gaps (`min(12, gap/2, gap - stub)`) and the stub follows the box gap; the SVG was rewritten over the shared tables so v1 boards export with the new look (notes outline-free, 10 radius, arrows with routed path), deterministic but not byte-equal to the old SVG; `restyle` is not an op, `update` covers it; agents cannot unlock (lock op only sets `all|background`).
Exports (all from `@zorel/board-core`; `/json`, `/yjs` unchanged):
- Types: `ElementStyle{color, stroke?, strokeWidth?, strokeStyle?, fill?, corner?, fontSize?, textAlign?, bold?}`, `BoardElement` extras `shape, route, startHead, endHead, bend, labelAt, locked, groupId, author, noteSize`, `ShapeKind`, `Head`, `Route`, `StrokeWidth, StrokeStyle, FillMode, Corner, FontSize, TextAlign, LockMode, NoteSize`, `Vec`.
- Enums: `STYLE_ENUMS`, `SHAPE_KINDS`, `HEADS`, `isEnum(field, v)`, `listOf(field)`.
- Colour: `COLORS`, `SWATCHES{fill,edge,ink}`, `COLOR_IDS`, `swatchOf(value)`, `parseColor(v): {kind:"id",id}|{kind:"custom",hex}|null`, `normalizeCustomColor(v): string|null`, `isCustomColor(v)`, `canonicalColor(v)`, `luminance(hex)`, `inkFor(fill): string`, `colorsUsed(board): string[]`.
- Defaults: `STYLE_DEFAULTS`, `STYLE_SUPPORT`, `STROKE_WIDTH`, `FONT_PX`, `CORNER_RADIUS`, `NOTE_SIZES`, `ARROW_DEFAULTS`, `NEW_ARROW`, `NEW_STYLE`, `NEW_COLOR`, `SHAPE_OF_TYPE`, `shapeKindOf(el)`, `resolveStyle(el)`, `strokeWidthOf(el)`.
- Style: `applyStyle(el, patch: StylePatch): BoardElement`, `unsupportedBy(type, patch)`; `StylePatch`.
- Shapes: `SHAPES[kind]{path(w,h,r): PathCmd[], inset, ports?, contains(x,y,w,h)}`, `PathCmd`, `flattenPath`, `pathToSvg(cmds, dx?, dy?)`, `portOf(kind, side, w, h)`. Heads: `headShape(head, tip, dir, size): {path, fill:"solid"|"hollow"|"none"}|null`, `HEAD_GEOMETRY`, `HEAD_SIZE`.
- Routing: `routeArrow(arrow, shapes, opts?: {mergeEnd?, mergeStart?}): RouteResult|null` with `RouteResult{points, radius, kind:"poly"|"curve", ctrl?, labelAt, headDir:{start,end}, sides}`; `roundedPath(points, r): PathCmd[]`, `routePath(r): PathCmd[]`, `polylineOf(r)`, `flattenCurve(r)`, `pointAt(pts, t)`, `createRouteCache(): {get(arrow, shapes, opts?), drop(id), clear()}`, `ROUTE` tunables, `route(arrow, shapes): Point[]|null` (legacy, now any kind). Merging: `routeBoard(board, shapes?): {routes: Map<id, RouteResult>, heads:{start:Set<id>, end:Set<id>}}` (heads = arrows that draw a head; a merged group draws one).
- Order / align: `restackOrder(board, ids, "front"|"back"|"forward"|"backward"): string[]`; `yjs.restack(doc, ids, where)` accepts all four; `alignTargets(els, layout)`, `alignBoard(board, ids, layout)`, `moveBoard(board, targets)`, `ALIGN_LAYOUTS` (`align-left|center|right|top|middle|bottom`, `distribute-h|v`).
- Fields / yjs: `STYLE_KEYS`, `EXTRA_KEYS`, `styleOut`, `extrasOut`; `yjs.flatFields(el)`, `STYLE_PREFIX = "s."` (per-field style keys; legacy `style` still read, dropped on the element's first change); `sameElement(a, b)` (diffBoards compares the stored form).
- Ops (`@zorel/contracts/board` `BoardOp`, all new fields optional strings validated by board-core: bad value -> `bad_op` listing valid values): add `{shape,noteSize,w,h,color,fill,stroke,strokeWidth,strokeStyle,corner,fontSize,align,bold}`, update adds `{locked, group:"new"|alias, label, route, startHead, endHead}`, connect `{route,startHead,endHead,fromSide,toSide,color,strokeWidth,strokeStyle}`, new `group{ids}`, `ungroup{ids}`, `lock{ids,mode}`, arrange `layout` string (grid|tree|flow|columns + `ALIGN_LAYOUTS`). Locked elements (or children of a frame locked `all`) answer `bad_target`. `outline` marks non-default style, `locked`, `group gN`, arrows as `a1: n1 -> n2 elbow "label" (start:..,end:..,colour,weight)`.
Shims left in web/server: none (`route()` kept, `style:{color}` still valid, `BoardOp` widened additively; web/server type-check clean).
Not done in W1: `yjs` diff for web `scene-sync.ts` still has its own codec copy (W5), smart guides (controller), SVG recorder parity test against the canvas (W2 owns the recording context; the SVG is built from the same tables).

### W2 renderer, draw, handles (canvas)
Owns: `apps/web/.../board/{draw*.ts,canvas-renderer.ts,renderer.ts,palette.ts,board.css (canvas parts),render-budget.test.ts,images.ts,viewport*.ts}` (+ new `draw-shape.ts`, `draw-connector.ts`, `draw-text.ts`, `path-cache.ts`).
Scope: 3.2-3.5 rendering (shapes table, fills, strokes, dashes, fonts, bold, align, 14 swatches, connectors with heads/labels/merged heads/rounded corners), 7.1, 7.2 (bitmap cache, dirty rects, caches, LOD), the overlay for connector paths, side/"+"/square handle **drawing** (geometry data comes from `handles.ts`, owned by W5).
Acceptance: every v1 fixture renders pixel-identical (recording snapshot) with default styles; new styles snapshot-tested; 16.7 ms budget measured at 1k and 5k in the app on 3 webviews (numbers recorded), tightened vitest guard; reduced motion respected; no React in the loop.

### W3 selection toolbar, menus, palette UI, shortcuts table
Owns: `board/{selection-bar.tsx,selection-bar-model.ts,tool-options.tsx,color-popover.tsx,menus.ts,menu-actions.ts,messages.ts,board-toolbar.tsx,board-canvas.tsx,index.tsx,selection-context.ts,input.ts}`, `edit-ops.ts` (style commands), `shared/` additions only if an existing component truly lacks a prop (justify in PR).
Scope: section 5.1, 5.2, 5.4, 5.5 (all but connector-mode keys that need W5 tools), copy/paste style, align/distribute/group/lock/order commands wiring through `controller` public methods (W5 owns the controller internals; W3 adds only thin methods listed up front), en + pt-BR strings.
Acceptance: bar shows the right controls per selection (model test), applying a control is one undo unit across the selection, mixed state, keyboard reachable and screen-reader labelled, popover grid 7x2, no overlap with the dock at 640 px width, context menu rows match 5.4.

### W4 server tools, aliases, outline
Owns: `apps/server/src/turn-tools/boards.ts`, `apps/server/src/artifacts/kinds/board.ts` (+ tests), `apps/server/src/turn-tools/boards.test.ts`; the board part of `access-matrix.test.ts` / e2e (`routes.e2e.test.ts` board cases).
Scope: section 6 (schema table `STYLE_ARGS`, builders, enums error messages, locked refusal, arrange layouts, summary), version/stale check unchanged.
Acceptance: schema/builder consistency test; an agent run builds the reference scenario (shapes + merged elbow connectors with labels) and the outline reads it back; old-format tool calls still pass; `writable` gate untouched.

### W5 connector interactions and spawn
Owns: `board/{controller.ts,tools.ts,handles.ts,text-edit.tsx,presence.ts,scene-sync.ts,use-board-room.ts,menu-actions.ts (connector rows only)}` + their tests.
Scope: 4.7 (end drag/re-glue/Mod free, path handle `bend`, label edit and `labelAt` drag), 5.3 (side handles, "+" spawn click/drag, Mod+Enter, Mod+Shift+Arrow), snapping/smart guides during drag (5.6), tool option plumbing (`x`/`l` modes), text editor mini-bar fields, lock/group hit rules in `hit()`.
Acceptance: spawn creates shape + glued connector + text edit in one undo unit and never overlaps; moving a glued shape re-routes live; ends re-glue; a locked element cannot be hit; smart guides match within 6 px; controller test table for each session; no frame over 16.7 ms while dragging a shape with 20 connectors.

### W6 tests, QA, docs
Owns: cross-cutting fixtures (`packages/board-core/fixtures/v1/*.json`, `fixtures/v1_1/*.json`), the parity and benchmark harnesses, `board-editor.test.tsx`, QA reports, `.agent/memory/artifacts.md` and its changelog.
Scope: 7.5 QA list and fixtures (a v1 file set exported from today's build **before W1 merges**), contrast test, cross-browser sync check, native-app visual QA (second display, window-only captures), a final alignment/spacing critique, memory updates.
Acceptance: the whole suite and `bun check` green; benchmark numbers recorded; QA report lists what was not covered; memory + changelog updated; reference-scenario capture compared against the screenshot checklist (elbow + rounded, merged heads, label chips, handles, flat shapes, cursors).

### Order and cut lines
1. Week 1: W1 types/enums/shape table/route signature frozen + W6 v1 fixtures. 2. W1 rest || W2 || W3 || W4. 3. W5. 4. W6 sign-off.
Cut line if time is short: ship routing + heads + labels + selection bar (colour, weight, style, route, heads) first; shapes beyond the 3 existing, lock, group, smart guides, tool options, highlighter are the next tier.

## 9. Later (not in this spec)
Rotation (top handle), stamps and reactions, voting, cursor chat, tables, washi tape and eraser tool, stickers, templates, author line, free "anywhere on the object" gluing, obstacle-aware routing around third shapes (4.6), rich text (lists, links), image crop.

#### W4 status (built 2026-12-06)

Done in `apps/server`: `turn-tools/boards.ts` (schemas built from board-core tables, one key list per op, no conditional chains), `artifacts/kinds/board.ts` + `types.ts` (`OutlineQuery` gains `text`, `kind`, `limit`; `kind:"arrow"` keeps only the arrows line), tests in `turn-tools/boards.test.ts` (capability tests, bad-value tests, flowchart end to end asserting stored JSON, Yjs round trip and SVG, old-call compatibility).
Tools: read, add, update, connect, arrange (grid/columns/flow/tree + align-*/distribute-*), **group** (new, `action: group|ungroup|lock`, `mode`), delete. Group/ungroup/lock got their own tool because `update.group` can only join one element. Agents cannot unlock.
Deferred: `read verbose` (the outline already prints only non-default style, so there was nothing more to add); `summary()` still says "changed N" rather than "restyled N". Thumbnails/excerpt already use `toSvg`, no change needed.
board-core note (not edited): outline prints the colour of a new shape (`rect(blue)`) and note (`note(yellow)`) although it is the new-element default, which makes every default element noisy; `STYLE_DEFAULTS` for the colour should be compared instead of the literal `default`.

#### W2 status (built 2026-12-06)

Renderer in `apps/web/src/artifacts/editors/board/`: `draw.ts` (scene loop, `DRAWERS` table by type, overlay), `draw-base.ts` (Env, stroke/dash rules), `draw-shape.ts` (notes, the 12 shape kinds from `SHAPES`, frames, freehand/highlighter, images), `draw-connector.ts` (route path, heads from `headShape`, merged heads, pill label), `draw-text.ts` (size tokens, bold, align, shrink-to-fit only for `auto`, ellipsis instead of hiding overflow), `path-cache.ts` (`shapePath` memo + `trace`), `routes.ts` (incremental router: `createRouteCache` + merge counts over the visible arrows), `palette.ts` (core `swatchOf`; `default` stays the dark surface; `p.stroke` maps default/ink to the text token; `p.highlight`), `scene-sync.ts` (already on `@zorel/board-core/yjs`).
Overlay additions: selection outline follows the shape/connector path, 8 px square corner handles, round end dots + elbow bend square on a selected connector, "+" buttons (`Overlay.plus?: Rect | null`, geometry `plusPoint` in `handles.ts`), padlock on hovered locked elements, dotted group box on hover.
**Placement ghost (owner request), for W3:** `Overlay.placement?: BoardElement | null` (renderer.ts). Give a full `BoardElement` (`id:"ghost"`, `type`, `shape?`, `x,y,w,h` centred on the pointer, `style`, `text:""`); it is drawn by the same drawers at 55 % opacity with no chrome, on the overlay layer only. Set `null`/omit to hide. `Overlay.ghost` (60 %) stays for the shape being drawn.
Text editor: `Editing` now carries `style`/`align: TextAlign` (controller.ts, one line) so `text-edit.tsx` shows the element's size, weight, alignment and colour.
Deviations: stroke weights are the token table everywhere (frame outline 1.5 -> 2, pencil 3 -> 2); connectors are full alpha (were 0.85); text colour of free text = its colour; text on subtle/none fill uses the theme text token (swatch ink would vanish on the dark canvas). No bitmap/dirty-rect cache: measured not needed (below).
Measured, Playwright + Brave headless, 1440x900, mixed boards (70 % notes/shapes with all styles, 30 % elbow/curved connectors with heads and labels), scene CPU per frame (p50 / p95): 1k fit-view pan 0.2 / 1.2 ms, zoom 0.2 / 0.4; 5k fit-view pan 0.4 / 13.5 (cold route and wrap caches while panning into new areas), zoom 0.4 / 0.7; zoomed-in pan 0.3 / 0.6. rAF cadence stayed 16.7 ms p50 everywhere. Not measured: GPU raster time, the three WebViews, a real drag (the synthetic drag did not engage). Vitest guard (recording context, tightened): 12 ms @1k, 40 ms @5k, 60 ms for 5k all in view.
Tests: `render-parity.test.ts` (every SVG path is drawn by the canvas with the same commands, width, dash), placement ghost test in `render-budget.test.ts`.
Left for W3/W5: pointer wiring of `placement`/`plus`/`handles`, side-handle hit strips, end drag / bend drag / label drag, hover-glued side highlight, text-edit overlay for connector labels, `restack` forward/backward wrapper in `scene-sync.ts` (only front/back exposed), selection bar. Note: `edit-ops.test.ts` (W3) currently fails type check and run (`describe` not imported).
Requests to board-core: `routeBoard` option to take a cache (routes.ts mirrors its merge rule); cylinder path's second subpath winds opposite so a non-zero fill (canvas and SVG) punches a lens (canvas works around it by filling only the first subpath; the SVG still has the hole); `dot` head is 12 units across, large next to a 2.5 line.

#### Guides status (built 2026-12-06)

Core, `packages/board-core/src/guides.ts` (exported from the index): `snapMove(moving, candidates, threshold) -> { dx, dy, guides }`, `snapResize(box, handle, candidates, threshold)` (only the edges `HANDLE_EDGES[handle]` moves snap; `dx`/`dy` are added to the pointer), `Guide = { axis: "x"|"y", at, from, to, kind: "edge"|"center"|"gap" }` (axis "x" = vertical line at x = `at` spanning y from..to). Per axis the closest of the 3x3 anchor pairs (start, centre, end) within the threshold wins; ties go to the earlier candidate, then to the earlier anchor pair; the guides are every aligned line after the snap (one per coordinate and kind, spanning the box and all candidates on it). Phase 2 is in: where no edge or centre is in reach, a box between two neighbours of its row/column centres in their gap, and beside two neighbours it repeats their gap; both emit `gap` segments for each equal gap. Resize has no spacing snap.
Web: `board/snap-session.ts` (`targetsNear`: two thin strip queries on the SpatialIndex (the moving box's columns and rows, clipped to the visible rectangle), so the cost follows what is near, not the board size; `snapMoved`, `snapResized`, `draggedHandle` handles a flip over the fixed corner), `tools.ts` move and resize sessions, controller (`guides`, `noSnap`, `snapEnv`, `clearGuides`; the overlay carries `guides`), input.ts sets `noSnap` from Alt/Option/Mod on down and move. `draw-guides.ts` draws 1 screen px magenta lines (`Palette.guide`), crosses at line ends, bars at gap ends, batched in one stroke, overlay layer only. Locked elements are targets; arrows are not; glued arrows follow as before.
Tests: `guides.test.ts` (core, 15), `snap-session.test.ts` (controller drag snaps and clears on drop, Alt off, threshold in screen px, resize, target query culling/exclusions, 5k query time, overlay recording context).
Measured in the real browser (Brave, 5k elements, 150 synthetic moves): rAF p50 16.7 ms with snapping on, same as with it off; the zoomed-in 5k case is jittery with or without snapping (the draft rebuilds the whole index per move, an existing cost). Screenshots in /private/tmp/zorel-pw-L8ST/guides/.
Left: resize guides in the browser were only unit-tested (the side handles belong to W3, `HANDLE_EDGES` already knows n/e/s/w); no guides for arrow ends or for a point-by-point drag of an arrow; rotation is not modelled so it is not considered; the per-move index rebuild in `setDraft` could be replaced by moving only the dragged ids.


#### W3 status (built 2026-12-06)

Done in `apps/web`: `shared/color-picker/` (compound ColorPicker, pure hex/recents/navigate helpers, tests), `editors/board/{selection-bar,tool-options,controls}/`, controller methods (`edit`, `lockSelection`, `unlockAll`, `groupSelection`, `ungroupSelection`, `alignSelection`, `restackSelection(4)`, `pasteReplace`, `copyPng`, `exportSelection`, `copyLink`, `setPrefs`, `chooseShape`, `styled`, `placementAt`, `setPlacement`, `setInteracting`, `resizeBox`, `selectedElements`), `edit-ops` (`editElements`, `propsOn`, `groupElements`, `ungroupElements`, `unlockAll`), menus/menu-actions/messages (en + pt-BR), input (handle cursors, placement preview, `] [` with Mod, Mod+Shift+L/R/C).
Deviations: ContextMenu is flat (no submenus), so order/export are sections; no copy/paste style, no connector label control, no stroke colour, no image "replace"; shapes have no fill-mode menu (a "no fill" swatch replaces it); light-tint row is computed custom hex (stored as `#rrggbb`, model unchanged); `copyLink` writes `#/artifacts/<id>?item=<elementId>` but nothing opens an item from it yet.
Left for W5: end drag, "+" spawn, hit rules for locked elements (a locked element can still be selected and moved), smart guides. Reuse in sheet/doc: `ColorPicker` with its own `cssOf`/`nameOf` and `kind` recents (`loadRecents(kind)`/`saveRecent(kind)`).

## 10. Text styling status (2026-12-06)

Built: text elements (note, free text, shape labels, frame titles, arrow labels) take four optional style fields next to `fontSize`/`textAlign`:
`font` (sans, serif, mono, hand: system stacks, `FONT_STACKS`), `weight` (regular, medium, bold; `WEIGHT_CSS`), `textColor` (palette id, `#rrggbb` or `auto` = ink from the fill) and `fontPx` (integer 8..200; wins over the `fontSize` token and turns off shrink-to-fit).
- One representation of weight: `weight`. The v1 `bold: true` (json and Yjs `s.bold`) is read as `weight: bold`; the writer emits `weight` only. A v1 file with `bold` therefore changes bytes on re-save (one key renamed); a file without `bold` is byte-identical. The weight default is per type (`STYLE_DEFAULTS`): note, shapes, arrow labels medium; free text regular; frame bold (was 600, now 700).
- Free text: its `color` is the text colour (the bar's text-colour control writes `color` for type text and `textColor` for every other type).
- Agent parity: ops and `zorel_board_add/update` accept `font`, `weight`, `textColor`, `fontPx` (bad values answer `bad_op` with the valid list, a bad colour `unknown_color`); `bold` stays as the short form of `weight`. Outline lists only non-default words (`{hand,regular,text:#0000ff,32px}`); SVG export writes family, weight, size and colour.
- UI: controls `font`, `textColor`, `textWeight`, `textSize` (number field + presets 12..64 + Auto where the element can fit) in the selection bar (note, shape, free text; frame and arrow get all but align) and in the Text tool options; Mod+B toggles bold/regular on the selection. The editing overlay uses the same family, weight, size and colour.
- Not done: per-range (rich) text inside one element; custom font files (system stacks only); the editing overlay keeps its existing few-pixel padding offset from the drawn text.

## Notes status (2026-12-07)

- Author line: a note may carry `author` (display name). Drawn small at the bottom-left in the note's ink at 60% opacity; a 28 px strip at the bottom of the note is reserved for it (`textBox`), and note text is now top-aligned (canvas matches the SVG export, which already anchored notes at the top).
- New notes made by a person get `author` = their live presence name unless the note tool pref `showAuthor` (default true, local-store `zorel.board.toolOptions.v1`) is off. The selection-bar toggle `author` (note family, after the text controls; tooltip "Exibir/ocultar autor") shows/hides it on the selected notes (hide removes `author`) and writes the pref for the next notes. Agent ops/tools: `author` accepted on `add` and `update` (notes only; empty on update removes it); notes made by an agent have none unless it passes one; the outline appends `by "name"` only when set.
- Empty note: muted placeholder "Add text" / "Adicionar texto" at the top-left (ink at 45%), also as the `placeholder` of the editing overlay. Placeholders are canvas-only: the SVG/PNG export is built by board-core `toSvg`, which never draws them. The editing overlay shows the author under the field.
- Not done: strikethrough, link and list rich text in notes (per-range text is out of scope); the author in the tool-options bar (the pref follows the selection-bar toggle only); the SVG export does not draw the author line.

#### W5 status (built 2026-12-07: connector handles and "+" spawn)

Built in `apps/web/.../board/`: `connector-handles.ts` (pure: `plusBoxOf`, `segmentHandles`, `endHandleAt`, `grabOf`, `grabKey`, types `Grab`/`Anchor`), `connector-drag.ts` (ONE session `dragEnd` plus `endAt` landing, `endsApart`, `spawnConnected`, and `startGrab` which dispatches a grab through a table), `handle-cursors.ts` (table gains `plus`, `end`, `bend-x`, `bend-y`; `hoverCursor` takes the grab key first), controller (`grabAt`, `hit(p, slopPx, accept)`, `setAnchor`, `cancelDraft(base)`, overlay carries `plus` and `anchor`; dots hide while interacting or editing), `tools.ts` (select asks `grabAt` first, so handles win over the body and the items below; the Arrow tool is now `dragEnd` too; `Session.cancel?`), `input.ts` (Esc mid-drag calls `session.cancel`, the cursor from the grab), `draw.ts` (hollow round end handles, rounded pill on the elbow's middle segment, glue target outline plus a 3 px bar on the side), `renderer.ts` (`Overlay.anchor`). Core: `elbowBend(arrow, shapes, to)` + `BEND_RANGE` (0.1..0.9) and the exported `facing` in `route.ts`, `SpatialIndex.hit(p, tol, accept?)`. No model change: a free end was already a `Point` in `from`/`to`, v1 JSON, validators, outline and agent ops are untouched.
Behaviour: one selected note/text/rect/ellipse/diamond/frame, editable and not locked, shows 4 dots (20 px out, hit 14 px radius). Drag from a dot: connector `from {shape, side}`, free `to` following the pointer (ghost), the arrow tool's route/head/colour; the source stays selected; released over an item (slop 14 screen px, `index.hit` with an accept filter, so frames only on border/title) the end glues to the nearest side (`facing`, same rule as `auto`), highlighted while dragging; over empty space it stays a free point. Click (< 4 px): a copy of kind/colour/size at a 48 gap (slides along the side past obstacles), connected both ends, selected, one undo step. Selected connector: hollow round handles at both ends (drag re-glues or frees; a press without moving changes nothing; the same item's other side is allowed), a pill on the middle of an elbow Z (stores `bend`, clamped, via `elbowBend`). Alt/Option/Mod while dragging an end: always a free point. Esc cancels any of these sessions (drafts restored through `cancelDraft`). One undo step per gesture. Hit order: dots / connector handles, then resize handles, then the body.
Tests: `connector-handles.test.ts` (segment pill per route kind, end handle hit, grab priority, dot eligibility, cursors), `connector-drag.test.ts` (loose / glued release, highlight, slop, Alt, undo steps, Esc, click spawn and obstacle slide, end handle re-glue and no-op click, pill bend, read-only, locked, the Arrow tool), `input.test.ts` (dot cursor, Esc mid-drag), core `route.test.ts` (`elbowBend`, `facing`).
Browser (Brave, real mouse): screenshots in `/private/tmp/zorel-pw-L8ST/w5/` (a-dots, b-mid-drag, c-loose, d1-target-highlight, d2-anchored, e-connector-handles, f-pill-dragged, g1-end-drag, g2-end-dropped, h-click-spawn).
Open: curved connectors have no handle (the router ignores `bend` for curves; making it a tension needs a core change); the pill is hit-tested on the un-merged route while the scene draws the merged one (they differ only when several connectors share a side); the spawned copy does not open its text field (the owner asked for "selects it"); no Mod+Enter / Mod+Shift+Arrow keyboard spawn yet; label drag (`labelAt`) and the Enter-to-edit label are not part of this slice; the pill jumps to the pointer on press (no grab offset); the select bar can cover the top dot.

## Shared colour picker rollout (2026-12-07)

The board's picker (`apps/web/src/artifacts/shared/color-picker/`) now also serves the sheet and the doc: palette row(s), divider, "in this sheet/document" colours (pure helpers `usedColors` per editor, tested), the person's recents (local store, kinds `sheet` and `doc`), a custom hex field with the native input; an invalid hex is never applied.

- Sheet: two triggers in the dock (text colour, fill colour; `Trigger icon=`). Style fields `tc`/`fc` accept a palette id or `#rrggbb` (shared validation `@zorel/contracts/hex-color`, canonical lowercase; old ids-only files stay valid). The agent's `textColor`/`fillColor` accept hex; anything else is refused with `unknown_color: unknown color X; use a palette id (...) or #rrggbb`. The grid draws a custom colour through `--sheet-tc` / `--sheet-fill` (the only inline colour), palette ids keep their tokens. The old swatch panel (`color-panel.tsx`, `.sheet-swatch`) is gone.
- Doc: the doc had no colour at all; text colour and highlight are the `textStyle` mark's `color` / `backgroundColor` (tiptap `Color`, `BackgroundColor`), hex only, so the palette is the board's tones and tints stored as hex. In the Markdown snapshot they are `<span style="color:#rrggbb;background-color:#rrggbb">` (the same allow-listed span as font family and size; any other colour value stays literal text), so they round trip; a plain Markdown reader shows the span as inline HTML, i.e. the colour is not standard Markdown. The agent writes the same span in `zorel_doc_edit` markdown. Two triggers in the bubble and in the dock (`color-tools.tsx`).
- Left out: no palette ids in doc marks (hex only); no per-cell "used" across a selection; the board's own messages were not moved to the shared `pm` words.

