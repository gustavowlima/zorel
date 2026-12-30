# design-system
keywords: ui, design, new design, tailwind, tokens, theme, button, css, icons, focus ring, scrollbar, DESIGN.md, PRODUCT.md, packages/ui, tokens.css, native-tokens, impeccable
status: active
updated: 2026-12-30

## current

- NEW DESIGN, whole app (2026-12-30, owner approved direction A from pictures: "premium but calm", keep all content but give it room, subtle, never flashy). The guide is `apps/web/DESIGN.md`; it replaces every earlier look entry (Inter, radius 24, hexagon faces, labelled sidebar). Decisions: charcoal steps (frame #090909, sheet #171717, card #1f1f1f); Geist + Geist Mono served by the app; 28px place titles; radii 8 control / 12 card / 16 sheet and dialog; 68px rows in cards with hairlines, side column without boxes, 48px between sections; 52px icon rail + optional 248px column + one rounded sheet; phone = bottom tabs, Chats and More as pages; agents = rounded square tinted with their hue, two eyes whose shape comes from the name; work folded inside the reply as a thread; dark only, no focus rings. Colour: amber waits for the person, blue the one main action, green the step happening now, red failure text, one hue per artifact kind.
- Tokens: `packages/ui/src/tokens.css` is the source; after a change run `bun packages/ui/scripts/native-tokens.ts` (CI does not check it) and update DESIGN.md.
- NO focus rings (2026-12-06, owner): global `:focus-visible { outline: none; }` in `apps/web/src/styles.css`. A few components still draw an outline (new agent picks, meeting bot, comment thread, editor embeds): do not add more.
- Icons come from `packages/icons` (`@zorel/icons`), spec `packages/icons/ICONS.md`, memory `icons.md`.
- Kind identity colour (2026-12-07, owner): one hue per artifact kind (`--kind-*`, set by `data-kind`), identity only, never an action; the icon and word travel with it.
- Artifacts load with ONE centred circular progress (`CenterSpinner` in packages/ui surface.tsx: role=status + aria-label from the feature messages, 28px ring, accent arc on border track, transform-only spin, hidden for 150ms so fast loads never flash, min-height 160px fills the container, static ring under reduced motion), never a content skeleton. Used by shell, doc/sheet/table/board editors, comments panel, embed card + picker, viewers, artifact list; mobile has its own `CenterSpinner` (ActivityIndicator) in ui-feedback.tsx. Skeletons stay elsewhere (home, inbox, memory, chat).- Dialog takes `className` and `header(title)` (2026-12-06, spec 042): a dialog with its own fixed layout (Back, hint, Close) keeps the Heading as its accessible name.
- global scrollbars (2026-12-06, user: the model picker's bar was a fat grey 14px one; one path per engine since 2026-12-06 review): ONE rule in `apps/web/src/styles.css`: the `*::-webkit-scrollbar*` block (6px, transparent track, no buttons, 999px thumb, `*:hover` brightens it) draws the bar in Chromium and WebKit/Tauri; `scrollbar-width: thin` / `scrollbar-color` live ONLY inside `@supports not selector(::-webkit-scrollbar)` (Firefox), because Chromium ignores `::-webkit-scrollbar` on any element that sets either property (two renderers with different widths). Thumb tokens `--color-scrollbar` / `--color-scrollbar-hover` in `packages/ui/src/tokens.css`. `.chat-scroll` keeps `display: none` + `scrollbar-width: none` (ScrollRail replaces the bar). Avoid: per-component scrollbar colours or widths; ANY `scrollbar-color`/`scrollbar-width` outside that `@supports` block except `none` to hide a bar (an element that sets one gets the wide native Chromium bar: `.rt-grid-head` in routines.css must not set `scrollbar-color`, its 15px bar no longer matches the body's 6px).
- No AI sparkle icons on buttons (the user removed it from "Create with AI"). Icons only where they name the action plainly.
- Motion: animate transform and opacity only (GPU). A blur on a whole screen or SVG groups rotating repaint every frame and stutter; a small blur on a short word is fine. Moving decorations are HTML layers turned by transform (OnboardingSet's agents), not SVG.
- access request card (2026-11-22, spec 025 design.md): `full` and `hosts` requests are kinds of the existing approval card, never a new surface. Words come from the catalog through a structured proposal; the agent's reason only as a labelled quote. Sections: reason, what changes (level from → to, or host chips in ASCII/punycode), risk (warning icon + text), undo link to the agent page's Tools and access. Approve is a verb (Give full access / Allow sites); no Always allow; Enter never approves full access. Hosts chip = the always-allowed chip. Deny stays "Negar". No gendered pronouns for agents in copy
- chat markdown (2026-11-13): a code span that is only "@handle" of a known agent is that agent's mention chip, since models quote handles.
- option tags (2026-12-07, table editor): a tag is the palette colour as a tint, `color-mix(in srgb, var(--palette-c-<id>) 16%, transparent)` fill, 38% border, text mixed 68% with `--color-text`, radius `--radius-tag`, height 22; the nine palette ids map to tokens in `artifacts/shared/palette.css` (`--palette-c-*`, shared by the editors); panels that fill a popover use `--radius-inset` for their rows and fields. A dialog must not be opened from a FloatingPanel (its press counts as outside): confirm inline, or from the editor after closing the panel.
- Top-bar breadcrumb: compose `<Crumbs><Crumbs.Link/><Crumbs.Current/></Crumbs>` (apps/web/src/shell/crumbs.tsx) as TopBar `crumbs`; page actions go in TopBar children, not in the page body. No kind icon in the header.
- className: always `cx("base", cond && "mod", className)` from @zorel/ui; never a template literal (user rule).
- Menu panels are composed from the kit parts (MenuList role "group" for mixed panels, MenuSearch, MenuSection, MenuRow with `trailing`, MenuCheckboxItem, MenuSeparator, MenuFooter; Popover `body="menu"` drops the form padding; `menuScrollStyles` is the one scroll look); no bespoke menu rows or CSS in a screen.
- shared shells (2026-12-16): search = SearchBar (screens: `useScreenSearch`); side panel = SidePanel inside Presence; menus = the same entries in Menu and ContextMenu (`type: separator | section`), icon by id from `actionIcon`, destructive rows last with their own divider; typed menus compose MenuGroup

## avoid

- A redesign nobody asked for: the current look was approved from pictures; show pictures first for a new one.
- Gradients, glows, decorative backgrounds behind controls, big numbers, coloured count badges (owner: subtle, not overdone).
- Animating `filter: blur` on large areas or rotating SVG groups continuously (jank).
- Copying code or CSS from projects whose license forbids it (noncommercial licenses such as PolyForm Noncommercial): other apps are a source of ideas only; anything copied needs a compatible license and an entry in NOTICE.
- A provider logo on a white background (the Codex colour variant had a white tile): use the mono one.
- a11y props via conditional spread on an svg: biome does not see them (noSvgWithoutTitle).

## target

- authority: `apps/web/PRODUCT.md` (what the product is) + `apps/web/DESIGN.md` (how it looks and behaves).
- Superseded entries were removed on 2026-12-30; their history is in git and in `changelog/design-system.md`.
