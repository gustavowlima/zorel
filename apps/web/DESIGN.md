---
name: Zorel
description: An AI agent workspace. Dark, premium, calm.
# A copy of the main values. The source is packages/ui/src/tokens.css.
colors:
  frame: "#08080a"
  canvas: "#0f0f11"
  surface: "#19191c"
  raised: "#232327"
  float: "#202024"
  dialog: "#1c1c1f"
  border: "rgb(255 255 255 / 8%)"
  border-strong: "rgb(255 255 255 / 14%)"
  text: "#ededf0"
  text-muted: "#a2a2aa"
  primary: "#ededf0"
  past: "#b9b9c6"
  now: "#ff7a59"
  next: "#a78bfa"
  accent: "rgba(39, 103, 217, 1)"
  accent-text: "#8fb9ff"
  success: "rgba(90, 200, 144, 1)"
  warning: "rgba(233, 168, 76, 1)"
  danger: "#ff7f8a"
typography:
  headline: { fontFamily: "Geist", fontSize: "28px", lineHeight: "34px", fontWeight: 600 }
  title: { fontFamily: "Geist", fontSize: "18px", lineHeight: "25px", fontWeight: 600 }
  lead: { fontFamily: "Geist", fontSize: "16px", lineHeight: "24px", fontWeight: 600 }
  body: { fontFamily: "Geist", fontSize: "15px", lineHeight: "22px", fontWeight: 400 }
  small: { fontFamily: "Geist", fontSize: "13px", lineHeight: "18px", fontWeight: 400 }
  label: { fontFamily: "Geist", fontSize: "12px", lineHeight: "16px", fontWeight: 500 }
  code: { fontFamily: "Geist Mono", fontSize: "13px" }
rounded: { tag: "6px", control: "10px", card: "16px", sheet: "20px", dialog: "20px" }
spacing: { control-sm: "30px", control: "36px", control-lg: "44px", row: "68px", page-pad: "32px", section: "48px" }
---

# Zorel design guide

Read this before any visual change. It describes what the code does today.
If the code and this file disagree, check the code and fix this file.

## 1. How it should feel

- Premium but calm. Subtle and well organised. Never flashy.
- Keep all the content, and give it room. A new look never removes a feature or a fact.
- What does not fit moves behind a "⋯" menu, a detail line or a section further down.
- One thing leads each screen: the title, then the main lists, then the side information.
- Pictures first: agree on a new look with a picture before building it.
- For people and small teams who spend hours directing agents, on any kind of work.
  Not only developers: write for someone who does not know the engine (see `PRODUCT.md`).

## 2. Tokens

`packages/ui/src/tokens.css` is the source. Use token classes (`bg-surface`, `text-fg-muted`,
`rounded-card`, `h-(--control-h)`). No raw colours or new sizes in screens.

**Surfaces**: `frame` (black, the rail and lists), `canvas` (the page, near black), `surface` (cards: a step lighter, with a
hairline), `raised` (the composer, your messages, the row that leads: lighter again), `float` and `dialog` (lighter than the page, with a deep shadow).
The page is always darker than what sits on it.
Near-neutral greys.

**Inks**: `text-fg` and `text-fg-muted`. `fg-secondary` and `fg-dim` are for small details.

**Colour means something:**
- **Amber** (`warning`): it waits for the person. Also limits running out and other warnings.
- **Ink** (`primary`): the one main action of a view and what is switched on (a switch, a tick). One solid light button
  (dark in the light theme); the rest `secondary`. Actions have no colour, so colour is left for time and state.
- **Time**, Zorel's mark: **silver** (`past`) has happened, **coral** (`now`) is now, **violet** (`next`) is ahead. The line under the open tab,
  the caret and the current hour are coral; what is coming on Home's day and Usage's forecast is violet. Thin lines and dots,
  never text, an action or a state.
- **Blue** (`accent`): links, unread, a pressed tool, a selection in an editor, and the brand (logo, sign-in poster).
- **Green** (`success`): the step happening now.
- **Red** (`danger`): failure, and actions that destroy (soft red button, red menu row).
- **Artifact kinds**: `--kind-document|sheet|board|table|image|pdf|folder|file`, set by `data-kind`.
  On the kind's icon or as a faint tint behind a preview. Never on an action. The word comes with it.
- **Agents**: twelve hues (`--color-agent-1..12`), on faces and on things about that one agent.
- Charts use `--color-series-1..7`.

A diff's added and removed lines keep green and red. Some older places still use green for "done":
do not copy them into new work.

Settings › Appearance lets the person pick another action colour. White must read on it.

**Dark only.** The exception: the public account pages follow the system's light scheme (`auth-theme.css`).

**Type**: Geist (`font-sans`) and Geist Mono (`font-mono`), served by the app (`fonts.css`).
Weights 400, 500, 600. Tabular figures.

| Token | Size / line | Use |
|---|---|---|
| `headline` | 28 / 34 | a place's title |
| `title` | 18 / 25 | section and dialog titles |
| `lead` | 16 / 24 | side column titles |
| `body` | 15 / 22 | text, row titles |
| `small` | 13 / 18 | secondary lines, muted |
| `label` | 12 / 16 | tiny labels only |

On a phone the body follows the system's text size (16 to 22px) and the other sizes scale with it.

**Radii**: `tag` 6 · `control` / `item` / `row` 8 · `card` / `block` / `menu` / `tile` 12 ·
`dialog` / `panel` 16 (the main sheet uses `panel`) · `bubble` 16.

**Heights**: controls 36 (`sm` 30, `xs` 26, `lg` 44); touch 44 (40, 32, 48).
List row 68. Menu row 30 (44 on touch). Bar of a place 104. Bar of an inner page 56.

**Spacing**: 4px grid. 48px between sections, 16px from a section title to its card,
40 to 80px between columns, 32px page side space (16 on a phone).

**No focus rings** (owner's decision): `:focus-visible { outline: none }` in `styles.css`.
Focus shows as the hover wash, or a field's brighter edge. Keyboard use still has to work.

## 3. Layout

`shell/frame.tsx`: rail, optional column, one rounded sheet on the black frame.

- **Rail** (52px, icons only): mark, search, the places, "More"; at the foot, notifications
  (amber dot) and the workspace switcher. Names show beside an icon on hover and focus.
  Places reorder by drag. "More" holds the hidden places, Usage, Settings, pause.
- **Column** (248px): Projects (each opens to its chats) and Channels, beside Chats and Projects.
  Pressing the open place's icon again, or `Mod+.`, folds it. Folded by itself below 900px.
  It also folds while the browser is open beside a chat.
  A screen with its own menu puts it here with `SideColumn` (Settings).
- **Sheet**: the screen's `TopBar` over its scroll. A place has a 28px title in the 104px bar.
  A step inside a place has `back` or `crumbs` and a 56px bar. Never add a second `h1`.
- **Page controls live in the top bar**: tabs, filters and actions, the main action last.
  A page inside a screen sends them there with `PageControls`.
- **Widths**: `<Page>` is a centred column, 1104px of content. `<Page wide>` fills the sheet
  (calendar, board, map, editors); its `TopBar` takes `wide` too.
  Conversation column 848px. Settings 744px (wide sections 1064px).
  Home is 660 + 320px in two columns, one column when narrow.

**Phone** (`phone:`, up to 760px; `touch:` is a coarse pointer):
- Bottom tabs: Home, Chats, Tasks, Agents, More. Chats and More are pages of their own.
- A step inside a place (a chat, an agent, a document) has no tabs, only the way back.
- One column, same content and order. Side content goes under the main one. Cards of rows lose the box
  in Tasks and Notifications.
- Side panels cover the screen. Tabs that do not fit scroll and fade at the edge.
- Targets at least 44px. No sideways scroll of the page at 360px.
- Keep clear of the notch and home bar (`pad-safe`). The tabs hide while the keyboard is up.
- A new screen slides in from the right and Back slides it away. Back keeps the scroll position.

## 4. Components and patterns

Use `@zorel/ui` (React Aria underneath). Do not build a second kit.

**Lists in cards**: `bg-surface`, `rounded-card`, one border, hairlines between rows,
rows of about 68px with 20px at the sides. Never a card inside a card.
`SettingsCard`, `SettingsGroup`, `Section`, `SettingLink`, `Card`.
The row that leads what waits for you has a thin amber edge.

**Side column**: no boxes. A 16px semibold title, then plain rows.

**Buttons** (`Button`): `primary` (one per view), `secondary` (default), `ghost`, `danger`, `link`.
Press shrinks to 0.98; hover never moves it. The solid one has a light top edge, the filled ones a hairline. Icon-only buttons use `IconButton`, which requires a label.

**Tabs** (`Tabs`, `Segmented role="tabs"`) change what the page shows: words, with the coral line sliding under the open one. One row
of tabs per screen. **`Segmented`** chooses a value or filters: words, with the chosen one on a raised pill (a tray behind them in the light theme only).
**`Chart` with `forecast`** (Usage's total): silver behind, hatched below, coral up to today, then a dashed violet line in its band.
**Written text** (`.mem-prose`: documents, notes, memory pages) has one set of rules in `packages/ui/src/components.css`, in `em`, so it follows the
size around it. Tables, in text or as data, have a line between rows and none between columns; the first column is the name, in ink.
**`StepSlider`** sets a level (the model's effort): a thin rail, a round knob, every level's name under its stop.

**Corners**: 10px on controls (8px at 30px or smaller), 14px on menus, 16px on cards, 20px on dialogs. A corner inside another is the outer minus the gap.

**Selects and menus**: `Select` variants `field`, `filter`, `toolbar`; options take a hint and a face.
A menu is grey at rest: only the row under the pointer and the chosen one are in full ink, shortcuts are dim, and one highlight glides
from row to row. `Menu` and `ContextMenu` share entries; destructive rows go last.

**Dialogs**: sizes 420, 520, 640px; 18px title; a footer band with Cancel first and the action last,
all filled. A change that cannot be undone asks first (`ConfirmDialog`), never `window.confirm`.

**Search**: `useScreenSearch` puts an icon in the bar (`Mod+F`) that opens `SearchBar` floating at the top
right, without moving the content. Artifacts on desktop and the Settings column use a `SearchField`.

**Empty states**: `EmptyState` with a `scene`, a title, one hint, one way out.
Loading an artifact is one centred ring (`CenterSpinner`), not a skeleton.

**The mark** (`BrandMark`, `public/brand/logo.svg`) is an agent's face in a speech bubble with the team behind it, 28px in the bars.
Under 20px use `favicon.svg`, with larger eyes. Its colours are its own, not tokens. No honeycomb or hexagons anywhere.

**Sign-in pages** have no card and no mascots. A blue poster (`Day`) shows a day of work rising through a coral "now" line with the real
time: two lanes of tasks (one on a phone); planned ones are outlines below it, done ones are filled above it, and signing in takes the line to the bottom. It sits beside the
form from 960px and above it on a phone, holds still under the pointer and with reduced motion, and its tasks are fixed examples.
The light theme is white with ink text: no pastel, no grey slabs, no glow.
Never show the account's own agents or tasks there: nothing of it is public. Whoever signed in before is greeted and asked only for the password.

**Agent faces** (`AgentFace`, `face.ts`): a rounded square tinted with the agent's hue and two eyes.
The eye shape (bars, round, arches, squares, dashes) comes from the name, so pass `name`.
Idle is still; `working` looks aside and blinks. Common sizes 16, 20, 28, 32.
People are circles with initials (`PersonAvatar`), so people and agents never look alike.

**Conversation** (`screens/chat`):
- Your message is a bubble on the right. A reply is face, name, then text, with no bubble.
- The work is folded inside the reply: one line ("Worked for 2 min", or what it does now).
  Opened, it is a thread beside a thin line: short remarks and actions.
  Each action shows its result at the right and opens to the command and output.
  A pulsing green dot marks the current step.
- A request that waits is a card with a thin amber ring inside the reply: Allow (blue), Deny,
  Always allow. Once answered it is one quiet line. Questions use the same frame.
- Text of a live reply is revealed over a few frames (at once with reduced motion).
- Row actions (copy, info) show on hover or focus.
- **Composer**: one raised box: attach, text, tools, Stop, Send. On Home it has two layers: what you say, and a darker
  strip under it with who does it, the project and the model.
- **List icons** that are not a face sit on a small neutral tile (`iconTileStyles`), in the artifact kind's colour when there is one.
  Enter sends and Shift+Enter breaks the line; on touch Enter only breaks.
  `@`, `$`, `/` open a list above (arrows, Enter or Tab, Esc). `Mod+U` attaches.
  The context meter turns amber at 80%. What is sent during a turn waits in a queue tray.

**Chat header**: title, project, a plan line that opens the steps, then people, search, "⋯", panel.

**Side panel**: an inset card; tabs Steps, Results, Files, Changes, Browser, Terminal as words,
the rest behind "⋯" (fewer words when narrow). Default 460px, minimum 360; its left edge drags and
takes arrow keys. Right-click pins a tab to the chat's header. The browser opens wider
(55% of the room) and remembers its own width.

**Settings rows** (`SettingRow`, `SettingLink`): title and muted hint left, one control right,
inside a `SettingsGroup`. The menu lives in the side column, with its own search.

**Artifacts**: the last changed one leads, then folders, then the rest as cards or rows.
A card is a preview on a faint tint of its kind, then kind icon, title, "kind · when", who made it.
Files can be dropped on the list; items can be dragged onto folders.
`Cmd`/`Ctrl` click opens an item beside the list.

**Open artifact**: a 56px header over the editor; chat, comments and history are inset cards beside it,
and overlay the editor when there is no room.

**Tasks**: groups of rows (face, title, "who · where · state"), one button for what moves it, "⋯" and
right-click for the rest. A task opens in a drawer beside the list. There is also a board view. `N` makes one.

**Agenda**: day, week, month; wide. Overlapping events sit side by side; from four on,
two stay and a narrow "+N" lists the others.

**Routines**: a list or a week; the week is wide. **Memory**: Facts, Map, Pages in one segmented control.
**Agents**: tabs, cards grouped by what they need, an inspector beside the list (a page on a phone).
**Usage**: the range's total on one quiet line over the chart, then agents and accounts in rows.
No giant numbers.

**First run**: the sign-in's two halves. One question per screen, in this order: name, what to hand off, the agent, how much
it does alone, an AI for it (last, because it is the only step with work in it). Skip and the progress on top; Back beside the main button.
One question and few words per screen, options without boxes.
The poster (`Stage`) answers as the person does: it greets them while they type, lists what the agent will do, shows which actions it
takes alone at the chosen level (`RULES`, true to the engine's policy) and fills in once an AI is connected. Whatever it shows is also in
the step. It is the only motion allowed past 300ms.

## 5. Behaviour

- **Keyboard**: `Mod+K` search, `Mod+N` home (new chat), `Mod+,` settings, `Mod+.` column,
  `Mod+Enter` sends longer forms (new task, new routine). The registry is `shell/shortcuts.ts`; keycaps come from it, never typed.
- The rail and the lists are trees: one Tab stop, arrows, type to find.
- **Drag to reorder**: the row follows the pointer, the others make room, an outline marks the place.
  Escape cancels. `Alt` + arrow moves one step. No drag by touch.
- **Lists in the column**: waiting first, then working. Five per group, then "Show more".
  Pin and Hide are in the row's menu; what is open or waits for you always shows.
  A row's menu appears on hover or focus, and on right-click.
- **Motion**: 120ms press and hover, 180ms enter and leave. Animate transform and opacity.
  Respect the system's reduced motion and Settings' "animations off". Endless motion pauses
  when the window is in the background. Screens cross-fade.
- **Cursor**: it is a desktop app: the arrow everywhere; the hand only on links that leave the app.
- **Scrollbars**: one thin rule in `styles.css`; brighter under the pointer. Hiding one is local.
- **Links**: the default link colour is `accent-text`. In headers and side columns,
  "see all" actions are quiet muted words.
- **Board from afar**: lines stop shrinking at 0.6px, arrow heads at 2.5px. Very small text becomes
  a line per line of text. Below 60% a frame title loses its pill and never covers a neighbour.
  Pinch or `Mod` + wheel zooms; Escape cancels a drag.
- **Text**: every string in English and pt-BR (`defineMessages` or the i18n catalogs).
  Short, plain words. No uppercase labels, no em dashes. User content is never translated.
- **Accessibility**: a label on every control, state never by colour alone (add a word or an
  accessible name), full keyboard use.

## 6. Do and don't

Do:
- Reuse `@zorel/ui` and tokens. Compose classes with `cx`, never template strings.
- Separate by tone and space before adding a line.
- Give every pressable thing a hover and a press state.
- Check at 1440, 1100, 390 and 360px wide.

Don't:
- No gradients as decoration, glows, decorative icons, big numbers or coloured count badges.
- No second main button. No card inside a card. No repeated information on a screen.
- No focus rings, no light theme in the app, no AI sparkle icon.
- No shadows on cards or rows. Shadows are for what floats (menus, dialogs, toasts, paper previews).
- No icons from outside `@zorel/icons`.
- Do not copy code or CSS from projects with a non-commercial licence.

## 7. Keeping it true

- Change a value in `tokens.css`, then this file (including the block at the top).
- Run `bun packages/ui/scripts/native-tokens.ts` to regenerate `native-tokens.ts` for the phone app;
  `--check` fails when it is stale. Run it by hand: CI does not.
- `bun test packages/ui` checks a few key tokens (`tokens.test.ts`). Nothing else enforces these rules,
  so look at the real screens.
- Decisions and their reasons: `.agent/memory/design-system.md`; its log is
  `.agent/memory/changelog/design-system.md`. What users notice goes in the root `CHANGELOG.md`.
