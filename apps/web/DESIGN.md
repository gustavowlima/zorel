---
name: Zorel
description: An AI agent workspace for code, dark, compact and quiet.
colors:
  frame: "#090909"
  canvas: "#121212"
  sidebar: "#090909"
  surface: "#1c1c1c"
  raised: "#252525"
  float: "#292929"
  field: "rgb(0 0 0 / 18%)"
  border-field: "rgb(255 255 255 / 14%)"
  border-field-hover: "rgb(255 255 255 / 26%)"
  dialog: "#232323"
  border-floating: "rgb(255 255 255 / 15%)"
  border-field-focus: "rgb(146 187 255 / 60%)"
  border-focus: "#92bbff"
  control: "rgb(255 255 255 / 8%)"
  control-hover: "rgb(255 255 255 / 13%)"
  control-active: "rgb(255 255 255 / 17%)"
  code: "rgb(255 255 255 / 5%)"
  provider-anthropic: "#d97757"
  border-subtle: "rgb(255 255 255 / 9%)"
  border-strong: "rgb(255 255 255 / 14%)"
  text: "#f2f2f2"
  text-secondary: "#d6d6d6"
  text-muted: "#a8a8a8"
  text-dim: "#989898"
  signal-blue: "rgba(47, 106, 214, 1)"
  signal-blue-hover: "rgba(38, 90, 190, 1)"
  signal-blue-text: "#92bbff"
  signal-blue-soft: "rgb(0 124 247 / 16%)"
  signal-blue-faint: "rgb(0 124 247 / 8%)"
  signal-blue-line: "rgb(0 124 247 / 40%)"
  success: "rgba(78, 190, 126, 1)"
  success-faint: "rgba(78, 190, 126, 0.07)"
  success-line: "rgba(98, 207, 155, 0.3)"
  warning: "rgba(229, 160, 75, 1)"
  danger: "#ff8983"
  danger-soft: "rgb(255 137 131 / 14%)"
  success-soft: "rgba(78, 190, 126, 0.16)"
  on-accent: "#ffffff"
  overlay: "rgb(0 2 6 / 42%)"
  diff-add: "rgba(78, 190, 126, 0.1)"
  diff-del: "rgb(255 137 131 / 10%)"
  agent-lavender: "#9d6bf5"
  agent-aqua: "#14b8a6"
  agent-rose: "#f0479a"
  agent-lime: "#aab82c"
  agent-orchid: "#dd96cd"
  agent-coral: "#eb9a75"
  on-agent: "#0b0c10"
  eye: "#0b0c10"
  brand-blue: "#007cf7"
  brand-violet: "#795cf6"
  brand-soft: "#bcd4ff"
  brand-glow: "rgb(0 124 247 / 14%)"
typography:
  display:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "36px"
    lineHeight: "40px"
    fontWeight: 600
  title:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "17px"
    lineHeight: "24px"
    fontWeight: 600
    letterSpacing: "-0.018em"
  lead:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "15px"
    lineHeight: "23px"
    fontWeight: 600
  body:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14px"
    lineHeight: "21px"
    fontWeight: 400
  body-medium:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "14px"
    lineHeight: "21px"
    fontWeight: 500
  small:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "13px"
    lineHeight: "18px"
    fontWeight: 400
  label:
    fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "12px"
    lineHeight: "16px"
    fontWeight: 500
    letterSpacing: "0.01em"
  code:
    fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "12px"
rounded:
  tag: "6px"
  inset: "6px"
  item: "9px"
  menu: "12px"
  toolbar: "14px"
  tile: "16px"
  block: "16px"
  card: "16px"
  sheet: "16px"
  dialog: "16px"
  panel: "24px"
  row: "24px"
  control: "9px"
  pill: "999px"
spacing:
  control-xs: "26px"
  control-sm: "30px"
  control: "36px"
  control-lg: "44px"
  1: "4px"
  2: "8px"
  3: "12px"
  4: "16px"
  6: "24px"
  8: "32px"
components:
  button-default:
    backgroundColor: "{colors.signal-blue}"
    textColor: "{colors.on-accent}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
    padding: "0 16px"
  button-default-hover:
    backgroundColor: "{colors.signal-blue-hover}"
  button-secondary:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
    padding: "0 16px"
  button-secondary-hover:
    backgroundColor: "{colors.control-hover}"
  button-secondary-active:
    backgroundColor: "{colors.control-active}"
  button-ghost:
    textColor: "{colors.text-muted}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
    padding: "0 16px"
  button-ghost-hover:
    backgroundColor: "{colors.control-hover}"
    textColor: "{colors.text}"
  button-destructive:
    backgroundColor: "{colors.danger-soft}"
    textColor: "{colors.danger}"
    typography: "{typography.body-medium}"
    rounded: "{rounded.control}"
    height: "{spacing.control}"
    padding: "0 16px"
  button-destructive-hover:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.on-accent}"
  input:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text}"
    typography: "{typography.body}"
    rounded: "{rounded.item}"
    height: "{spacing.control}"
    padding: "0 12px"
  sidebar-item:
    textColor: "{colors.text-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.row}"
    height: "{spacing.control}"
    padding: "0 10px"
  sidebar-item-active:
    backgroundColor: "{colors.canvas}"
    borderColor: "{colors.border-subtle}"
    textColor: "{colors.text}"
  badge-neutral:
    backgroundColor: "{colors.control}"
    textColor: "{colors.text-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "20px"
    padding: "0 8px"
  badge-accent:
    backgroundColor: "{colors.signal-blue-soft}"
    textColor: "{colors.signal-blue-text}"
    typography: "{typography.label}"
    rounded: "{rounded.pill}"
    height: "20px"
    padding: "0 8px"
  card:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.card}"
    padding: "16px"
---

> **Where this file lives (2026-11-30, spec 036).** It moved from `apps/desktop` (the GPUI client, deleted) to `packages/app` and, the same day, with the whole UI, to `apps/web`, beside the React UI it describes. It was written for a web app, then a native one, and is now the reference for the React app in `apps/web`. Mapping from the old words: `src/theme/tokens.rs` and `styles.css` (`--z-*`) become `packages/ui/src/tokens.css` (`--color-*`, `--text-*`, `--radius-*`, `--control-h*`); the `ui/*.rs` modules and `src/ui` primitives become `@zorel/ui` (`packages/ui/src/components`, styled by `components.css`, behaviour from React Aria Components); `type_step` and the px-scale ratchets are retired (below). History is kept: dated notes that name GPUI mechanics stay in place, marked **(retired)** when the rule only existed because of GPUI.
>
> **Rules that still hold, unchanged:** one signal blue and one primary action per view; tone steps for depth, never a shadow on cards; the six type steps; agents are faces and an agent colour lives only on its face; states carry an icon and a word; waiting is amber; concentric radii; the Dialog Rule; motion under 300 ms and none under reduced motion; hover only with a fine pointer; every control has an accessible label and keyboard use (no focus ring, by decision, see Focus below). **Gap:** nothing yet enforces the token and scale rules mechanically in `apps/web` (the old `check:ui` and `check:native-ui` ratchets are gone and their replacement is not written); the only guards today are `ui.test.tsx`, `tokens.test.ts`, and the import tests (`no-tauri-import.test.ts`, `screens/no-contracts-import.test.ts`).

# Design System: Zorel

## Canvas parity (spec 029, 2026-11-24) — read first

Normative; it overrides every section below where they disagree. The source of truth is the Doop canvas QCZDK_vZug
(https://design.beyondthebytes.com.br/c/QCZDK_vZug); the code mirrors it in `packages/ui/src/tokens.css` (the source of the tokens since 2026-11-30; it replaced `src/theme/tokens.rs`). Status and backlog:
`specs/029-canvas-parity/README.md`. The colour values in this file's front matter are the canvas's; the longer prose
under them, written for the older palette, is the record where it names other numbers.

- **Surfaces**: black ground behind everything (`frame`, also the sidebar); the content **panel** is `canvas` #0c0c0e
  with a hairline and radius 24, starting 52px down; **cards**, popovers, dialogs and toasts are `surface` #111112.
  Depth is a step of tone and a 9% white hairline, never a shadow on cards or rows; only what floats (menus,
  toasts, dialogs on a 55% veil) has a shadow.
- **Text**: white; secondary 82%, muted 60%, dim #8a8b97. **Signal blue** #0a84ff, one primary action per view.
  States always carry an icon and a word: success #30d158, waiting #ff9f0a, danger #ff453a.
- **Shapes**: controls, chips, segments and tabs are pills (999); rows and nav items 24 (a pill at 36px); cards 20;
  dialogs and the panel 24; menus 14. Concentric: the inner shape is smaller than the outer.
- **Type**: Inter 400/500/600/700; label 11.5, small 12.5, body 14, lead 15, title 17, headline 30 (the first run's
  step headline, bold), display 36 (Home and the first-run hero, bold). Selecting never changes a weight.
- **Page controls live in the header** (2026-12-24, owner decision): a page's tabs, filters, view switch and actions go in
  the top bar, never in a row of their own over the content. A page inside a screen (a settings section, a memory view)
  sends them there with `PageControls` (`shell/top-bar.tsx`). In order: search, filters, tabs, the primary action last.
  In a narrow window the tabs scroll sideways; the title and the buttons keep their size.
- **Page tabs** are the ScreenTabs capsule in the top bar: a faint track with a hairline, 30px options, the chosen one on
  the selection wash with a hairline. A screen's search is an
  icon in the top bar (⌘F) that opens the `SearchBar` floating over the top right of the content: it never moves what is
  under it (2026-12-24, owner decision; the same in a chat, an editor and a meeting).
- **Settings choices** use the compact field variant of `Select`. Agents are faces; Zorel's is the
  first (lavender) one, never a logo tile.
- **Neutral greys** (2026-12-24, owner decision; replaces the site's blue-tinted surfaces): surfaces, texts and field edges carry no hue. Blue is for actions, focus and what is switched on.
- **Chosen** (2026-12-24): a chosen tab or segment is `control-active` with `text`; a chip or button that is on is `accent-soft` with `accent-text`. A place in a navigation list keeps the neutral `select` wash, and only its icon turns `accent-text`.
- **Palette from the site** (2026-12-24): the app wears the palette of zorel.dev's app window: near-black cool surfaces, blue-grey text. The site's look stops there: Home is a work screen, so no serif, wave, glow or cards for ideas.
- **Home, left-aligned** (2026-12-24; replaces the centring, the 72px face and the idea chips of the next entry): the face of who answers (48px) beside a greeting by name (the question when no name was given) and one line that says what to do now, the chat's own `MessageBox` with nothing restyled, its pickers under it (`Select variant="toolbar"`), and the suggestions in the same list rows as the rest of the page, each with a line on what to say or expect.
- **Home** (2026-12-16): one centre, continuing the first run. The face of who answers (72px, its room kept while loading),
  the question, the message box, then its pickers (who, project, model) **outside the box, right under it**, quiet (no border
  or fill at rest) so they don't read as ideas, then the ideas. Below, only what exists: needs you, working now, the brief,
  and one "pick up where you left off" list (tasks, chats and artifacts, latest first, five at most). Nothing is said twice:
  no greeting line, team row, counts or empty boxes. Colour belongs to the agents, the send button and what waits; every list
  shares its columns (28px mark, text at 54px) and the ideas are muted, so the box stays the loudest thing.
- **First run** (2026-12-16, replaces the six steps): one question per screen (name, AIs, what to hand off, meet the
  agent) in a centred 440px column on the frame. Above it, in the same place on every step, the **stage**: one drawing
  that every answer builds (the mark's seven cells, then one cell per AI lit with its logo when connected, then a single
  cell where the agent's face is drawn). Nothing on it is swapped or decorative, the mark never moves on a key typed, and
  it is the one place allowed past 300ms (1100ms, transform and opacity; the question leaves in 240ms and the next comes in over 560ms, the owner found faster ones rushed). Header: Back, the step cells, Skip. One primary
  action, centred under the answer; Enter goes on. What is not needed to start is asked where it matters (suggestions on
  Tasks › Today, notices on the inbox).

## Design refresh (spec 018, 2026-11-12) — read first

Normative for everything below; where an older section disagrees, this one wins (specs/018-design-refresh/spec.md).

- **Shared styles** live in `packages/ui/src/tokens.css` and `packages/ui/src/components`. Screens use the shared components and semantic tokens. Keep native controls consistent with their component equivalents.
- **Forms** use 36px controls, 12px horizontal padding on fields (16px on buttons) and 9px corners. Allow multiline fields to grow. Use 30px controls in compact rows and toolbars, 26px for extra-small actions and 44px for large actions. Keep page actions aligned in the 52px top bar.
- **Hierarchy** uses 17px semibold dialog headings, 15px semibold group titles, 14px regular values, 13px labels and hints, and 12px metadata. Leave 6px between a label and its field, 12–16px between fields and 24px between sections. Use spacing to group related controls and keep one primary action per context.
- **Corners** follow the scale above. Use `rounded-block` for settings groups, `rounded-tile` for task cards and `rounded-card` for larger cards. Dropdowns, context menus, submenus and popovers use `rounded-menu` (12px). Use `rounded-inset` (6px) for options, `rounded-toolbar` (14px) for floating toolbars and `rounded-dialog` (16px) for dialogs. Buttons and tab groups use 9px corners. The selection inside a tab group has a 3px inset and 6px corners. Filter chips and switches use pills. Preserve circles for avatars, state dots and round icon controls.
- **Composer**: one raised card, the text on top and, inside it below, attach · the message's controls (model, access,
  context) · Stop · the round Send.
- **Decision (2026-12-05): hexagon identity.** Replaces the Visor robot face, the old mark and the card+face scenes below (those bullets are history).
  - **Avatar** (`AgentFace`, `packages/ui/src/components/agent-face.tsx`, drawing in `packages/contracts/src/agent-rings.ts`, shared with the mobile app): three concentric pointy-top hexagon rings with round caps, some edges open, inside a flush hexagon of the agent's hue (20% tint over the canvas). The agent's NAME decides the openings and the ring tones (a=1…z=26, first word → open edges, other words → ring tones, all tints and shades of the agent's hue and never white, digits shift them; not mirrored: mirroring made Zorel's own avatar read as a smiley), so every call site passes `name`. Below 28px two thicker rings. Two states only: idle (still) and `working` (the lines retract and draw again, outer ring first; still under reduced motion).
  - **Logo**: a Z of seven pointy-top honeycomb cells (top row light blue, bottom row brand blue, the middle cell white) on a dark rounded tile; app icons in `apps/desktop/src-tauri/icons`, `apps/mobile/assets`, `apps/web/public/brand/favicon.svg`.
  - **Scenes since 2026-12-24** (replaces the next entry): thirteen objects with layered dark surfaces, a light edge and blue and violet details; the brand's hexagon only where it means something. Tokens only, no ids, no motion. The pages a sign-in returns to (`apps/server/src/http/routes.ts`) use the same language: Zorel and the service joined by the wave, open while it waits, broken when it failed.
  - **Scenes** (`EmptyState scene=…`, `packages/ui/src/components/empty-scenes.tsx`): twelve drawn objects, no faces and no drawn text: chat, agents, memory, agenda, tasks, inbox, projects, usage, offline, browser, terminal, settings. The app's own flat neutrals (the `--color-illus-*` scale in tokens.css plus its other tokens; no colour literal in the scene code) with the accent for the one live detail, a flat offset shadow and hairline borders on cards, no gradients, on a glow of white hexagon cells (1.8–5.8% opacity, dense behind the art, scattered outwards, 12% twinkle). The markup has no ids or filters and is built once per scene. Motion is opacity only. The old kinds below (allClear, resting, …) are gone.
- **Illustrations** (`Scene` in ui/face.tsx): restrained, never cartoonish. A raised card holding the moment's
  icon (neutral, stroke 1.6), a second card peeking behind, and one agent face in the action blue docked on the
  corner whose eyes tell the mood (open, happy, asleep, aside, up); a 3px float, still under reduced motion. Only
  neutrals + the accent: no agent hues, no pastel fills, no extra characters or props. Kinds: allClear, resting,
  calmDay, clock, team, notebook, pages, connect, search, offline, lost, meter, chat (a lookup table of icon + eyes).
  `EmptyState scene=…` (large on a whole screen, small in an inset card) and `QuietCard`; a parent on a non-canvas
  background sets `--z-scene-cut` so the face's cut-out matches. The orbit (`EmptyOrbit`) stays for brand moments.
- **Personal accent**: Settings › Appearance › Action colour (per browser, `zorel.accent`), refused with the reason when
  white can't be read on it (`theme.ts`). Blue stays the default and the only action colour.
- **Links** are the text tone (secondary, brighter on hover), never blue; check:ui rule `blue-link`.
- **Type**: Inter with optical sizing; label 11.5 · small 12.5 · body 14 · lead 15 · title 17 · display 26
  (`--z-text-label/-small/-body/-lead/-title/-display` in styles.css: the web's text-xs…text-display, the native
  client's tokens::TEXT_LABEL…TEXT_DISPLAY; one scale for both, decided 2026-11-14); tabular figures only on numbers
  that line up (`num`).
- **Agents are faces** (`ui/face.tsx`, behind `AgentAvatar`): a circle in the hue with two white pill eyes; working =
  a flat ring with a travelling dot; waiting = a breathing amber dot; done/failed = green/red dot; alive faces glance and
  blink; reduced motion stills it all. People are rounded squares (`PersonAvatar`). Loading uses the same ring
  (`Spinner`). Waiting is amber everywhere (never blue).
- **Screens**: Home first in the sidebar (start · needs you · working now · today, in one column on the composer's width (672px), every edge aligned; a section's side note such as Today's "since …" sits right of its title, never as a second line); search is a field under the head
  (no New chat button: + on Chats/Projects, ⌘N); Builder proposals are cards in its chat (Create / Edit first /
  Discard); Routines' week has no side panel (counts in one line, faces on runs, fill by outcome); the first agent
  made from the first run gets a "ready" step.
- **Phone app** (design reference for its spec): tab bar (Home, Chats, For you with count, Agents, More), 30px large
  titles on top-level screens, pushed screens (chat, Builder) without the tab bar, approvals in a bottom sheet with
  full-width 50px buttons, Routines as an agenda (Today / Tomorrow / When something happens), and sign-in by QR pairing
  exactly as the server does it (Settings › Phones › Pair a phone, 5 minutes; "confirm on the computer" by name; Face ID
  to approve).
- **Decision (2026-11-19):** the Doop prototype (canvas QCZDK_vZug) is the source of truth for the look, overriding "native wins". Tokens changed: frame, canvas, surface, code, control, control-hover, border, text, text-secondary, text-muted, text-dim, signal-blue-text, warning, danger-soft, highlight and `eye` (now dark, `#0b0c10`), with `control-active`, `success-soft`, `provider-anthropic` and `focus` added; the dialog corner is 16px (`RADIUS_DIALOG`), the destructive button is a transparent danger text with a danger-soft wash on hover, and `AgentFace::glow` adds the hue halo.
- **Design system source (2026-11-19, moved 2026-11-30):** `packages/ui/src/tokens.css` (was `apps/desktop/src/theme/tokens.rs`); the Doop guide (canvas QCZDK_vZug) mirrors it. The sync record is `design-sync.json` at the repo root.

## Overview

**Creative North Star: "The Night Workbench"**

Zorel is a workbench for people who spend hours with agents at the end of the day: dark, compact and quiet. The interface disappears behind the work. What speaks is the chat content, the code and the agents' decisions. The chrome is made of near-black grays that separate by tone, not by line, and a single signal blue marks what is actionable or needs attention.

The density is that of a professional tool: controls from 28 to 32px, 13px base text, no decorative space. The dark theme is the default. The light one exists and only swaps the values of the same tokens; no component knows which theme it is in.

Motion is short and physical: a 0.97 squeeze on press, transitions under 300ms, nothing when "reduce motion" is on.

**Key Characteristics:**
- Dark by default, depth through layers of tone.
- A single blue accent, rare and functional.
- Compact control scale: 24 / 28 / 32 / 36px.
- Nearly invisible borders (6% and 11% white).
- Primitives as the only visual API; screens do not style controls.

## Colors

Layered near-black neutral grays, one signal blue and three state colors. All values live in `src/styles.css` (`--z-*`); the light theme redefines the same names in `[data-theme="light"]`.

### Primary
- **Signal Blue** (signal-blue): primary button, selection and links. It is the only brand color. Variants: lighter hover (signal-blue-hover), text readable on a dark background (signal-blue-text) and a translucent background for badges (signal-blue-soft).

### Neutral
- **Frame** (frame): the window background, behind everything. The sidebar sits directly on it.
- **Workbench** (canvas): the single content card (chat, pages), with 16px corners.
- **Sidebar** (sidebar): same tone as the frame; the active item is a piece of the workbench (canvas + subtle border).
  - It behaves like the sidebar of a desktop app: the brand (in the desktop app it sits in the title bar, see below), the top shortcuts and Settings stay fixed; only the trees scroll, with no visible scrollbar, with a subtle hairline on the edge that has hidden content.
  - **Projects are sections (2026-12-29, owner, after agentes.chat; replaces the Projects tree and the count):** no "Projects" heading. Each project is a heading (13px semibold, muted, its chevron after the name; the same hover wash and open mark as every row) with its channels under it, then **Channels** for the ones in no project, its + offering New channel and New project. An open section ends in 14px; folded ones sit together. A channel is one line: `#` (a lock on a private one, only where others are shared) in the icon column, muted; semibold in `fg` when unread or waiting. **Under its name, only while something goes on:** the 16px faces of who works (their lines moving, three then "+N"), of the one that waits for you (still, words in amber), or of the teammates its agent waits for, and the status words in 12px (several at work: how many; their names are in the tooltip). At its end, one thing: amber 1 (waits for you), red dot (the reply failed), pin. How long ago is in the tooltip. Folded, a project shows at its end the amber count of its channels, else the faces at work. No icons or colours per project: they competed with the `#`s.
  - Projects and chats are a React Aria tree (one Tab, arrows, type-ahead search, `aria-level`). Projects reorder by dragging; chats only within their own group, never across projects. **Dragging (2026-12-29):** the row follows the pointer, lifted (`raised`, float shadow); the others slide to make room and an accent outline (`DropSlot`) marks the place it will take; on release it settles there, Escape puts it back. Alt and an arrow move a row with the same slide. No dragging by touch. The ones without a project are in the **Chats** section.
  - **What shows (2026-12-29, owner):** the places kept out (Memory and Artifacts from the start) wait in **More**, a row like the others ("…" in the icon column, a chevron at the end) whose panel opens *beside* the sidebar, so nothing in it moves (`more-places.tsx`); its last line, Customize sidebar, turns the panel into every place with a check. One opened from there stays in sight while it is open. Projects, and the channels of each group, show five; the rest open in place under **Show more N** (same row, muted). Their menus have Pin (first in its group, a small pin at the end) and Hide (behind Show more). The open one, and one that waits for you, always show.
  - **New version (2026-12-29):** a two-line card at the foot (`UpdateCard`: icon, version, one action), the same card while it waits for a call, downloads and installs. The strip over the screen is only for the phone, which has no sidebar.
  - Row actions (new chat, settings) appear on hover or focus in place of the count, never over the name or the arrow, and do not receive clicks while hidden.
- **Surface** (surface) and **Raised** (raised): cards, code blocks and panels on top of the workbench.
- **Control** (control, control-hover, control-active): background of secondary buttons, fields and selected items, in three steps. A translucent layer (white at 7/9/12%; black in the light theme), not a grey of its own, so a control reads on the frame, the canvas and a surface card alike.
- **Subtle border** (border-subtle) and **Strong border** (border-strong): minimal separation; use the strong one for tables and quotes. Fields use border-field-focus on focus.
- **Text** in four steps: text (titles and content), text-secondary, text-muted (labels, inactive items), text-dim (hints, placeholders, sections). All pass 4.5:1 on the workbench; text-dim is the lowest gray that still passes.
- **Code** (code): code blocks, terminal and diff, one step below the workbench.

### States
- **success**, **warning**, **danger** (with danger-soft): only for real state (ok, attention, error or destructive action). Never decoration.
- **On accent** (on-accent): white text on solid blue or red; the same in both themes.
- **Waiting for you:** the request is a neutral card in the reply that asked (`RequestCard` on `RequestFrame`: the agent's face and name, what it wants, the whole of it in the same text column, its buttons on the foot band; no warning icon). A question's options are one bordered list with an answer of one's own as its last line; the foot is a hairline, with no band behind the buttons. Notifications draws the same parts on the names' column. **Answered:** the same frame in the same place, quieter (`look="answered"`: small face, no fill), with the request as it was and the answer in the foot (`DecidedCard`: allowed or denied, by whom, when); those in a row that asked the same thing share one card.
- **A request's card** (`WorkCard`, spec 062): what one message became once it is two parts or more, under the reply that split it. Quiet on purpose: a hairline frame, no fill, no lines between the parts, three columns that never move (18px face, name with who does it in `fg-dim`, state in grey words). Title `text-lead` 600 with the percentage, a 6px bar, one line of words under it. The only colours are the bar's accent and the `warning-soft` button (`AnswerButton`) that takes the place of the state when a part waits for the person; it opens `AnswerDialog`. Never open a question inside the card or under it: it moves the conversation. Ended, it is one row with a check, opened by a press. Out of sight, it is one line of small text over the message box (`WorkLine`), with no frame.
- **A command left running** (`WaitRow`, spec 063): one line of small text under the reply that left it, joined to it by the elbow, no frame: terminal icon, what it is (`fg-secondary`), how it stands in words (`fg-dim`: "running for 6 min", "ended with an error in 12 min", "stopped"). Stop is an `xs` ghost button, only while it runs. A failure has no colour: the agent's reply says what it means. Where it doesn't fit, the time goes under the name. A press opens its output beside the chat (`WaitDrawer`, a `Drawer` in the task's place): whose it is, how it stands and Stop; the command in mono `fg-muted`; the output in mono `fg-secondary`, no colour. It follows the end until the person scrolls up, then "Go to the end" floats at the corner. Opened inside a task's drawer it takes its place, with a back arrow before the title. On a request's card the part's state is "Waits for: test suite, 6 min", at most 3/5 of the line, the name cut before the time. Out of sight, it is the one line over the message box, after any request.
- **A time waited for** (the same `WaitRow`, spec 063 step 3): the command's line with a clock for the terminal icon, the agent's words and "at 14:30" (with the day when it isn't today), and Cancel where Stop is. It has no output, so the words are not a button and have no hover. After: "went on at 14:30", "cancelled". It is never in the line over the message box; a request's card says "Waits until 14:30", with no time counter, and Tasks "waits until 14:30".
- **Diff** (diff-add, diff-del): background of added and removed lines.

### Agent identity
- **Twelve named colours, or one's own** (2026-11-17, owner: "more colour options, for agents too"). The named hues, in order (`zorel_model::hue::KEYS`, tokens `agent_1…12`): lavender #b6a3f0, aqua #47c7c7, rose #ec93a8, lime #9fbe70, orchid #dd96cd, coral #eb9a75 (the original six, unchanged), then sky #60bdeb, iris #8fb0f8, gold #c4b25b, sage #99bb9f, sand #c6ac8f, slate #a7b2c1. All at OKLCH lightness 0.76; the first eight at chroma 0.11, sage, sand and slate muted (0.05, 0.05, 0.025), because the hues between them belong to success green, the waiting amber, danger red and the action blue. A person may choose an agent's colour (agent page › Profile › Colour, saved as `Agent.color`: a key or `#rrggbb`) and a workspace's; an agent nobody coloured keeps the hue of its place among the agents, cycling over the first six (as before). A colour of one's own is fitted (`hue::fit`): its hue kept, lightness clamped to 0.66–0.80, chroma capped at 0.16 and lowered into sRGB, then darkened until white eyes read at 2.0:1; the popover shows the fitted code. Every colour choice is the one picker, `ColorPick` in `@zorel/ui` (was `ui/color_pick.rs`).
- **Before 2026-11-17: six colors** (agent-violet, agent-teal, agent-rose, agent-ochre, agent-orchid, agent-clay): each agent gets one, in the order it joins the project. They appear in the avatar and, since 2026-11-10, as the **identity tint** (below); never on a plain button, a link or a state. The avatar is a little object with eyes (Open Bot Avatar, MIT) inside a solid **round** tile of the agent's color (a circle, like the mark's dots and the orbits: what is alive is round; people keep rounded corners; the object fills 72% so it stays inside the circle) (22% of it mixed into the raised tone, so overlapping faces don't show through): the shape comes from the agent's id, so teammates differ by shape as well as color. Lists and the chat use still SVGs; the Builder's review shows them live (breathing, blinking), still under reduced motion. All six share one lightness and chroma (OKLCH 68% 0.12) and keep their hues clear of danger, warning, success and the blue, so an avatar never reads as a state or an action.

### Named Rules
**The One Voice Rule.** Signal blue is the only accent. If it appears on something that is not an action, selection or link, it is wrong.

**The Token Rule.** No literal color outside `styles.css`. A literal color breaks the light theme.

**The Avatar Rule.** Agent color lives only in the avatar. If it paints a button, a link or a state, it is wrong: that is the job of the blue and the state colors.

**The Prototype's Four Color Rules (2026-11-14, design spec phases 1–2).** The base is near-neutral with only a breath of cool; color is a signal, never decoration:
1. **Blue is rare:** the main action and the current selection, one blue per area. On Home that is the selected place in the sidebar, the send button once there is text, and the working badge's dot.
2. **Amber only for Pendências:** what waits on the person (its badge dot, the sidebar count, a waiting face). Not for other warnings or emphasis.
3. **An agent's color only on its face.** The identity tint above (mention chips, the week's block edges, chosen rows) is under review screen by screen against this rule; new screens don't add tints.
4. **Depth from tone, not borders:** frame → canvas → surface → raised → float (Elevation & Depth); a border only confirms a step.

## Typography

**Body Font:** Inter Variable (with -apple-system, BlinkMacSystemFont, Segoe UI)
**Mono Font:** ui-monospace (SFMono-Regular, Menlo)

**Character:** a single neutral family, readable at small sizes, with hierarchy through weight and tone, not size.

### Hierarchy
Use the named steps from `packages/ui/src/tokens.css`. Use regular weight for reading, medium for labels and actions, and semibold for headings. Use tabular figures for changing numbers.

| Role | Size / line height | Examples |
|---|---|---|
| Display | 36 / 40 | Large introductory headings |
| Headline | 30 / 35 | Screen introductions |
| Title | 17 / 24 | Prominent titles |
| Lead | 15 / 23 | Dialog headings |
| Body | 14 / 21 | Top bar and group headings, field values, list rows |
| Small | 13 / 18 | Field labels, hints, menu options |
| Label | 12 / 16 | Badges, shortcuts and counts |

## Layout

The whole window in three layers: the frame; **one sidebar** (268px, folded to 56px) directly on it; and a single content card (workbench) that takes the full height and reaches the right edge of the window, with 16px corners and a subtle border only on the left side (facing the sidebar). The card always has the same header: 15px semibold title, a description in text-muted beside it and the actions on the right, with a subtle border below.

- **One sidebar (2026-11-05, after Zeron's; replaces the icon rail + 248px list):** on top the logo, "Zorel" and the fold (⌘B / Ctrl+B; remembered on this computer; below 900px it starts folded). Then the app's places as 36px `NavItem` rows, 2px apart, fixed (they never scroll): **New chat**, **Search** (opens the ⌘K palette, the shortcut in `dim`) and **Needs you** (the accent count: approvals and proposed memories, the one count; Skills has none of its own), then, 16px lower and `muted`, **Agents, Routines, Memory, Skills** (Pages is a view of Memory, 2026-11-06); the current one has the open chat's `control-hover` wash, no border (one active look in the whole sidebar). **One grid (2026-11-05):** every row runs x 8–258, its glyph centred at x 29 (places' icons, projects' tiles, the loose chats' chat glyph, the tree's trunk) and its words from x 49; section titles start at x 18; what sits on the right (⌘K, counts, times, the sections' +, the fold, the foot's last icon) shares one column; rows are 2px apart and groups 16px apart. Under them the Chats and Projects sections scroll (details in Navigation). At the foot, in a row: the usage ring, pause all agents (⏸; when paused, ▷ in warning and a strip at the top of the content "All agents are paused…" with Resume) and the Settings gear, 32px icons with tooltips above. **Folded** it narrows to a 56px column of the same places as 40px icons (name in a tooltip on the right, the current one on `accent-faint` sliding between them, the Needs you count on the corner), a short hairline between the two groups, and the foot stacked under them; the chats wait for it to open. In the desktop app it starts below the title bar. **Update (desktop):** a card above the foot, border only: download icon and "Zorel {version}"; while downloading, the progress bar (`Meter` with `role="progressbar"`) and "Downloading… N%"; when ready, "Ready to install" and **Restart** in blue. Folded, the foot holds the download icon (dim while downloading; blue with a dot when ready).
- **Chat (2026-11-04):** the timeline and the message field share a centered **reading column** (`max-w-chat`, 46rem, ~75 characters per line), with 32px of breathing room outside it, and align on the same edge. Message text uses `text-chat` (14/22: Body's size with a roomier line for long reading). The bubbles of your messages sit on the right with their own width. In a chat with only one agent (or none) the reply has no avatar or name (the header already says who it is); with several, the author appears once per sequence (same agent within 5 min). The side panel (Changes, Git, Files, Browser, Terminal) opens on the right and the chat gives up the space.
- **Chat components:** `ChatMarkdown` (features/chat-markdown.tsx) renders the text: code in `CodeBlock` (header with the language and Copy, scrolls sideways) and tables in `TableFrame` (`rounded-card` frame, header in `surface`, hairlines between rows), both in `@/ui`. While the agent works, the reply is laid out the same way as it happens (text, a group, text…), each group open (unless turned off in Settings) with a `muted` spinner in its head while one of its steps runs, its steps arriving one by one; at the end a status line with what it does now and Stop (the running one's glyph a `muted` spinner, one waiting for you the `accent-text` clock and "waiting for you"); its head is the label of the current step, passing with a shimmer (`ShimmerText`, token `--animate-shimmer`, still with reduced motion); before anything comes back, it says "Waiting for <provider>" without shimmer; the time only appears after 5 s. A teammate named with `@handle` (in a reply or in your own message) is a **mention chip**: a pill in the control tone with the agent's 16px avatar and name, in `secondary` 500; it is a link to that agent's page (hover `control-hover`), for exactly what the server routes on (`MENTION_RE` in contracts: an `@` not glued to a letter, digit, `_`, `.` or `-`, so "(@tester)" calls and an e-mail does not, then a teammate's handle; outside code), so a chip always means someone was called. The queue's items carry "Send now" (ghost, with a tooltip that says the effect: joins the reply in progress, or stops it). A decision already taken stays in the reply as a **receipt**: a 28px ghost row (icon, "Allowed"/"Denied"/"Expired", what it was in one truncated line, chevron) that opens a `code` panel with the whole command in mono, its folder, every argument and Copy. **Steps (2026-11-05, after Zeron's; replaces the pill and its bordered list):** a turn's work is a tree (`StepHead`, `StepList`, `StepRow`, `StepNote` in `ui/step-tree.tsx`). **The reply reads as it happened (2026-11-06):** its words are cut where steps began (`Step.at`), and each run of steps with no words between them is its own group, in order: "Let me look." · [Searched the code and read 1 file] · "The reset drops every table…" · [Ran 2 commands · 7s] · "Done." (`interleave` in `features/steps.ts`). A long thought sits at the top of the first group; with one group its line says how long the whole turn took, with several each says how long its steps took. Replies saved before steps knew where they began keep one group above the words. Finished, it is one quiet line, folded: a chevron and what it did as a sentence ("Searched the code, read 2 files, edited 2 files, and ran 2 commands"; `features/steps.ts`: each kind in work order, an edited file counted once), then only the failures that still stand in `danger` (a command that failed and later passed isn't news) and refusals in `warning`, then how long. Open, the trunk (1px `strong`, x 8) hangs from the chevron and an 8px elbow reaches each step's 14px glyph (what kind: search, file, pencil, terminal, wrench, people) in `dim` (`danger` when it failed, `warning` refused); the title is the step's own plain words (Claude's description of a command: "Run the memory tests"), `secondary` 13px; after it, quiet, "failed" or how long; the command, path or URL in 12px mono only on hover or focus. The trunk ends at the last step; a long thought is a note in the tree ("Thought for 4s"); Replied isn't shown (it's the reply). A step with something to show opens under its row: the whole command in a `code` block and its output line by line in mono, three lines until "Show all". Only when the turn did work: a plain answer has no tree and its time sits in the message details with the model, tokens and cost. An agent waiting on teammates (an `@mention` hand-off still collecting answers, or a task it gave) shows above the message box as a status row in the same frame as "continues by itself at…": a `Clock`, "Leo waits for Iris" (names joined as a list) and, for a task, "Open the task" (ghost) to its chat; an idle chat shows the same words in the sidebar (2026-11-05). Nothing that waits for the person is fixed above the message field: approvals and questions sit where they were asked (a task's, under the row that handed it), the answer takes their place, and while a card is out of sight a button at the bottom of the conversation says who asks and goes to it.
- **One page rhythm (polish 2026-11-06; replaces the per-screen columns):** every header is `HEADER` (`ui/layout.tsx`: 56px, the title 28px from the card's edge, the actions 16px from the window's; the chat's and the Builder's too). A page's body is a `Column`: centered, 28px around it, **reading** width (`max-w-3xl`: Agents, Routines, Needs you, Memory's facts, a project, an agent) or **wide** (`max-w-5xl`: Settings, Usage, Skills › On this computer); screens never write their own `mx-auto max-w-* px-* py-*`: an element that must be a form, an article or a Tabs takes the same box from `column()` (the agent's profile, a project's tabs, the page and skill readers and editors, the Builder's steps and review). The home screen is the one exception: its message box sits centered in the window, as in a chat. Sections sit **40px** apart, a page's tabs **32px** above what they show, a section's title **12px** above its card; a section's action centers on its title and adds no height. A scrolling body keeps its scrollbar's room (`.gutter-stable`), so the column never shifts between a short page and a long one. Split views (Pages, Zorel's skills) keep their list pane on the card's edge, its titles at x 28 like the header's.
- **Screen backgrounds** use fixed 22px dot spacing at 6% white on the shared workspace canvas. Keep message bubbles, the composer and side panels solid. Hide the dots in high contrast modes. Toolbar pickers use a transparent resting state and neutral hover and keyboard focus.
- **Settings › Integration (2026-12-29, spec 064):** for any AI, never named after one. A row per token: its name, then one muted line (what it may do · when it was used · until when). A new token ends on a small dialog with one thing at a time: a `Segmented` ("Address and token"; "Claude Code": its command) over lines to copy, all the same shape (label above, one truncated mono line, Copy at its end).
- **Settings standard** applies to every web settings page. Use the active navigation label on lists and the item name on detail screens as the single page heading (`text-metric`, semibold). Keep navigation icons in the sidebar. Group preferences by task and distinguish device, account and server scope whenever the saved value depends on it.
  - Use `SetStack` with 28px between groups. Use `SettingsGroup` with a 15px semibold heading, one surface and hairline dividers. Use `SettingRow` with a 14px regular name, an optional 13px muted hint and 12px vertical padding. Center controls vertically on the right and let them wrap below the text at narrow widths.
  - Use a switch for a boolean, a compact select for alternatives, a labeled field for input and a button for an action. Keep the full selected value readable. Give switches an accessible name matching the row and show that label once.
  - Group headers contain the title and optional actions only. Put essential context beside the relevant control or in its dialog. Explain only consequences, scope or the next step. Reveal advanced fields after selection. Identify the active value while a change awaits confirmation. Preserve warnings and recovery instructions. Omit empty optional actions, such as cleanup when no space can be freed.
- **Pages** (settings, knowledge, accounts) sit in that column, with each section a **group** (2026-11-05, replaces "rows on the canvas, never in cards"): its heading above one `SettingsGroup` surface (subtle border, `rounded-block`, 16px horizontal padding) with hairlines between its rows. A setting is a `SettingRow`: title, a line of explanation, the control on the right (it wraps under the text on a narrow column). Groups are never nested and carry no shadow: the tone step is the depth. A page is still a list of settings, not a dashboard: no hero cards, no icon-plus-heading tiles. Each area has at most one blue primary action ("Add key" with no key, "Sign in" when disconnected). A detail page opens with a small back link ("‹ Providers") above the icon and title (h1) header; it does not repeat the title in a breadcrumb. While the first read is loading, nothing says "not connected": the summary shows "Checking…"; a failure becomes an error line with try again. Actions that delete something (key, account) ask for confirmation. The Settings tabs, in this order: General (preferences for this computer; Appearance with the theme in a segmented control, Notifications, Agents — "Agents working at once", a select from No limit to 12, default 4 —, Startup, About), Providers, Connectors, Skills, Storage, Audit log; the sidebar gear opens General. Long lists (Audit log) filter on the server (type, words, day range in a `DateRangeField`: React Aria's DateRangePicker in the shadcn aria style, two typeable fields and a range calendar in the popover; never the browser's native calendar) and paginate 50 at a time with "1–50 of N" and Newer/Older; entries grouped by day (Today, Yesterday, date).

The internal rhythm uses the 4px scale, almost always 4, 8, 12 and 16px; between messages, 24px.

Control height follows the fixed scale: 24px (icons and inline actions), 28px (list items, small buttons, single-line tooltip, segmented, tabs), 32px (default for buttons and fields) and 36px (prominent primary action). One exception, asked for by the user: the sidebar's rows are 36px (places, projects) and its chats 40px a line (58px with a second line), so a long list breathes. Text lines have whole-number heights (11.5 → 16, 12.5 → 18, 14 → 21, 15 → 23, 17 → 24, 26 → 32; tokens `--z-leading-*`, the Designer's decision of 2026-11-15), so that no control or block lands on a half pixel.

**The Scale Rule.** No control height outside 24 / 28 / 32 / 36px.

### Charts

- Categorical series in a fixed order (`--z-series-1..7`, one per harness: Codex, Claude Code, Anthropic, OpenAI, OpenRouter, Ollama, LM Studio). The color follows the entity, never the position; validated for color blindness and contrast in both themes (in the light one, three fall below 3:1, which is why every chart has a legend with values and a table view).
- 2px lines, area at 14% opacity, 1px grid in the border color, axis with round values (1, 2 or 5 × 10ⁿ). Text never uses the series color; identity comes from the dot or stroke beside it.
- Hover and keyboard: a vertical line follows the nearest day and a single box lists all series; the chart is a slider (arrows change the day).
- Main number (hero) ≥48px, same font, proportional figures; `tabular-nums` only in columns.

## Elevation & Depth

No shadows. Depth comes from layers of tone: frame (and sidebar) → workbench → surface → raised → float, each step a little lighter in the dark theme (raised `#212228` for the composer and what sits on a card, float `#28292f` for menus and popovers; 2026-11-14, they used to share the surface tone). The composer's top edge takes a 1px `--z-highlight` (white at 5%), the prototype's light on a raised piece. 6% borders separate when tone alone is not enough; popovers and dialogs use the strong border.

**The Dialog Rule.** Creating something with more than one field (a project, a custom MCP server) happens in a centred dialog, never in a popover hanging from its button or a form pushed into the page.

**The Flat Rule.** Surfaces are flat. If something needs to stand out, it goes up one step in tone; it does not get a shadow. One exception: floating layers (menus, popovers, selects, the composer's / @ $ # list, the command palette), which are `float`: the raised tone at 86% with blur and `shadow-float`, so they hover over the chat instead of covering it. Dialogs and tooltips stay solid; a dialog also takes `shadow-float` (2026-11-10), since it now sits on the canvas tone and needs to lift off the page.

**The Graphite Rule.** Neutrals are not dead grey: each carries a trace of the brand blue (OKLCH hue 260, chroma 0.005): rail/frame 15.5%, sidebar 17.5%, canvas 21%, surface 23.5%, raised 25% lightness, the graphite the landing shows. Selection speaks blue: the focused item in a menu or list gets `accent-soft` with its icon in `accent-text`, and the current place in the rail its icon in `accent-text` on `accent-faint`.

## Shapes

Use the shared corner scale at the top of this guide. Borders use the border tokens.

## Components

### Buttons
Compact and direct, with a physical squeeze on press.
- **Shape:** 10px corners and heights of 26 / 30 / 36 / 44px (xs / sm / md / lg).
- **Default:** signal blue with white text. One primary action per area.
- **Secondary (default):** control background, with steps on hover and on press.
- **Ghost:** muted text only; gets a control background and full text on hover. Only for an action on its own (a list row, a toolbar): buttons side by side all have a fill, so Cancel beside Save is secondary, and it comes first.
- **Destructive:** translucent red background with red text; turns solid red on hover.
- **States:** no focus ring (see Focus rings); disabled at 50% opacity and not clickable; `scale(0.97)` on press over 120ms; hover only with a pointer (React Aria does not fire hover on touch).

### Chips / Badges
- **Style:** 22px status pill, 12px label at weight 500.
- **Tones:** neutral (control + muted), accent (translucent blue), success (translucent green, only for state: "Connected"), warning (control + orange), danger (translucent red).

### Cards / Containers
- **The bar for refinement (owner decision, 2026-12-24): the agent proposal card** (`chat/rows/proposal-row.tsx`). A card is two tied blocks, with nothing alone in empty space. The body has one text column: name, role and words share a left edge beside the face, tight within a group and looser between groups. The footer sits on `field` under a hairline: what it is made with at the left, as one `muted` line joined by "·" with a single mark, and the actions at the right. No title that says what is already plain. Before a card, dialog or list ships, count its left edges and compare it with this one.
- **Corner Style:** 16px for every box on a page (cards, groups, tiles).
- **Background:** surface.
- **Shadow Strategy:** none (see Elevation & Depth).
- **Border:** 1px subtle.
- **Internal Padding:** 16px.

### Inputs / Fields
- Use `Field`, `SearchField` and `Select` with 9px corners. Use the same translucent field fill and field border on pages and inside dialogs. Change the border on hover and focus. Keep the 36px default in forms and the 30px compact size in toolbars. Multiline inputs start at 96px.
- Keep labels visible above fields. Group related settings with `SettingsGroup` and `SettingRow`. Rows start at 60px and grow when hints or actions wrap.
- A settings row that opens something is a `SettingLink`: the whole row is the button, its hover wash reaches the card's edges and rounded corners, and the chevron stays quiet until then. Never put a hover on an inset row inside the card.
- **Headings have two levels, never uppercase (2026-12-24):** a section of a page is 15px semibold in the primary text (`Section`, `SettingsGroup`); a group inside a list (by state, date or owner) is 13px semibold in the secondary text, with its count beside it. Never repeat the page's title as its only section.
- **A list grouped by state says the state once**, as a dot in the group's heading. Rows keep only their actions; the state stays in the row for screen readers.
- **A question from an agent** is as wide as the list or the chat it sits in, names the agent and the chat when it is outside that chat, and has one choice per 36px row in one frame.
- **One blue button per view:** row actions are neutral. The step without which nothing works (connect an AI) is the blue one while it is missing.
- **IconTile:** the square that holds an icon beside a row or a heading (connectors, git, inbox, processes, empty states): sm 28px, md 32px, lg 40px, on the translucent control tone.
- **Notice:** an alert card on a page (a usage limit reached, failover terms): the icon in the state color, the text in the page's own, an optional action under it. The app-wide offline strip is its own thing.
- **Builder (Build with AI):** a screen of its own, not a chat. The conversation sits on the right (416px); the middle first explains the flow in four steps, then, once a proposal arrives, holds the review (the team's faces, "Review the team", "N agents · scope · nothing is created until you approve", a card per agent with role, description, primary model, access, reach and instructions on demand, the decision in a bar that stays in view). The Describe → Powers stepper shows only for a single agent; Powers is the same editor as the agent's Tools and access tab. What was created there is a group of rows that open each agent. It starts on Claude Code's Sonnet when available, else the first available subscription model, else any; when none is available or the start fails, an empty state says so with "Open Providers" and "Try again". Each visit starts fresh; "Build it myself" opens the empty form.
- **Agents screen:** a reading column of groups (Global, then each project with agents), each titled with its count ("Global · 12"); every agent is a row (`AgentItem`, a `ListRow`): 28px face, name with "● working" in accent while a chat of theirs runs, title (or description) below, the model as the quiet text on the right, ⋯ (open, export, delete), the whole row opens the agent. Past 8 agents a search sits in the header (name, title, description). The project's Agents tab uses the same rows.
- **Needs you:** every open approval and proposed memory in one group of rows (reading column): face, who, "in <chat>" where the chat's name opens it, the age; the request; its decisions (Allow / Allow always / Deny, or Keep / Edit / Discard). The filter tabs in the header show a count only when it is above zero.
- **Agents screen › an agent's row:** pressing it opens the agent's Work tab; a gear (Settings) beside ⋯ opens its Profile. While it works, a Watch button (secondary, before the gear) opens the chat it's running in, and its line under the name says what it's doing (the chat status label) with "working" (accent) or "Waits for you" (warning).
- **Agent page › Work (first tab):** Now (chats where it is running or waiting, live, with a dot, the status line and the project; "Chat with <name>" beside it opens its direct chat or starts one), then Sessions: every run, newest first, as `project › chat` (Task tag for a delegated one) with its reply's first words (or Failed/Stopped) and, on the right, when · how long · steps · errors · tokens. Pressing a run opens that chat (the agent's session) on the run's reply (`#/chat/:id/:messageId`): the reply scrolls to the top and is marked with the accent's faint tone for a moment; its steps are under its pill there.
- **Message box layout:** the box holds + attach, the text, Stop and Send. Under it, outside the box: the controls (model, chat access; the context ring at the far right), so the text and its placeholder keep the full width.
- **Chat access (message box, beside the model):** a quiet chip with a shield and the level ("Agents' own access" when unset). It opens choice cards: Agents' own, Ask first, Workspace, Full access. Full access turns the chip warning-toned (ShieldAlert) and, the first time on this computer, asks in a dialog what it means before applying.
- **Run (chat header, chats with a project folder):** a pill with a menu: the folder's package.json scripts (name and command), then "Other command…" (a dialog; `{port}` in it). While it starts the pill reads "Starting…"; once the server listens, its page opens in the Browser panel (the output is in the Terminal panel). If it doesn't come up, a dialog shows why (the server's last output).
- **Routine triggers (new routine dialog):** When offers schedules, Only on demand, "When something new arrives" and Custom. The last-but-one shows Connector and Tool to check (only its read-only tools; the first of each preselected) and optional Arguments (JSON, checked as typed). The row reads "Watches <connector> › <tool>".
- **Archived agents:** an agent's ⋯ has Archive (Restore when archived). Archived agents leave the groups and every picker; at the end of the Agents screen an "Archived · N" section, folded (Show / Hide), lists them with their ⋯. Their page opens with a Notice ("This agent is archived", Restore).
- **Token limits (agent page › Model):** "Monthly token limit" and "Per-reply token limit", each a `SettingRow` with a select (No limit, then steps in tokens), applied at once (not part of the profile's Save).
- **A reply that ended early (chat):** on the last reply only, beside its ending: Continue after its reply limit, Try again after a failure or a stop, Raise the limit (opens the agent) when it was over its month's tokens.
- **Tag:** a quiet chip for a fact (an agent's model, access, reach); its `hint` explains it on hover. Facts are labelled ("Runs on …", "Access: …", "Reaches: …"), never bare values. In a list of agents a tag only marks what differs from the default (fallbacks, an access other than Workspace): the same tag on every row is noise.
- **Select with faces and search:** an option can carry an icon (an agent's 16px face), shown in the list and on the trigger. Past 8 options a search field (28px, magnifier inside) tops the list, the popover widens to 256px and an empty search says so.
- **Who answers on the home screen (2026-11-05):** no agent select. "#" in the message box calls an agent (the same list as in a chat: faces, filtered as you type, 8 at most, so it scales to hundreds) and leaves its blue chip in the text; when the message is sent, everyone it names joins the new chat (the first one named leads if no one was chosen); once someone answers (by "#" or the project's default) a chip beside the project shows their face and "<name> answers", with × back to a plain chat. The placeholder names only what the box does there ("Message · # call an agent").
- **Project overview:** the work first — Team (the faces who answer here as pills, the one who answers first leading with "answers first", Manage → Agents tab), then Chats, then "About this project" (name, folder, brief). A project page is not a settings form.
- **Narrow window:** under 900px the sidebar folds away on its own; opening it there is for the moment and never overwrites the choice made on a wide window.
- **Phone, tablet, touch (2026-12-29):** three conditions, each with its Tailwind variant or query (`packages/ui/src/components.css`), and the desktop look is the base.
  - **Phone (`phone:`, up to 760px):** it behaves as the phone app. There is no sidebar: a place carries the Zorel mark at its top right (with the count of what waits), which opens the menu, a whole page from the right (`shell/phone-menu.tsx`): the latest chats, the places, Settings. A page inside a place has Back instead of the mark. The top bar has two lines: a large title with the icon buttons, the one solid action as a round button and the mark; under it, the tabs (pills, no tray) and the filters. More than two tools go under one "…" (Artifacts). A new screen slides in from the right and Back slides it away. Menus, selects and popovers are bottom sheets (`Sheet` in `@zorel/ui`): 48px rows, a handle, a drag down closes. A chat has Back, its title with who is in it, and one "…" (people, search, panels, processes); the message box is a round +, the field and a round Send, and the model and the context are rows of the + menu; a tap on a message shows its actions. Lists are flat, one line of facts under the name, no cards or columns. Text is a step larger (16/14/13). What a computer keeps under the right button needs a button in sight: iOS has no such press. The screen runs edge to edge. A breadcrumb becomes one chevron, the nearest step back. Side panels (`SidePanel`) cover the screen, and each has its own Close. A list beside a detail shows one at a time with Back (Settings, Memory › Pages). A row whose buttons would crush its title puts them on a second line.
  - **Phone, type and rows:** text sizes hang on `--type`: 16px, or the size the person set on the phone (iOS `-apple-system-body`, Android's root size), up to 22px; spacing stays in px. A name is said once: the bar shows it and the page's own heading is `phone:sr-only`. A list row is a face, the name (two lines at most) and one line of facts; its other actions are in its "…" or behind a tap on it. A short control stays beside its setting's text. Icons in the bar are 20px, the back chevron 22px. Tabs that don't fit fade at the right edge. Routines opens on the list, Agenda on the day.
  - **Back** finds a screen at the scroll position it was left at, and a new screen opens at its top (`shell/screen-scroll.ts`, all widths).
  - **Tablet (761–900px):** the folded sidebar rail; the rest as on a small desktop window.
  - **Touch (`touch:`, a coarse pointer, any width):** controls are 32/40/44/48px, menu rows 44px, and fields use 16px text, off the type ramp on purpose: under it iOS zooms the page when a field is tapped. The message box's mirror (the visible letters) takes the same 16px, or the caret leaves them. There Enter breaks the line and only Send sends, without closing the keyboard. The page itself never scrolls, bounces or zooms on a double tap.
- **On the home screen (2026-12-27):** the web app installs from the browser (`public/manifest.webmanifest`, icons in `public/brand`), in its own window with an opaque status bar. There is no browser Back there, so every page and panel carries its own way out. What fills the window keeps clear of the notch and the home indicator with `pad-safe` (`--safe-t/r/b/l`), a dialog is at most `--dialog-room` tall, and `--app-h` is the height the keyboard leaves. Its worker (`public/sw.js`) shows the server's notices and a page of ours when the server can't be reached; it keeps no copy of the app, so nothing works offline. Home offers the install on a phone or tablet, then, open from the icon, the notices (`screens/home/web-app-invite.tsx`).
- **OptionList / OptionRow:** options whose keyboard lives in a text field beside them (the composer's / @ $ # list, the folder browser): the field keeps the focus, a press selects a row without taking it, a double click opens a row that has something to open; selected = accent-soft with the icon in accent-text. A choice without a text field is a `Select` or a `Menu`.

### Select
- **Filter** (`variant="filter"`, 2026-12-24, owner decision): a select that narrows a page and sits beside tabs or segments wears their tray (`hover` fill, `border` hairline, 36px) and fits its text. The field border stays for forms and for rows of fields (search, dates).
- **Trigger:** same body as the field (32px, or 28px at size sm) with a muted chevron. `ghost` variant (28px, no border, muted text, optional icon on the left, 14px chevron) for choices next to a message box, the same as the model picker trigger — it is the one on the home screen (project and agent above the box).
- **List:** the same list surface as the Menu: `float` (with blur and `shadow-float`) and a strong border, 12px corners, 4px padding; 28px items with 6px corners (concentric: 12 − 4 − 1 ≈ 6), focus with accent-soft (icon in accent-text), selected with a blue check.
- **A dialog's foot** (2026-12-24): `DialogActions` is always its last part, a `bg-field` band under a hairline, edge to edge, with the buttons at the right. A list to tick (`CheckList`) has no box of its own: face, name with the role under it, tick at the right, on the title's left edge. The blue tick alone says what is chosen: never a blue wash behind a chosen row on a grey surface (owner decision). A primary button that can't be pressed yet stays blue, faded.
- **Closing a dialog** (2026-12-24, owner decision): one with nothing to decide (it shows something, waits, or saves as you go) closes with the X at the top right (`closeLabel` of `Dialog`), never with a Close button at the bottom. One that decides ends in Cancel and its action, with no X.
- **Dialogs** keep the underlying page recognizable through a 12% black overlay. Use an opaque floating surface, 16px corners, bright field labels and muted help text. Use 16px between fields and align actions at the end, with the primary action last.
- **Dropdowns and submenus** use the same compact floating surface. Keep text choices aligned on the left without an empty icon column. Put one check at the far right of the selected item. Reserve leading icons for actions and identity marks. Use the 6% white fill for hover and focus. The check alone marks selection. Use neutral gray focus borders on inputs and selects. Let long labels wrap inside the viewport.
- **Open trigger:** while its menu, list or popover is open, the trigger stays lit (`popup-open` variant: a menu or select trigger by `aria-haspopup` + `aria-expanded`; a Popover's trigger, which React Aria does not mark as a popup, by the `[data-popup-open]` wrapper Popover puts around it; disclosure toggles never light): ghost → control-hover with full text, secondary → control-active, a field select → strong border; the select chevron turns 180°.
- **Popover body shrinks:** the Popover is a flex column that fits the room the window leaves; scroll areas inside take `min-h-0` and footers `shrink-0`, so a tall picker (models, team) scrolls instead of being cut.
- **Long lists search:** past 8 options a list gets a `SearchInput` (Select, the chat's team picker), and an empty search says "No agent matches".
- **Floating surfaces:** Select, Menu, Popover and Tooltip open 6px from the trigger (the context menu, at the pointer, 2px); Select, Menu and Popover enter with a fade + 0.98 zoom, the Tooltip with a fade only.
- **StepSlider:** a few named levels on one track (the model picker's reasoning): a 28px pill on the control tone, a dot per stop, a 20×36px thumb in the text color with 4px around it on every side (concentric with the pill), that follows the pointer freely while dragged (the level under it picked live), settles into the nearest stop on release and glides 200ms between stops on a press or a key (one level per key), squeezing to 0.95 while held; nothing moves under reduced motion; the level's name shown beside its label and announced by screen readers; arrows, Home/End, dragging and a press on the track move it. In the model picker it is the footer ("Reasoning · High"), only for engines with a level; the footer no longer carries tabs or the "switching keeps the context" line, and Settings › Providers is the gear at the foot of the account rail. The picker's body has one height (400px, shrinking to the window) for every provider, so the rail always fits and the popover never jumps in size; the model list takes the room left. A provider that is not set up (signed out, no key, server off) shows only "Not signed in" / "Not set up" and a Sign in / Set up button that opens its page in Settings: no setup instructions, no model list, no custom-id field until it works.
- **Cursor (2026-12-17):** a desktop app: options, rows and buttons keep the arrow (`cursor-default`), never the hand (`cursor-pointer`); only dragging uses `cursor-grab`. Applied to the whole app, Settings included; links are `a` elements with the hand by default, so `styles.css` sets `a { cursor: default }` and only `a[target=_blank]` keeps the hand.
- **Segmented and tabs:** the segmented control is 28px in total (1px border, 2px inset, 22px pills with 6px corners inside the rail's 8px); tabs are 28px on a single line and scroll sideways when they do not fit, never wrap.
- **Header actions:** every button and field in a screen header is 28px (`size="sm"`); on desktop the header sits 16px from the right edge of the window.
- **IconButton:** same scale as Button — xs 24 (inline, sidebar rows), sm 28 (default: toolbars, headers), md 32 (next to a field, the composer's send/stop).
- **Pill shape:** `shape="pill"` on Button/IconButton for chips and round actions (pinned shortcuts, connector presets, send, usage rings, chat members); screens do not pass `rounded-full` through className.
- **Focus rings: none, on purpose (owner decision, 2026-12-06).** The app draws no focus ring anywhere: one global `:focus-visible { outline: none; }` in `apps/web/src/styles.css` keeps the browser's own ring away, the `--color-focus` token is gone and no component styles a ring (`outline`, `box-shadow` or stroke) on focus. Do not add one back, or the token, unless the owner asks. What still shows where focus is, none of it a ring: a text field's border turns to `accent-line` and its caret blinks; the focused item of a menu or list gets `accent-soft`; a Select trigger's border takes `accent-line`; the splitter line and a rail tick light up; a hidden ⋯ appears on the row. Trade-off: a keyboard user gets no visible focus indicator on buttons, tabs, links and the like. Images and links never drag a ghost.

### Dialog / Tooltip
- **Dialog:** 16px-radius sheet in the canvas tone (2026-11-10: raised read grey and washed out, and made the surface cards inside look sunken) with a strong border and `shadow-float`, over a 60% overlay; 15px semibold title; actions on the right. A destructive action is always confirmed by a dialog (never `window.confirm`), with initial focus on the confirm button.
- **Tooltip:** raised with a strong border, 12px secondary text, appears after 500ms on hover and on keyboard focus; the trigger is a `Button`/`IconButton` (React Aria).
- **Popover** (`Popover`): 16px sheet in raised with a strong border for interactive content (model picker, who answers). Esc and clicking outside close it; focus returns to the trigger. `FieldButton` is the field-looking trigger inside forms.

### Navigation (redesign "Zorel — main screen", absorbed on 2026-11-03)
- **Sidebar:** the Chats and Projects sections of the one sidebar (see Layout), scrolling under its places, stacked with 20px between them: Chats (the chats without a project; its title's tooltip says "Conversations outside any project") and Projects (the tree, with drag and drop). Each section's title collapses and expands (remembered on this computer) and has a + on the right (new chat, new project). **Adding a project** opens a centred dialog that maps a folder to a project, as T3 Code does: a folder browser like Finder's (`GET /api/folders`): one block made of an address bar (back, forward, up, the path field, and in the desktop app the system's folder picker as an icon) and the list right under it; a click selects a folder (the name and "Adds …" follow it), a double click or the › of the selected or hovered row opens it; git repositories marked; keys in the path field: ↑↓ select, Enter opens, ← goes up, ⌘Enter adds. Then, after a larger gap, the name; the footer holds only the endings (Create without a folder, quiet, on the left; Cancel and Add project on the right). Home and the disk root can't be added (the button stays off with a hint). The brief is written later, in the overview. In each group, chats waiting for you come first, then the ones working, then manual order and activity; each group shows 5 and a "show more". Where the list holds more past an edge (below, or scrolled away above), it fades out over that edge's 24px. Usage at the foot is one ring, the most at risk subscription's (one arc per limit window, concentric, the longest outside; the arc is the % used: green, yellow if the pace empties the window before it renews or from 80%, red from 95%; its logo in the center); it opens Usage and its card on hover lists every subscription (rings per window, the pace sentence and each window with % and when it renews).
- **`NavLabel`:** 28px, 12px weight 500 `secondary` in normal case, no icon. The title is a button that collapses and expands (12px arrow after the name; remembered on this computer) with a tooltip saying what the section holds; on the right a 24px +. While collapsed, a count in accent text shows how many chats wait for you.
- **`NavItem`:** 32px (36px for the sidebar's places), 8px corners, 16px muted icon in a 20px box (the icon column); hover in `hover`, never blue.
- **Project:** a 36px row: its tile (its initial, 11px semibold `secondary` on `control`, 20px, 6px corners; never an agent colour) in the icon column, turning into the opening arrow on hover or focus; the name in 500 `fg`; on the right, discreet (`dim`), how many chats it has — or the state: how many chats wait for you (the number in `accent-text`, never a dot), a `muted` spinner while one works. On hover or focus, + (new chat in it) and ⋯ (the menu: Open, New chat, Settings, Remove) take that place; always shown on touch. An empty project opens to one quiet row, "No chats in this project · Start one".
- **The tree:** a project's chats hang from it: a 1px `strong` trunk down from the middle of its tile (x 20), straight and unbroken through every row but the last, with an 8px arc branching off it to each title's line; the last row's elbow comes down from its top, where the trunk ends (the transcript's step tree is drawn the same way); titles start at x 40. Under a project, hover and the open chat's wash fade in from the trunk (`.tree-wash`: clear over the lines, full past the title's start, six eased stops, `hover` or `control-hover`) rather than a block that starts on the lines.
- **Chat:** one 40px line: outside a project the chat glyph (16px, `muted`) in the icon column, inside one the tree; the title (`secondary`; 500 `fg` when it waits for you or is open) and, on the right, how long ago it moved, or a `muted` spinner while it works. No avatar and no coloured dots: who answers and the model are its tooltip. A second line (58px in all) appears only when there is something to read: it waits for you (`accent-text`: "Dev asks you something", "Dev waits for your OK"), it failed (`danger`), or an agent in it waits on a teammate (`muted`). The open chat is `control-hover` (the tree's wash under a project). ⋯ (Open, Rename, Delete; same as right-click) replaces the time on hover or focus, always shown on touch.
- **"Show more":** 28px, 12px muted, its text aligned with the titles above it (on the tree under a project).
- **Empty states:** muted 12px text in the text column with one secondary action ("New chat", "Add project"); never filler content.

### Image viewer
- An image in the chat opens inside Zorel (`ImageViewer`), never in a new tab: a modal over the dimmed app, the image as large as it fits (object-contain, strong border, 12px corners) and, above, a bar with the name, "Open original" and close. Esc, clicking outside or the button close it; focus returns to the thumbnail.

### Identity tint (2026-11-10)
Something about one agent, when chosen or live, wears that agent's color: the line at 38%, a 9% wash and the text pulled 45% toward the hue (`tinted` with `tint-1…6`, `agentTint(agent, agents)` in `labels.ts`, next to `agentTone`; `tint-edge` draws it as a 3px left edge). Where: a chosen agent in a `CheckList` (project crew, team members), the `@mention` chip, the agent page's tab pill, the left edge of a routine's block in the week (the border keeps the outcome). Live numbers take the chart series instead (Processes: CPU series-1, memory series-7, as a 15% tile). Also: who speaks in a chat (the name, `tint-text`), an agent's chip in the message box (`@`/`#`, via `ComposerOption.tint`), the new chat's chip when one agent starts it. Connectors wear their brand color on their tile (`BrandMark` in `@/ui`: `brand-tile` on its tile, the bare mark inline in a list; a brand darker than 0.25 luminance — GitHub, Notion, Vercel, Sentry — stays neutral), in Settings and in the connector picker. A flow step's kind has its color: trigger blue, tool series-3, agent series-7, check series-5, condition series-2, Ask me warning, end quiet. Never on chrome (sidebar, tabs elsewhere, buttons): if everything has a color, nothing stands out. The blue stays for actions, success/warning/danger for states; the agent hues are kept clear of both (the muted sage, sand and slate sit where the states would).

### Motion
- **Motion** (motion.dev, `motion/react`, in `ui/motion.tsx`) for what CSS does not do cleanly: width and height to/from `auto` without unmounting, and a shape sliding between places. A single spring in the app (`spring`: no bounce, ~220ms visual). `MotionConfig reducedMotion="user"` at the root: with reduced motion in the system, everything changes state without animating.
- Sidebar: collapses and opens by animating the width (`SlideWidth`), with the content mounted (scroll and state are kept). Chats and Projects sections: open and close by height (`Fold`). Rail: the current place's background slides from the previous one to the new one (`Marker`, `layoutId`).
- Tabs and Segmented: the selected pill slides from the option it left (`Marker`, one `useId` group per list), the text color crossfading under it. MultiSegmented (several on) does not slide.
- Disclosure cards (New routine's steps): open and close by height (`Fold`), so the cards below move instead of jumping.
- Overlays: dialogs and the command palette enter with a fade and a 0.97 scale and leave faster (100ms, 0.98); menus, popovers, selects and tooltips fade in and out. A check mark fades in (120ms).
- Pages: going to another view crossfades for 160ms (`document.startViewTransition` in `useRoute`; tabs and ids inside a page swap at once; skipped with reduced motion or without engine support).
- The rest stays in CSS (`transition-colors` 120–150ms on hovers; arrows rotate in 150ms).

### Side panel
- **Overview** (side panel, 2026-11-05; was Git; its tab id stays `git` for saved pins): the first tab, a house icon only, whenever the chat has a project folder, and where the panel opens then. Parts on the canvas with a quiet 12px `muted` title, 24px apart, no hairlines: **Ship**, the way out one step at a time (`Milestones` in `@/ui`: a 20px mark per step on the transcript's hairline, done = a check on `control`, now = an accent ring with its dot, later = an empty ring): the branch (mono) with "Branched from main" (and how far behind); what changed ("3 files changed": the message box like the chat field, "Write it for me" ghost and "Commit 3 files", then "Show 3 files": icon per format, name, folder in `dim`, A/M/D/R via `StatusMark`), or "Everything is committed"; the push ("2 commits to push" / "Not published yet" with "Updates pull request #N" when one is open, or "Up to date with origin/…"; "No remote to push to" without one); the pull request (its title and "#N · open" with "Open on GitHub", or "No pull request yet" · "Into main" with "Create pull request", which drafts title and body to edit before "Open pull request"). Each title says where things stand and its button what to do; the first step not done is now and its button is the area's one blue action, a later step's button stays (ghost), never hidden. Git's words in a status line under it (danger soft with the message in mono, success faint). **Run**: servers running for the chat (`localhost:N`, open in Browser, ■ stop) and the `package.json` scripts (terminal icon, name, command in mono, ▷ starts it as the header's Run does). **History** (the commits timeline, 32px rows, accent dots not yet pushed) and New branch / Work in a worktree last. Ship's marks, Run's icons and History's dots share one 20px column (centre x 26) and every title or name starts at x 48. Without git, a quiet line says so and Run remains.
- **Settings:** a single column for all pages, `max-w-5xl` centered: it fills the space up to the reading width.
- **Files** (`screens/chat/panels/files.tsx`): 28px rows, 12px per level with a hairline guide, one column for a folder's chevron or a file's format icon, the letter A/M/D on the right (a dot on a folder that holds changes). Selected: `bg-select`. One 40px bar at the top: a borderless search and New file, Collapse folders, Reload; with a text it lists files by name, then the code. An open file's bar has its path and icon-only actions with a tooltip (Save shows only with changes). No solid button in a panel's bar or repeated in a list: solid is for the one step a form or dialog ends in.
- The chat header does not have one button per surface: it has the pinned shortcuts and **one** panel button (panel icon + the +N −M of what the chat changed). It opens the side panel, to the right of the chat, with the surfaces as pill tabs: **Overview** (a house icon, with a project folder; the panel opens on it then), **Changes** (with the delta), **Files**, **Browser** and **Terminal** (Overview, Files and Terminal only with a project folder), and × to close. Below 768px of panel the tabs show only the icon (the name stays in the tooltip and the accessible name).
- Width adjustable from the left edge (drag, or focus + arrows), remembered on the computer: 560px by default, min. 360px, max. 70% of the window.
- **Pin:** right-clicking a panel tab ("Pin to the title bar") or a Terminal shell tab (also "Close") puts a shortcut in the title line, between Git and the panel button: a ghost button with icon and name (only the icon when the bar is narrow; pressed, in the accent tone, while that tab shows). Clicking opens the panel on that tab (or that shell); clicking again closes it. Right-click on the shortcut: "Unpin". Pinned tabs apply to all chats that have that tab (on this computer); shells, to their own chat, and the shortcut disappears when the shell closes. A small pin (dim) marks the pinned tab.
- Browser and Terminal stay mounted after being opened: switching tabs does not drop the connection. "View" on a turn opens on Changes; a server opened from the Terminal opens on Browser; `/terminal` and `/changes` in the composer open the tab.

### Terminal
- Terminal tab of the side panel, taking the full height.
- The tab is never without a shell: the only open shell has no × (and does not close via Delete or the menu); if it ends on its own, the × appears and closing opens a new shell in its place.
- Opening the tab opens a shell (or brings back the chat's shells): pill tabs "Shell 1", "Shell 2"…, the + opens another. The commands the agents ran stay in the chat, in each reply's steps, not here.
- Each shell lives on the server (a login shell in a PTY in the folder where the chat's agents work): closing the panel or reloading only disconnects; on return, the tabs and layout reappear and the end of the output is shown again. Closing the tab (× or Delete/Backspace on it) ends the shell, asking first if something is still running in it; closing the last tab closes the panel.
- A tab splits into up to 4 panes, side by side or stacked (buttons in the bar); each pane is a shell, with × on hover when there is more than one.
- Links: URLs open in a new tab; file paths (src/a.ts:12) open the file in the computer's default app, only inside the chat's folder.
- Selecting text shows "Add to chat": the excerpt goes to the message field in a code block, after what is already typed.
- **Run a script** (▷ in the bar, only when the folder has a `package.json` with scripts): a menu with name and command on one line; choosing one opens a tab with the script's name (▷ icon) that runs `<manager> run <name>` (bun, pnpm, yarn or npm, by the lockfile). The tab is a shell like the others: the process keeps running on disconnect and closing the tab ends it.
- **Servers** (server icon): a popover with the processes that listen on a TCP port and whose working folder is the chat's (the dev servers an agent or a shell started), each port as a `localhost:N` link that opens in the chat's Browser, and ■ to stop (SIGTERM). Read again on each open.
- xterm.js with the token colors (`code` background, secondary text, accent-soft selection) and the mono font; the size follows the panel.

### Git in the chat
- **Git** tab of the side panel (only when the project folder is a git repository). Pinned to the title, it appears as the branch button: branch icon (folder when in a worktree), the branch name, the number of changed files (warning) and the commits to push (↑N, accent). The tab shows:
  - a header with the branch and a state line ("2 files changed · 1 commit to push · no remote");
  - the changed files (mono) and, further down, the branch's latest commits (hash, subject, time; accent icon on the ones not yet pushed);
  - with changes: the message field (mono), "Write it for me" (the chat's model writes it from the diff, in the style of the repository's recent commits) and "Commit N files" (everything in the folder goes in);
  - "Push N commits" or "Publish branch" (no upstream); the branch's open PR as a link (#12 title ↗), or "Create pull request" (off the main branch, with `gh` installed): the model drafts title and description, editable before opening;
  - "New branch" takes the current work to a new branch;
  - "Work in a worktree" gives the chat its own folder on a new branch (empty name = `zorel/<title>-<id>`): agents, new shells, checkpoints and undo start using that folder, and the project's folder stays as it is. In a chat in a worktree the button shows the folder icon and the popover shows the path and "Back to the project folder", which only removes a worktree with nothing to commit (the branch stays). Deleting the chat removes the clean worktree.
- Errors appear in git's own words, in mono and danger; each completed step becomes a success line. Commit, push, branch and PR go into the Audit log (type Projects).

### Edit from here
- In your message's actions (hover), a pencil "Edit from here" (absent while a turn runs). It confirms in a dialog: the message and what came after leave the conversation and it goes back to the field for you to change and send again; if there were file changes afterwards, a switch (on) undoes them too. A file conflict appears in the dialog with the files.

### Cmd+K
- ⌘K / Ctrl+K opens the palette: a modal high on the screen (12% from the top), 576px, a 48px search field with a magnifier and a list in sections. Empty, it shows "Go to": new chat, Needs you, Agents, new agent, Routines, Knowledge, Usage, Settings and show/hide the sidebar. Typing filters that and finds chats, projects and agents by name; from 2 letters on, also "In messages": the excerpt around the word, with the chat and the age below. Arrows move, Enter opens, Esc clears and then closes.

### Resume on reset
- With every account of the chat at its limit, above the message field: a strip in a card with a subtle border, a clock in warning, "Every account is at its usage limit. This chat continues by itself at <time>." and Cancel. It disappears when the chat continues, when you cancel or when you write yourself.

### Comment on the diff
- In Changes, selecting diff lines (click or drag on the numbers) marks the excerpt and opens a box below it: "What should change here?", Cancel (or Esc) and "Add to chat" (or ⌘Enter). The comment goes to the message field as text: "Review comment on `file` lines 12–14 (new): …", for the agent to act on.

### Context menu
- The browser's native menu does not appear in the app (only in text fields and in the terminal, for copy and paste). Where there are actions, right-click (or the Menu key / Shift+F10) opens Zorel's `ContextMenu`, with the same look as the ⋯ menu, anchored at the pointer (or under the focused item). In the sidebar: chat → Open, Rename, Delete; project → Open, New chat in…, Settings of…, Delete project. Deleting always confirms.

### Browser
- Browser tab of the side panel: pill tabs with ×, +, then back / forward / reload and the address (Enter opens), a strip showing who holds the browser, and the live page (JPEG frames from the screencast, at a 1280×800 ratio).
- It is the agents' browser: a windowless Chromium on the server, with one context per agent (each with its own logins, which persist), with tabs per chat. Clicking, scrolling or typing on the page, or using the address, takes control: the strip turns blue ("You're using the browser…") with "Hand back"; meanwhile the agents' browser tools are refused.
- Agent tools: browser_navigate, browser_snapshot (the page as an accessibility tree with [ref=eN]), browser_click and browser_type by ref, browser_press, browser_wait, browser_tabs, browser_back, browser_hover, browser_select, browser_scroll, browser_upload (only files from the chat's folder), browser_dialog and browser_run (several steps in one call, the page returned once). Alert/confirm/prompt never block: they are refused (or accepted, if the agent asked) and counted in the next result. Reading never asks for approval; acting asks when the agent's access is "ask". Each use appears in the reply's steps.

### Agents (team screen)
- "Agents" item in the sidebar, between Needs you and Knowledge (it also stays active on an agent's page). A screen with a central column: **Global** (with the hint "Available in every project" and the empty state "No global agents yet") and then each project that has agents, each with a discreet + to create one there. "New agent" in the header creates a global one.
- Agent row: see **Agents screen** under Components (one `AgentItem` row, the same in the project's Agents tab).
- **Build with AI** (header of the Agents screen and the project's Agents tab, ghost with ✦): opens a "Build agents" chat with the Builder; it proposes the whole team in an approval card (each profile under the name).
- Agents are also born in the chat: an agent uses `zorel_create_agent` / `zorel_update_agent` and the request becomes an **approval card** with the profile field by field; nothing is created without the OK. The list updates at the end of the turn.

### Knowledge pages
- Knowledge screen rail: tabs for the kind only (All, Facts, Skills, Pages); below them a "Show" select (Active, To review · N, Forgotten) and the scope select (faces for agents, search past 8). `#/knowledge/in:<scope>[/fact|skill]` opens it filtered (an agent's memories from its page). With nothing learned or written yet, one empty state fills the screen (with New), never one per pane.
- Knowledge screen, **Pages** tab (next to Facts and Skills): a list with title (pin when pinned), scope and when it changed; "New" creates a page when the tab is open. The page opens rendered in Markdown (the same look as the chat), with "PAGE" in accent, scope and "updated …"; Pin/Unpin and Edit. Editing swaps it for title + Markdown text in mono, with Save, Cancel and Delete (confirms). Below, **Versions**: each version with who made it (You or the agent) and when; Restore brings back any one as a new version.

### Default agent and catalog
- The project's Agents tab: "New chats start with" (Select: Assistant or a global or project agent), saved immediately. A new chat in the project already comes with it selected (it can be changed before sending).
- **Connectors** (Settings): a two-column grid of cards (subtle hairline, `rounded-card`, no background), each with the service's mark (`simple-icons`, CC0, in a single color on a `bg-control` square; `Plug` when there is no mark), name, a line on what it gives access to, and one action: "Connect" (secondary), "Reconnect" with the line "Sign in again" in `warning` when the service rejected the credential or the login was left halfway (with ⋯ to disconnect), or "Connected". A connector's ⋯ has "Test connection", which connects and lists the tools: the line becomes "N tools working" in `success` or "Didn't connect" in `danger`. Connecting with a token or with no login already runs this test right away (a bad token shows up immediately, not on the agent's first turn) (green badge) with ⋯ › Disconnect. While the login is open in the browser, the line says "Finish signing in, in your browser…" and the button spins. GitHub opens the token field in the card itself, with "Create a token". Below, "Custom servers" with the usual list and form (without the old pill catalog).

### Agent versions
- **Settings: a single row** (`ListRow`): 56px between straight hairlines, content aligned with the section title (no indent), arrow on the right; the hover is a soft highlight inside the hairlines (inset, never a card on top of them). An action of the row's own (`trailing`) is an outlined button, readable on the highlight. In **Providers** each row states its state: connected with a green dot and the account (never repeating the provider's name), and the next step in the row itself ("Sign in", "Add key"); a stopped local server only says "Not running" (it is resolved outside Zorel). The active item of the Settings navigation has a `control` background (on the card, the sidebar's `canvas` would disappear). Empty lists use `EmptyState` with the primary action in blue. General separates **Appearance** and **Notifications**. The new MCP server form sits between hairlines, without a card. In the audit history, under the day, only the time; "by you" / "by Builder"; the arrow goes along with the new value.
- **Agents** (as a page): a single primary **New agent** button with a menu — Build with AI, Blank agent, Import from file — and, in each project, a "+" with the same menu already scoped to the project. 56px rows: avatar, name (and "working"), role, model; the ⋯ (appears on hover or focus) opens, exports or deletes. The Builder does not appear in the list or in the pickers (it belongs to Zorel).
- **Access** ("give tools, not keys"): one row per power, what it means in one sentence and its control on the right. First **Ask before editing or running commands** (`Segmented`: Always / Only outside the project / Never, the hint in warning on Never; the hint says where the agent works: "on the server" or "on this computer"), then Web search, Browser and Isolated Linux (a `Switch` each: what is on or off is a switch, never a two-way `Segmented`), then each connector (No access / Read / Read and write). Away from that question the levels read on their own: Always asks / Asks outside the project / Never asks (`access.*`), the same words on every screen and on the phone.
- **Tables** (2026-12-16): every list in columns is one card (`rounded-card`, `border`, `surface`) with a 40px muted header, hairlines between `--row-h` rows and no radius per row: `Table` in `screens/agents/table.tsx`. Columns leave as the list narrows.
- **The Artefatos list** (2026-12-16) is not a table: one card per date, rows of 64px with the icon on a 40px tile of its kind's color, the title over its facts ("Pasta · 1 item"; nothing is said when there is no channel), the owner and the age at the right edge.
- **Meters and charts** (2026-12-16): a limit's bar is green, orange from 60%, red from 80%, the same marks as the sidebar's rings; a plain share takes the first series' color. The seven series are softened, all 4.4:1 or more on the lightest layer. An agent's bubble is `bg-surface`, a card like the others.
- **Selected** (2026-12-16): one look everywhere: `bg-select`, full-strength text, no border and no blue (sidebar, Settings' menu, tabs, menus, pages, sheets, cards, versions). Blue stays for the action, the focus and a switch or filter that is on.
- **Layers and status colors** (2026-12-16; replaces the values in Elevation & Depth): frame `#0a0a0b` → canvas `#151517` → surface `#1c1c1e` → raised `#1f1f21` → float `#222225`. Inside a dialog or popover a card is `#2a2a2d` (set once on `.zr-modal, .zr-popover`), never darker than what it sits on. No pure black and no pure white text (95%). Borders are 6%, strong 11%: the tone separates, the line confirms. Success, warning and danger are softened (`#4ebe7e`, `#e5a04b`, `#ec6862`), all over 4.5:1 on every layer; only the accent is at full strength, so the one action on a screen is the brightest thing on it.
- **Sidebar rows** (2026-12-16; replaces the sizes and states of "One sidebar" below or above): `shell/row-styles.ts`. Every row is 32px, 2px apart, groups 16px apart, no line between them. Two edges only: glyphs (icon, chevron, face) in a 20px column, words 10px after it; a chat inside a project moves one column in. Hover is `bg-hover` (5%), the open page `bg-select` (10%), both without a border; section titles have no wash. At the end of a row its age or count gives its place to the actions on hover or focus (`RowEnd`; on touch the actions always show).
- **Notices** (`Banner`, 2026-12-16): neutral surface; the state's color is on the icon only. On a page it is a `card` (icon on a 40px tile, an optional title over the text, a secondary button, the close); across the top of a panel it is a thin line with a link action.
- **Usage in the sidebar** (2026-12-16): above the sidebar's bottom divider, one 32px hexagon per signed-in account (`shell/usage-row.tsx`, `limit-rings.tsx`): the AI's logo inside, the week as the outer ring and the 5 hours as the inner one; whose account it is comes on hover. One line with arrows when they do not fit, a column when folded. Hovering (or focusing) shows the numbers, a press opens Usage. Each ring is what is LEFT, like a battery: whole and green, orange from 60% used, red from 80% (the Usage screen's marks), and the words say "restante"; the forecast is only on the Usage screen. An unused limit of a single model stays out.
- **Sortable lists** (`SortableList`, `@/ui`): the order is changed by dragging each row's handle (`GripVertical`, dim, `fg` on hover), or with the keyboard (focus on the handle, Enter, arrows, Enter); the dragged row is at 50% and a 2px accent line shows where it lands. The row's controls keep working. Used in the fallbacks (the position number sits next to the handle).
- **Settings › Storage › Move to another computer**: two rows in the cleanup pattern (title, hint, secondary button with icon): Export (`Download`) and Import… (`Upload`, opens the picker and confirms in a `ConfirmDialog` that says what will be replaced). With an import ready, the hint is in accent ("comes in when Zorel restarts") and the button becomes "Cancel import". Invalid file: the hint in `danger`.
- **Settings › Processes** (trimmed on request: "it should be clean and informative"): a "Running now" section. At the top, a summary line, with no giant number or chart: CPU (`Cpu` icon) and memory (`MemoryStick` icon), each in a `bg-control` square with the value in semibold and the scale below ("100% is one of its 8 cores", "of 8.6 GB on this computer"), and "• Live" on the right. Then a single list: column header once (Process, CPU and Memory with icons), groups with a `text-xs` muted label and no paragraph (Agents working, Servers, Terminals, Agent sessions, Connections, Zorel), rows with icon, name and owner on a muted line, CPU and memory in fixed tabular columns (`w-16`, `w-20`), and the action as a quiet icon with a tooltip (`CircleStop` to stop, `X` to close), red on hover. The whole row opens what it is (`RowHit`). A remote connection and a turn show "–". The Zorel group (server, app, others) closes the sum with the total. No chevron, no cards, no bars.
- **Processes in the chat**: in the header, a pill button with `Activity` and the count, only when the chat has a server, terminal or live session; it opens a popover with the chat's total (`Cpu`/`MemoryStick` icons) and the same rows and columns as the page, plus "See all processes". It rereads every 5 s.
- **Question from an agent** (`zorel_ask_user`): a card in the reply that asked (`RequestFrame`), with the options and an own answer; once answered, `AskedCard` keeps the question and every option, the chosen one with a check, or the answer typed.
- **Tasks between agents** (`zorel_start_task`): the task is an ordinary chat in the sidebar ("Mathcheck: …", the teammate's avatar, live status); the result enters the originating chat as a message from the teammate with the link "Open the task". The sidebar rereads the list when a status arrives for a chat it does not know.
- **Settings › General › Notifications and Startup:** with notifications on, the row gets "Send a test" (ghost) and, on desktop, "Open system settings" (secondary) with the hint in `dim` that the system also decides; "Play a sound" has "Listen" (ghost) and a switch, and the sound is a short chord generated on the fly (Web Audio, no file). In Startup, on desktop, "Keep this computer awake" right below "Open Zorel when you log in".
- **Settings › General › About** (last section): "Zorel {version}" (the version comes from the entry's `package.json`, `apps/desktop` or `apps/web`, injected by Vite as `__APP_VERSION__`) with the hint "The version of the app on this computer."; on desktop, "Check for updates" (secondary) checks right away and the hint becomes "Checking…", "Up to date", "A new version is on its way" (the sidebar card appears) or "Couldn't check…".
- **Essential memory** (Knowledge, active fact): the secondary button "Always in context" (with a pin; hint: it goes to every agent in every chat, before the most recent ones) toggles to "Not always in context"; when marked, the metadata line ends with "Always in context" in accent.
- **Fact update** (Knowledge and Needs you): a learned correction appears as "An update of a memory, from what you said", with the diff against the current memory and "Apply the change"; in Needs you, the text carries "· updates a memory" and only has "Review the change".
- **Skill improvement** (Knowledge): the notice at the top says "A better version of …" and the reason; in place of the text, the line-by-line diff (`LineDiff`: removed lines first in red with "−", then the new ones in green with "+", the rest muted, in mono on `code`); the primary button becomes "Apply the change". In Needs you, the improvement only has "Review the change" (it is never approved blindly). Below an active memory, "Earlier versions": who and when, opening one shows the diff against the current one, "Restore".
- **Tabs** never wrap the label (`whitespace-nowrap`, no shrinking); the list scrolls sideways.
- In Build with AI, the same discreet project picker from the home screen sits above the box ("Every project" or a project); switching restarts the conversation in that project. For code work without a project, the Builder asks to choose there before proposing.
- **Agent page in tabs:** **Profile** in three groups — *Who it is* (name and title side by side, the description), *Model* ("Primary model" with the picker on the right, then the fallbacks in the same group) and *Instructions* (one large field) —, **Tools and access** (one `SettingRow` per power with a segmented control; connectors; "Always allowed" chips with × to revoke; a dim line reminding that deleting, sending, publishing and paying always wait for you) and **Knowledge and activity** (Memories and Skills as rows with a count that open Knowledge filtered to this agent, Usage, Routines, History; only once the agent exists). One Save in the header saves every tab; edits not saved are kept on this computer, survive leaving the page and show "Unsaved changes" with Discard beside Save.
- In the approval card, **Always allow** (secondary, between Deny and Allow) only appears when the action can be permitted for good; the tooltip says where to undo it.
- On the agent's page, the **History** section (only from two versions on): one row per version, newest first — `vN` in mono, the fields that changed compared with the previous one ("Instructions, model"; the first says "Created"), who changed it ("You" or the name of the agent that proposed it) and when. The current one says "Current"; the others have "Restore", which confirms first and saves the old profile as a new version (nothing is lost).
- The agent's ⋯ menu: **Export** downloads `<name>.agent.json` (profile without the account: the account belongs to this computer). On the Agents screen, **Import** reads that file and creates a global agent, which opens right after; a file that is not a Zorel agent shows the error next to the button.

### Routines
- On the agent's page (Knowledge and activity) and on the Routines screen (one group per agent; its name opens the agent): a group of rows. Row: name; below, in muted, "Next <when>" (or "On demand"/"Off") and the last result ("ran 5m", "skipped … (chat was busy)", "failed …"); on the right ▷ Run now, ⋯ (open its chat, copy the webhook URL, delete — confirms) and the on/off switch. With a webhook, its `POST <url>` on a dim mono line. No routines: one muted line inside the group.
- "New routine" opens a centred dialog (Dialog Rule): from the Routines screen it first asks which agent (a select with faces and search); name, "What to do each run", "When" with shortcuts (every hour, every day 9:00, weekdays 9:00, Mondays 9:00, on demand only, custom with a cron pattern in mono) and a switch for the local webhook.
- Each routine has its own chat ("<name> (routine)") in the sidebar; that is where the agent answers each run.

### Agent page
- See **Agent page in tabs** above (Profile groups, Tools and access, Knowledge and activity, the kept draft).

### Model picker
- A popover with an icon rail on the left (one subscription account or provider per button) and, on the right, search across all models, the limits of the chosen account and its list.
- The rail only shows what is actually a path: each subscription account (with the initial when there is more than one for the same provider), API providers with a key, and local servers (Ollama, LM Studio) only while they are running. An API provider with a subscription's logo (Anthropic ↔ Claude, OpenAI ↔ Codex) only appears with a key, so it does not look like a second account.

### Agent message
- **Avatar:** 28px circle in the agent's identity color (`AgentAvatar`). Name in 13px semibold and, on the same line, the activity pill.
- **Sequence:** consecutive replies from the same agent (within 5 min, with no notice between them) show the avatar and name only on the first; the others align the text in the same column.
- **Message actions:** below each message (yours on the right, the agent's on the left), over the space between messages and without taking up height: copy, details (a tooltip with model, tokens, account and cost) and the time. They appear on hover or focus, always on touch. Only the ending that matters (failed, canceled) stays always visible. 28px rhythm between messages.
- **Streaming reply:** no typing dots (the pill already spins); the text reveals frame by frame toward what arrived (about 6 frames to catch up; all at once with reduced motion), and only its last block re-renders.
- **Activity pill:** 24px, no background (hover in `hover`), 12px muted: state dot + summary ("3 steps", "Running the tests · 14 s") + chevron. The steps open on the line below, in a box with a subtle border and 12px corners with the time of each one.
- **Central notice:** 12px text-muted between two hairlines (task hand-off, model switch).
- **Approval card:** a single line, up to 520px: on the left what the agent wants to do in `accent-text` weight 500 and, below, the command in mono muted (pressing shows the arguments); on the right Deny (ghost) and Allow (blue, 28px). accent-faint background, accent-line border, 12px corners.
- **Decision made:** a 12px muted line: "Allowed" in green (or "Denied") · what it was.

### Message field
- A bar: 12px corners, strong border, canvas background. From left to right: attach (+), the text, the model (discreet button), the context meter (20px ring), stop (only during a turn) and a round 32px send in blue.
- The text is a Tiptap editor (one line that grows with Shift+Enter; Enter sends). Triggers, with the list above the bar (arrows, Enter or Tab choose, Esc closes):
  - `#` calls an agent: the same blue chip as `@`, sent as `@handle` (the lead and the model do not change; changing the lead is the header's team picker). The list shows every agent the chat can use: members first with their role, then the rest with "Add to chat"; picking only leaves the chip, and whoever the sent text names joins the chat at that moment (the send waits for it, and a failure keeps the text in the box with the reason), so taking a chip back leaves no stray member;
  - `@` mentions an agent the same way (same list) or a project file (neutral chip with the path, sent as `@path`; the agent reads it with its own tools). Agents first, then files; a file also matches by name;
  - `$` cites a skill: neutral chip, sent as `$handle`, and the turn carries its step-by-step;
  - `/` at the start of the line runs a Zorel command (compact, new chat, changes, terminal).
- **Queue:** what is sent during a turn waits in a card attached above the bar (one line per message: steer now, edit, delete) and goes out by itself when the chat is free. It is stored on this computer.
- **Context meter:** the ring shows how much of the model's window the next turn takes up (warning from 80%); the popover breaks it down into instructions, memories, skills, summary and messages (estimate), shows what the last reply actually read, when Zorel compacts on its own, and offers compact now or new chat.
- Who takes part in the chat (add, remove, lead) is in the header, on the members' avatars.

### Chat (signature component)
Markdown replies with a 0.6em rhythm between blocks, headings at 15px, links in signal-blue-text underlined, inline code on a control background and code blocks on surface with a subtle border and 12px corners.

### Zorel's mark (2026-11-10)
- Two arcs from opposite corners, each ending in a dot, and a blue core (`ui/logo.tsx`, viewBox 100); no ring. In the app: arcs and dots in the text color, the core `fill-accent`; strokes heavier than the original (7 for 3, dots 8, core 13) so it reads at 20px. App icon (the shell's `apps/desktop/src-tauri/icons/icon.png`; the brand sources are in `apps/web/public/brand`) and favicon (`index.html`): white on the graphite tile (#131416, the canvas) with the brand blue core (#007cf7); the icon keeps the original proportions, the favicon the heavy ones.

### Avatar and provider logos
- **Face sizes (2026-11-14):** four, `FACE_S` 20 (sidebar, dense lists), `FACE_M` 26 (rows, replies, chips), `FACE_L` 34 (Home's and Pendências' cards and rows), `FACE_XL` 44 (an agent's page, the first run). The GPUI client used them (`ui/face.rs`, retired); the React `AgentFace` in `@zorel/ui` is the one face now.
- `AgentAvatar` at 16, 20, 28 and 32px; pass `tone` = the agent's position in the project, so two agents never share a color (up to six). Without `tone`, a hash of the id keeps the color stable.
- `ProviderIcon`: official logos from Lobe Icons. Claude has the brand color; the others are monochrome (`currentColor`) and follow the text. Never on a white background.

### How the design system is maintained
- **No gallery:** the real screens are the reference; a new primitive is checked on the screen that uses it, in both themes.
- **`bun run check:ui`** (retired with the web app, 2026-11-17; the rules below remain, the checker does not exist): in the screens, outside `src/ui`, no literal color, arbitrary `[..]` value, raw HTML control, direct import of `lucide-react` or `react-aria-components`, or unicode glyph as an icon. It was a ratchet: the old debt was in `ui-baseline.json` and could only go down. *(Retired 2026-11-30 with the GPUI client and its `check:native-ui`; no replacement exists yet, see the Gap at the top. The rules themselves still apply.)*
- **The impeccable detector** runs after every UI edit (local hook) and does a full pass at the end of the session.
- **`bun run check:i18n`** (the root script and its CI step were removed at the GPUI cleanup, 2026-11-30; no replacement yet): the rule is no text in JSX or in user-facing props outside the `packages/i18n` catalog (`t()`). The interface is in English (D13); user content does not go through the catalog.

## Do's and Don'ts

### Do:
- **Do** use only the primitives from `src/ui` in the screens; they are the only visual API.
- **Do** use only tokens (`bg-surface`, `text-muted`, `border-subtle`, `h-control`…), never literal values.
- **Do** keep control heights at 24 / 28 / 32 / 36px.
- **Do** give every control a disabled state, an accessible label and full keyboard use.
- **Do** respect "reduce motion" and keep transitions under 300ms.
- **Do** separate layers by tone before resorting to a border.

### Don't:
- **Don't** use a literal color outside `styles.css`: it breaks the light theme.
- **Don't** introduce a second accent or use state colors as decoration.
- **Don't** use shadows for depth.
- **Don't** create a fifth text size.
- **Don't** apply hover on devices without a fine pointer.
- **Don't** paint a button, link or state with an agent color.
- **Don't** put a card inside a card: inside the content card, separate with lines and space.
- **Don't** copy code or CSS from projects under non-commercial licenses.
- **Don't** use Radix, or shadcn's neutral palette and default `--radius`; the primitives come from shadcn `--base aria` already mapped to the `--z-*` tokens.

## Desktop title bar

In the desktop app (`?shell=desktop`), a 48px title bar spans the full width of the window above the sidebar and the content card: space for the macOS window buttons and ~15px of breathing room after them (`pl-24`), then back/forward — this group has the width of the open sidebar — and, starting at the card's edge (12px indent, the same as the items inside it), the header of the current page (title, subtitle and actions): `PageHeader` carries it through a portal to `#titlebar-slot`, and the card starts directly with the content. On the web, the same `PageHeader` is the bar at the top of the card. It drags the window (`.app-drag`; the controls inside remain clickable). The brand stays on the sidebar. With the sidebar collapsed, the header follows the arrows (the window buttons take the corner). Collapsing and showing the sidebar moves everything on the same spring (`spring`): the left group animates its width (`Width`, 268 ↔ auto) and the sidebar narrows to its 56px column (`Width`), so title and card slide together, without a jump. Nothing crosses the window buttons: the sidebar starts below the bar. On the web there is no title bar.
- **Live work status (2026-11-05):** the pill of the reply being written (spinner, step title or "Working", time after 5 s) sits below the text and receipts, not beside the name, so the text grows above it. The label is one element (the sweep doesn't restart when it changes) and the generic "Working" between two steps waits 700 ms, so it doesn't flip each time a step starts.
- **Steps show titles only (2026-12-24; replaces the inline `detail` below):** the command, path or URL and the output open when the row is pressed, live and finished alike; the chevron shows on hover and while open.
- **Live steps list (2026-11-05):** open by default while the agent works (the steps are seen without a click) and folded into the "N steps · time" pill when the message ends. Settings › General › Appearance has a switch ("Show steps while it works", per browser, `zorel.steps.open`, `liveStepsOpen()` in `state.ts`); off, the list starts folded and only the pill shows the current step. It applies from the next reply, and opening or folding the list by hand still works either way. One line per step: icon, the summary (`title`) in `text-fg`, the `detail` (command, path, URL) in `font-mono text-xs text-dim`, both truncated with the full text on hover, duration only from 1 s. Steps saved before `detail` existed carry the whole command in the title and only truncate. The finished message's list (`StoredStep`) works the same for steps saved with a `title`: a quiet ghost-button row (icon, summary, mono detail, chevron) that opens to the whole command and the output ("Show all" past three lines). Steps saved without a `title` (older messages, MCP tools) keep the old layout: the command in a `Code` chip, then the output.
- **Finished steps list (2026-11-05):** the summary reads "Done · N steps · time" (no "Done" when something was refused or failed, or the reply ended with an error, a stop or the loop guard). Each saved step shows its duration at the right in `text-dim` from 1 s (`Step.ms`, absent on MCP and old steps). `thought` and `reply` steps are rows with no chevron and nothing to open (title, engine · model in mono `text-dim`, duration) and count in "N steps". The live status row has a Stop icon button next to the working pill, not inside it, only while that is the one turn running in the chat (Stop interrupts the whole chat).
- **Send now feedback (2026-11-05):** after "Send now" a quiet `role="status"` line (`text-xs text-dim`) above the queue says "Sent to the running reply" or "Stopped the reply and sent" (from `steer`'s `{ joined }`) and clears after 6 s. The queue panel opens with a "N replies ahead" row (`state.pending`) while a turn runs, so waiting does not look like a hang.

## Agent page: "Memory & skills" tab (spec, 2026-11-05)

No static prototype: the app screen is the reference (a hand-written HTML mock drifted from the design system and was removed). Implemented 2026-11-05 in `features/agent-memory.tsx`, `features/used-by.tsx` and `features/skill-agents.ts` (the rules, tested).

**Goal:** control, per agent, what it learns (`Agent.memory`: auto | ask | read), whether it can use Knowledge (`Agent.knowledge`: read | none) and which skills it sees (`Memory.agents`, empty = all).

**Layout:** new tab `memory` between Tools and Activity ("Memory & skills"). The "Knows" section of Activity moves here (work notes row). Three `Section`s, top to bottom: Memory, Knowledge, Skills.

**Components (existing only):** `Tabs`, `Section`, `Segmented` (full width), `Rows`/`ListRow`, `Notice`, `Button`, `Dialog`. New small pieces, built on existing tokens: a skill scope badge (pill, `bg-control text-muted`; "Only X" uses `accent-soft`/`accent-text`; "No agent" uses `danger-soft`/`danger`) and a checkbox agent picker (search from 8 agents, selected on top).

**Memory:** options "Saves on its own" / "Asks first" / "Read only", one help line each. Applies immediately with a `role="status"` "Saving… / Saved" (error: "Not saved. Retry", control reverts). `auto` shows a warning `Notice`: memories shape future answers without review; facts only, up to 20 per chat; a fact that corrects an older one still waits; skills never turn on by themselves. In a multi-agent chat the strictest mode wins: show a neutral `Notice` when another agent in the agent's chats is `read`.
- Chat (`remembered` event): a quiet line "Leo remembered N things" with the texts and an "Undo" ghost button (`memories.update` state `forgotten`). After undo: "Undone", disabled.
- Row "Leo's work notes" with count and link "View in Knowledge" (scope `agent:<id>`).

**Knowledge:** "Reads knowledge" / "No access". Help: with access it looks pages up before answering; without, no pinned pages and no search, read or write. Link "Open Knowledge". Applies immediately like Memory.

**Skills:** groups "Leo's own" (Remove), "Shared" ("Stop using" / "Use it"), "On this computer" (same). Skills limited to other agents are dimmed with "Use it". Each row: name, one-line description (truncated), scope badge. "Stop using" on an all-agents skill writes the other agents explicitly (note under the list). Note: Claude Code and Codex built-in skills can't be limited.
- States: loading (3 skeleton rows, `aria-busy`), empty ("Leo has no skills yet…" + link), error (`role="alert"` Notice, nothing changed, Retry).

**"Used by" (Knowledge skill edit, Settings → Skills):** `Segmented` All agents / Choose agents; Choose shows the picker. Nobody selected: Save disabled with "Pick at least one agent, or use All agents." Removed agents show a "removed" badge and can only be unticked. Archived agents and the Builder are not listed.

**A11y:** all controls keyboard reachable, `aria-pressed` on toggles, status announced politely, badges never the only carrier of meaning (text present), warning uses icon + text, not color alone. Contrast uses existing AA tokens.

**Acceptance:** server enforces everything; UI reflects `agent.memory`, `agent.knowledge`, `skill.agents`; all strings via i18n keys (English copy in the prototype); (`check:ui` and `check:i18n` are no longer scripts).

**Decisions to confirm:** instant save on this tab (rest of the page uses Save); explicit agent list when removing one agent from an all-agents skill.

**As built (2026-11-05), where it differs from the spec above:**
- **Design system extensions (small, general):** `Segmented` takes `fill` (full width, equal options); `Notice` takes `tone="neutral"` (quiet icon, `role="status"`, for information, not an alert); new `CheckList` in `src/ui` (React Aria checkbox group; ticked rows on `accent-faint`, as `ChoiceCards`). No new tokens.
- **Scope badge:** the existing `Badge` (neutral "All agents", accent "Only X" / "X +n" with the full list in `title`, danger "No agent"), not a new pill.
- **Rows:** skills are `SettingRow`s in `Rows` groups (own, shared, on this computer). Machine skills show only the ones turned on; turning them on stays in Settings → Skills.
- **"Stop using":** reads `GET /api/agents` at the click and writes the other active agents; ids of archived or removed agents are never written (the server refuses them). When nobody else would be left (an empty list means everyone) the button becomes "Edit" with a line saying so.
- **"Used by" field:** `UsedBy` + `useUsedBy`. Save stays disabled while a removed or archived agent is still ticked, or in "Choose" with nobody ticked. Ticked agents sort to the top as the field opened (rows don't jump while ticking). In Knowledge it is in the skill's edit form (not for an agent's own skills); in Settings → Skills a "Used by" button on a turned-on skill opens it in a dialog.
- **Shared-chat notice:** from the agents of the agent's chats (active ones): another `read` agent, or, when this agent is `auto`, another `ask` agent. The rule is the server's (`learningOf`); the screen only explains it.
- **`remembered` event:** a chat line "Remembered N things", the texts as plain text and one Undo for all of them (state `forgotten`, restorable in Knowledge). The event carries no agent, so the line has no name.
- **Activity tab:** now just usage, routines and versions; the "Knows" section moved to Memory & skills (work notes row).

## Knowledge fixes (2026-11-05)

- **Show filter:** "Active" lists active items only; pending ones live under "To review · N" (and in Needs you). The scope select also filters Pages, built from the pages' own scopes.
- **Edit collisions:** saving a memory with the words of another memory of the same scope is refused by the server (409); the form stays open with a `role="alert"` line in danger ("Another memory here already says this. Change the words, or forget one of them."), and any other failure says "Couldn't save. Try again."
- **Page file:** under a page's scope and age, its file in mono `dim` ("knowledge/projects/zorel/Deploy.md", truncated; the tooltip says it can be edited in any editor and the changes come back).

## Memory, Pages and Skills (2026-11-05: Knowledge split in three)

The old Knowledge place became **Memory** (`Brain`) and **Skills** (`Layers`; its proposals are counted in Needs you). Memory's header switch shows it three ways (2026-11-06): **Facts** (the list), **Map** and **Pages** (Markdown pages agents read and write; its own route `#/pages`, so links to a page still work, with Memory's title and switch, and Memory current in the sidebar). Old `#/knowledge/...` links land where the item lives now; `#/settings/skills` opens Skills › On this computer.

- **Memory** (`features/memory.tsx`): a reading column of groups. Tabs: All · About you · each project or agent with memories (face or folder, count) · Forgotten. A strip in `accent-faint` with an `accent-line` border when something waits ("3 waiting for you · 2 new, 1 to confirm", Review). In All and About you, a dashed field "Teach the agents something about you…" (Enter keeps it). In All, one group per owner with "· seen by every agent / only by Leo / by the agents working in Zorel". Each memory: the sentence, then in `dim` who ("Learned", "Leo kept this", "You wrote this"), "in <chat>" (a link) and the age (full date on hover); a correction shows its diff. Actions on the right: pin (Always in context), Edit (in place: Enter saves, Esc cancels), Move ▾ (About you, each project, each teammate's notes), Forget; a pending one: Keep, Edit, Move, Discard; Forgotten: Restore and Delete for good (confirmed). **Review** (`#/memory/review`): "New" and "Still true?" (active, not confirmed in 60 days: Still true / Edit / Forget). A collision on edit or move says so in danger under the row.
- **Pages** (`PagesView` in `features/pages.tsx`): the list (pinned first, scope filter, search) and the page reader on the right, as before.
- **Skills** (`features/skills.tsx`): tabs "Zorel's skills · N" (the list in three groups: proposals waiting in accent, In use, Archived; the reader with its diff and versions on the right; New skill) and "On this computer · N in use" (the models' own skills switch, then the SKILL.md files by source with search, All/In use, Used by and the Use switch). Settings no longer has a Skills tab.
- **Agent › Memory & skills (2026-11-05):** under Memory, a "Where it goes" group: About you (every agent), its project (only for an agent of a project; a global one works in many) and its own notes, each a `ListRow` with its face or mark, who sees it and the count, opening Memory on that tab. Pages is a three-way segmented control (No access / Reads / Reads and writes) with one help line each.
- **Memory note in the chat (2026-11-05):** what was kept from a chat shows in its timeline at the moment it was kept, built from the memory itself (`chatId`, `agentId`), so a reload keeps it: one row in a `surface` card with a subtle border, `Brain`, "Leo kept: …" / "Leo wants to keep: …" / "Learned: …" / "Proposed: …" (lead in muted, the sentence in secondary, two lines at most), the owner as a small pill (face or mark), then Keep (pending, blue), Move ▾ and Undo (or Discard). Undo forgets it; it leaves the timeline.
- **Learning (2026-11-05):** the agent's Memory section is one `SettingRow` switch "Learns from its chats" (its hint says what happens to new memories under the current setting), a neutral notice when a teammate in its chats doesn't learn, and a ghost link to Memory. The approval itself is one select in Memory's header ("Wait for my review" / "Save with Undo", the tooltip says corrections and skills always wait).
- **Agenda, same time (2026-12-29):** meetings that overlap share the day's width side by side, up to three columns; from four on, two stay and a narrow "+N" opens the others. A narrow block says its title and start only, a short one only its title.
- **Board from afar (2026-12-29):** strokes shrink with the zoom down to 0.6px and arrow heads to 2.5px; text is real down to 2.5px on screen (3.5px with over 800 elements in view), then one thin line per line of text. Below 60% a frame's title loses its pill and shrinks to the free room above the frame: it never covers another frame.
- **Memory › Map (2026-11-05):** a List / Map segmented control in Memory's header. The map fills the screen under the owner tabs: points coloured by kind from the agents' identity palette (project in accent text, agent violet, concept teal, subject ochre; never a state colour), sized by links, names under them; links as hairlines, lit and named on hover; a dotted ground drawn on the canvas; type chips at the top left, zoom (Minus, Maximize2, Plus) at the bottom right, "N points · N links" at the bottom left. A point opens a 384px panel: kind (in its colour), name, "What it knows" (the facts in a Rows card, each with where it came from), "Open in the list", and "Linked to · N" (each a row with its dot and relation).
- **Settings › General › Memory and routing (2026-11-05):** "Memory model" and "Routing model" (`BackgroundModel`: automatic, with "Choose a model"; once chosen, the model picker and "Use automatic") and "New memories" (the same review / Undo select as Memory's header).
- **Memory › Map bridges (2026-11-05):** a bridge to another project's point is a dashed accent line; that point is hollow (stroke, no fill) with its project under its name. The point panel lists it in "Linked to" with the project on the right, offers "Disconnect {name}" and "Connect to another project" (Menu, points sharing a word first, then by weight).
- **Channels and tasks (2026-11-25, Doop page "Canais e tarefas (027)"):** "conversa" becomes "canal" in the UI. A new channel asks "Quem participa?" ("Só eu" / "Adicionar membros") only on a team server; on one computer it is private and the question is gone. A person is drawn with initials (`who-p`), never with an agent face, so people and agents never read alike. Another person's approval shows read-only with "só {nome} decide"; a busy agent's queued request says whose request it waits behind. Tasks get "Sua vez" (accent dot) and the tabs Hoje / Todas / Agendados; connector suggestions sit under "Com base na sua atividade" with Ocultar / Iniciar and "só você vê". Connectors show "Suas contas": each person connects their own account. Lists and a Quadro (kanban) on the desktop; members are picked by checking a list of the team (PersonPickRow), never Tirar/Adicionar buttons; a connected account shows its e-mail instead of "Conectado como você". Mobile: Tarefas is a place in the floating menu (list only), "Recentes" becomes Canais, and a push that says only "Precisa de você" or "Sua vez".
- **Turn trace (2026-11-26, spec 035, Doop frames "Premium · Chat · Rastreamento", "… · Estados", "Mobile · Rastreamento", "… · Detalhe"):** a `TraceChip` under each agent reply replaces the "N etapas · 12 s" fold head; when the reply was part of a round it counts the whole round ("3 agentes · 12 etapas · 1 min 4 s"). States: live (blue dot, time ticking), failed (red dot, "1 erro"), estimated ("~27 s": the engine can't split its model calls), stopped by you (grey, never red). A pass shows no bubble, only "{Nome} não tinha nada a acrescentar". The desktop trace is an overlay: totals (`TraceStat` ×6), one time axis, a group per agent turn (`TraceAgentHead`: face, name, why it is there — you called, asked by, picked by the router, "Líder (o roteador não decidiu)", wrap-up) with `TraceRow`s (model call = speech-bubble icon, never an AI glyph; tool; wait = striped amber; failed = red; switch; pass), the slowest bar tagged "Mais lento", and a 300px detail panel. Mobile is a sheet with the same groups as a list (`MTraceRow`, a thin bar under each row on the shared axis; totals scroll sideways) and a pushed detail page. No replay control. `ContinueCard` marks where agents stopped handing work on: the reason, who waits in the second line, a "Continuar" button that sends "@a @b continuem" at once; done / someone else continued / sending / failed / nobody waiting states.
