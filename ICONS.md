# ICONS.md

The spec of the Zorel icon set (`packages/icons`, package `@zorel/icons`). Rules, pipeline and the reasons behind them; the SVG files and the code hold the rest.

## Origin

The set follows the owner spec, approved on 2026-12-07 from eight reference icons (search, filter, sort, plus, trash, bell, settings, home): original UI stroke icons on a 24 canvas, simple geometry, quadratic corners, one weight, one tone, nothing solid, and no stroke that touches or crosses another. Every icon of the set is drawn in that vocabulary. On 2026-12-07 the owner moved the set to the outline convention of the common UI sets: one 24 drawing per icon with a wider live area, scaled by the browser to the display size, so at 16 px the stroke reads as about 1 px. The eight reference icons are `search`, `filter`, `sort-asc`, `plus`, `trash`, `bell`, `sliders` and `house`; they are the quality bar when a new icon is judged.

## Rules

| Trait | Rule |
|---|---|
| Canvas | One drawing per icon, `viewBox 0 0 24 24`, shown at any size (16 in rows and menus, 20 in headers, 24 large). |
| Live area (stroke centre lines) | 3.25 to 20.75. Tips, circles and curve apexes may pass the box by one grid step (2.75..21.25). Owner paths written in the old 4.5..19.5 space are mapped onto it by `c.own*`. |
| Grid | A stroke centre line that is straight, a tip or the extreme of a circle sits on `.25` or `.75`, so both edges of the 1.5 stroke land on whole device pixels at 2x. A value halfway between two grid points goes toward the canvas centre (mirrored pairs stay mirrored and the live area holds); a value exactly on the centre (12) stays there, and a circle on the centre gets a radius on .25/.75, so a symmetric shape keeps its axis. The checker accepts 12 as on the grid. Smooth curve apexes are not graded. Circles use a diameter that is a multiple of .5 so both extremes are on the grid; `whole: true` forces a whole diameter (the zoom icons). |
| Weight | 1.5 in the 24 drawing, fixed in the file; it scales with the display size (1 px at 16, 1.25 at 20). Never override `stroke-width`. |
| Construction | Stroked paths and circles only, `fill="none"`, `stroke="currentColor"`, round caps and round joins. No fill, no solid part, no opacity, no second tone. A source that was solid becomes an outline (when its short side is at least 4 px), a line along its long side, a small ring (dot) or a ring. |
| Corners | Quadratic corners, radius on the centre line (24 / 20 / 16): large `R` 2.25 / 2 / 1.75, medium 1.75 / 1.5 / 1.25, small 1.25 / 1 / 1, tiny .75 / .75 / .5. Inner radius is about 1 to 1.5 (centre radius minus half the stroke). Large for outer boxes, small for inner parts. A radius never exceeds half the side it sits on. |
| Dots | A small ring: radius .5 (bigger dot .75 at 24 and 20, .5 at 16). Never a filled disc. |
| Golden rule | No stroke crosses, touches or enters another. A line stops at the neighbour's edge or leaves a gap. Gaps are at least 1 display px at the drawing's size (centre distance 2.5) and about 1.5 where there is room. Allowed: a plus junction (two straight 2-point lines crossing: plus, x, hash, crosshair), and a join, where a line ends on the centre line of another shape (a ring, a stem, a box edge). |
| Joins | For a joined pair the checker needs a centre distance of 2.0 beyond 3.2 px from the junction (the first 3.2 px are the wedge the two strokes make); two lines leaving one host also need 2.0. Arrow heads are such wedges, so a head arm is at most 2.8 px of nominal length. |
| Optical exceptions | A glyph that reads small beside full shapes (cursor, play, bolt, terminal, eraser) is drawn through `c.optical` above 1 (1.08 to 1.15). Bars that were short solids (pause, chart) are full-length lines. Board tools: `move` (pan, four arrows), `shapes` (square and circle), `connector` (elbow from a dot to an arrow head), `frame` (a box with its name line above), `embed` (a window with code brackets). |
| Inner details | Shorter than the outer shape, never touching it, same weight as the outline. |
| Optical size | Round parts use the same extents as square ones; symmetric shapes centre exactly on 12. A square that fills the whole live box (panels, sheet, table, grid, send, group, row/column insert) is drawn through `c.optical` at 0.9 around the centre (box 4.25..19.75), so it does not read bigger than a circle or a glyph beside it. |
| Modifier (plus) | Top-right, centre at nominal (11.5, 4.5), arms 2 / 1.75 / 1.5 from the centre (24 / 20 / 16), round caps. The base outline is cut by a circle of radius 5 / 4.5 / 4 around the centre: the stroke stops at the gap, no fill-only shape sits behind it. Where the corner is a fold (the document) the plus takes the fold's place. Other modifiers (a badge, a slash) are also cut by a gap or are a ring. A positional plus (row and column insert) is a dot ring in the half it adds to at 24, and is dropped at 20 and 16 (the divider moves to the narrow side instead). |
| Slash | The off state of an icon (`eye-off`, `pin-off`, `cloud-off`) is a diagonal line with the shape cut around it by radius 1.5 + gap (gap 1 / 1.25 / 1.5 at 16 / 20 / 24). |
| Signature | Round joins, small rings for dots, a plus top-right with a gap. No AI sparkle: the agent is a hexagon ring with an open hexagon inside (the honeycomb of the logo). |
| Selected state | There is no filled state. `filled` and `fill` are accepted by the components and ignored. A selected icon is shown with colour and a background at the call site. |

## Pipeline

`packages/icons/draw/` builds the files: `bun run draw` writes `src/svg/<name>.svg` (24) and checks it; `bun run build` writes `src/generated/` and `src/names.ts`. Source geometry lives in `draw/icons-*.ts` (one function per icon, nominal 16 space: live box 2..14, centre 8, step 0.5); `draw/pipeline.ts` is the one function every icon goes through, `draw/check.ts` reads the final SVG text and fails the build when a drawing breaks a rule, `draw/cut.ts` cuts a path where it comes near another stroke, `draw/exceptions.ts` lists accepted deviations (empty).

```ts
export type DrawSize = 16 | 20 | 24
export const SPECS = {
  24: { S: 24, m0: 4.5, m1: 19.5, R: 2.25, rm: 1.75, rs: 1.25, rt: 0.75, dr: 0.5, dr2: 0.75, pa: 2, prg: 5 },
  20: { S: 20, m0: 3.75, m1: 16.25, R: 2, rm: 1.5, rs: 1.0, rt: 0.75, dr: 0.5, dr2: 0.75, pa: 1.75, prg: 4.5 },
  16: { S: 16, m0: 2.25, m1: 13.75, R: 1.75, rm: 1.25, rs: 1.0, rt: 0.5, dr: 0.5, dr2: 0.5, pa: 1.5, prg: 4 }
}
// sc = (m1 - m0) / 12 : the nominal live box 2..14 maps to the centre-line range [m0, m1] of the size
// P(v): stroke-centre coordinate = S/2 + (v - 8) * sc, snapped to .25 / .75 (a tie goes toward the canvas centre)
// L(v): a length (radius, arm) scaled and snapped to .25
// by(a16, a20, a24): a value that differs per size (a detail that does not fit at 16)
// d(pts, radii, closed): rounded polyline through sized points, corner radius clamped to half of each adjacent side
// circle(cx, cy, r, { whole }): a stroked circle with a common diameter that is a multiple of .5
// cutShape / cutBox(...): an outline stopped at the gap around the plus; slash(x1, y1, x2, y2): a line plus a gap cut in what is already drawn
// solid(...), dot(...), solidDisc(...): sources written as solids; they come out as an outline, a line or a ring
const svg = (S, els) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${els}</svg>`
```

Sources: `icons-shell` (arrows, controls, zoom, eye, link, rotate), `icons-kinds` (documents, tables, images), `icons-doc` (text editing, calendar-like), `icons-board` (board, alignment, people, status), `icons-objects` (files and places, devices, tools), `icons-owner` (the eight reference icons plus `list`, `grid-2x2`, `folder`, `agent`, `comment`, `share`, `people`, `check`, redrawn by hand per size where the pipeline output was not enough; they override the other files). Authoring an icon: `name: (c) => { c.box(2, 3, 14, 13, "M"); c.line(5, 7, 11, 7) }`. A source may branch per size with `c.by(a16, a20, a24)` or `c.S`.

Checks (`draw/check.ts`, run by `bun run draw` and by `src/icons.test.ts` on every shipped file): grid (straight edges, tips, circle extremes), live area, minimum gap between strokes (centre distance 2.5, joins 2.0), self-folds, and the relaxed rules for joins and for crossings of two straight lines. A smooth apex (turn under 25 degrees, plateau up to 3 samples) is not graded.

## Sizes

- One drawing per icon (24). The components keep `viewBox="0 0 24 24"` and set `width`/`height` to the requested `size`; the browser scales it.
- Shown at 16 the 1.5 stroke is 1 display px (2 at 2x), at 20 it is 1.25, at 24 it is 1.5: the outline weight of the common UI sets.
- Edges are on device pixels only at 24 and 2x. At 16 and 20 nothing is on the pixel grid; that is the accepted price of one thin weight across sizes (see Decisions).
- `drawingFor` and the 20 / 16 drawings were removed on 2026-12-07; the per-size branches of the sources (`c.by`, `c.S`) now always take the 24 branch.

## Shared parts

Defined in `draw/icons-kinds.ts` and the pipeline; copy by calling the same helper, never by retyping numbers.

- Page (document body): nominal `(3,2) (9.5,2) (13,5.5) (13,14) (3,14)`, radii medium, tiny, tiny, medium, medium; text lines start at x 5.5.
- Box: `c.box(x1, y1, x2, y2, r)`; large radius for outer boxes.
- Plus modifier and its gap: `c.cutShape` / `c.cutBox`, plus centre nominal (11.5, 4.5); used by `comment-plus`, `file-plus`, `image-plus`.
- Dots: `c.dot(x, y)` (ring r .5), `c.dot(x, y, true)` the bigger ring.
- Arrow head: two arms from the tip, 45 degrees from the shaft (turn arrows use 56 degrees at 16 and 3 x sc nominal at most).
- Hexagon (agent): pointy-top hexagon ring with rounded corners and an open hexagon in the middle, both on the centre.
- Stem and base of the bell, the pillars of the trash, the circles of sliders: copy from `icons-owner.ts`.

## Decisions

- **Superseded 2026-12-07: one 24 drawing, scaled.** The per-size drawings drew a 1.5 stroke at 16, about 9 % of the icon, and read heavy beside 14 px text. The owner chose the thin outline look instead (1.5 on 24, shown at 16 = 1 px). The grid and gap rules still hold for the 24 drawing.
- **(History) Pixel grid per size, not one scalable drawing.** Measured in a real browser at device ratios 1, 2 and 3 on the 16 shared icons of the first proof: share of lit pixels that are partially covered, lower is crisper.

  | Drawing | 1x | 2x | 3x |
  |---|---|---|---|
  | earlier set, 16 | 58.8 | 21.9 | 24.5 |
  | earlier set, 20 | 31.4 | 16.6 | 11.7 |
  | spec box 20, not snapped | 65.9 | 38.8 | 28.6 |

  The Stage 1 proof of the snapped drawings (`tmp` sheets, not kept in the repo) was measured against these rows with the same method (render at ratios 1, 2, 3, count lit pixels under 92 % coverage); the partial pixels that remain are rounded corners, diagonals and curves, which cannot be crisp. Re-measure with the method above when the grid rules change.
- **(History) Stroke 1.5 at every size.** One weight across the set. The 20 and 24 drawings keep it so a header icon and a menu icon read as the same pen.
- **(History) Three drawings, 24 / 20 / 16**, replaced by one 24 drawing on 2026-12-07.
- **No fills, no solid parts.** The earlier set had a translucent selected fill and solid parts (table header, board note, dots). Both are gone: the selected state is styled by the app with colour and background. `filled` stays in the component props only so call sites keep compiling.
- **Junction convention.** From the owner examples: a line may end on another shape's centre line (settings and share lines end on a ring). That counts as a join and is allowed with the relaxed centre distance above.
- **Tips and circles may pass the box by one grid step**, so a search handle, a pin tip or a circle does not look smaller than a box.
- **Where a nominal source is tight at 16, the 16 drawing is raw**: `sort`, `trash`, `sliders`, `grid-2x2`, `agent`, `share`, `people` (and `sliders` and `bell` at 20) are drawn by hand in owner coordinates in `icons-owner.ts`.
- **Components are drop-ins for the old library type**: `ZIcon` takes `size`, `className`, `style`, `title`, `aria-label`, `aria-hidden`, `color` (CSS colour), any other SVG attribute; `strokeWidth`, `absoluteStrokeWidth`, `filled` and `fill` are accepted and ignored. Components whose id would shadow a browser global get the suffix `Icon` (`ErrorIcon`, `DocumentIcon`, `ImageIcon`, `FileIcon`, `TextIcon`, `CommentIcon`, `HistoryIcon`).
- **Mapped, not drawn**: Orbit maps to `agent`. Other old names without a close object were drawn as objects: Box = `package`, Cpu = `chip`, Brain = `brain`, Zap = `bolt`, Home and House = `house`, Send = `send` (arrow up in a rounded square), SquareTerminal = `terminal-window`.
- **comment-plus is the cut-out variant** (the plus in the bubble's top-right corner, the outline cut around it). The inside-plus candidate is also drawn in the gallery.
- **Agent icon = hexagon ring with an open hexagon inside**, not a sparkle (owner rule; the small centre ring read as a nut, replaced 2026-12-07).
- **Names are objects, not features** (`document`, `board`, `person`); the old package names are only keys in `scripts/lucide-map.ts`. Merged duplicates (link and link-2, code and code-2, home and house, filter and funnel).
- Rejected: duo-tone, masks for gaps (ids repeat when inlined), a `strokeWidth` prop (the gaps were drawn for the width in the file), letters inside icons (only the heading levels, where the digit is the concept).

## Migration

`bun run migrate -- <path...> [--dry-run] [--target web|native]` (in `packages/icons`, or `bun packages/icons/scripts/migrate.ts`) rewrites the imports of the old icon package to `@zorel/icons` (`@zorel/icons/native` under `apps/mobile`, native types `ZNativeIcon`), renames the identifiers in the file to the component names of the set, keeps the props and is idempotent. A name that is already taken in the file keeps an alias. The map is `scripts/lucide-map.ts`; see `packages/icons/MIGRATION.md` for behaviour changes.

## Neighbors

Render new icons on a sheet beside the eight reference icons and next to `document`, `table`, `comment-plus` and `share` at 24, 20 and 16 (the `draw-icons` sheet tool, dark), and look for one that is heavier, lighter, busier or different. The gallery is `packages/icons/preview/index.html` (`bun scripts/gallery.ts`).
