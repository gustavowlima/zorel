# icons
keywords: icons, @zorel/icons, ICONS.md, lucide, svg, pixel perfect, stroke grid, soft, packages/icons, draw-icons, comment-plus, agent icon, migration, migrate, filled, icon-fill, ZIcon, lucide-map
status: active
updated: 2026-12-07

## current

- The Zorel icon set is `packages/icons` (`@zorel/icons`, `/native` for the phone); the spec is `packages/icons/ICONS.md` (read it before drawing or changing an icon). Style = the owner spec approved 2026-12-07 from 8 reference icons: UI stroke icons, 24 canvas, quadratic corners, stroke 1.5, no fills, no solid parts, no opacity, golden rule "no stroke crosses, touches or enters another" (gaps >= 1 px at the drawing's size; plus junctions and line-ends-on-a-centre-line joins are allowed). 188 icons.
- One drawing per icon (`name.svg`, 24) since 2026-12-07, scaled by the browser to `size` (outline-set look: 1.5 on 24 = 1 px at 16). Live area 3.25..20.75 (tips/circles one grid step more); centre lines on .25/.75 except the centre 12, which stays exact (symmetric shapes keep their axis; centred circles get a .25/.75 radius). `drawingFor`, `sizes.ts` and the -20/-16 files no longer exist. Full-box squares go through `c.optical` (0.9 around the centre); `pause` is two full-height lines. Board tool bar uses `Move`, `Shapes`, `Connector` from the set (the app's own ShapesIcon/ConnectorsIcon are gone).
- Sources are code: `draw/icons-*.ts` (nominal 16 space; `icons-owner.ts` last, overrides) through `draw/pipeline.ts`; `draw/check.ts` checks the final SVG (grid, live area, gaps, folds) and fails `bun run draw` and `bun test packages/icons/src`; `draw/exceptions.ts` is the empty list of accepted deviations. `bun run draw` writes `src/svg/`, `bun run build` writes `src/generated/` and `src/names.ts`. Never hand-edit those.
- No filled state: `filled`, `fill`, `strokeWidth`, `absoluteStrokeWidth` are accepted by `ZIcon` / `ZNativeIcon` and ignored; no call site used `filled` (checked in apps/web, packages/ui, apps/mobile). `ICON_FILL` and `--icon-fill` no longer exist. A selected state is colour + background at the call site.
- The agent icon is the agent's face: a rounded square with two upright eyes (the hexagon went with the old logo, 2026-12-30), never a sparkle. Plus modifier top-right with a cut gap (`comment-plus`, `file-plus`, `image-plus`); off state = a slash with a gap cut (`eye-off`, `pin-off`, `cloud-off`).
- Components are drop-ins for `LucideIcon` (`ZIcon`). Ids that shadow browser globals export as `ErrorIcon`, `DocumentIcon`, `ImageIcon`, `FileIcon`, `TextIcon`, `CommentIcon`, `HistoryIcon` (`scripts/naming.ts`).
- The map `scripts/lucide-map.ts` is COMPLETE (217 names); `bun run migrate -- <path...> [--dry-run] [--target web|native]` rewrites imports (tests `src/migrate.test.ts`). Stage 3b (run it on apps/web and packages/ui, drop the old package) status: see the main session; apps/mobile imports nothing from the old package.
- Gates: `bun check -p packages/icons/tsconfig.json`, `bun test packages/icons/src`; both are in the root `check:app` and `test`, and `packages/icons/**` is in the desktop.yml paths.
- Review: gallery `packages/icons/preview/index.html` (`bun scripts/gallery.ts`, 188 icons shown at 24/20/16).

## avoid

- Overriding `stroke-width`: the gaps are drawn for the width in the file.
- Bringing back per-size drawings: rejected 2026-12-07, a 1.5 stroke drawn at 16 reads heavy next to text.
- A fill, a solid part, opacity or a second tone in a drawing; a stroke that touches or crosses another (use a gap, a join or a cut).
- A new icon outside the pipeline (hand-written path data), masks/clipPaths/ids in svg, a second tone.
- Copying path data from another icon package.
