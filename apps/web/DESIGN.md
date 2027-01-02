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
spacing: { control-sm: "30px", control: "36px", control-lg: "44px", row: "56px", page-pad: "20px", section: "32px" }
---

# Zorel design guide

Read this before any visual change. It describes what the code does today.
If the code and this file disagree, check the code and fix this file.

## 1. How it should feel

- Premium but calm. Subtle and well organised. Never flashy.
- Keep all the content, and give it room. A new look never removes a feature or a fact.
- What does not fit moves behind a "⋯" menu, a detail line or a section further down.
- **It is a desktop app, never a website.** A screen is a window with fixed regions (bar, content, side panel), not a page:
  no large page title, no paragraph that explains the screen.
- One thing leads each screen: the main lists, then the side information.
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
- **Green** (`success`): it is working, or it went well: the step happening now, a done step, a connected account.
- **Red** (`danger`): failure, a menu's last row, and the button of the dialog that confirms. The same button repeated in every row stays quiet.
- **Artifact kinds**: `--kind-document|sheet|board|image|pdf|folder|file`, set by `data-kind`.
  On the kind's icon or as a faint tint behind a preview. Never on an action. The word comes with it.
- **Agents**: twelve hues (`--color-agent-1..12`), on faces and on things about that one agent.
- Charts use `--color-series-1..7`.

A diff's added and removed lines keep green and red.

Settings › Appearance lets the person pick another action colour. White must read on it.

**Dark only.** The exception: the public account pages follow the system's light scheme (`auth-theme.css`).

**Type**: Geist (`font-sans`) and Geist Mono (`font-mono`), served by the app (`fonts.css`).
Weights 400, 500, 600. Tabular figures.

| Token | Size / line | Use |
|---|---|---|
| `headline` | 28 / 34 | a phone's place title, sign-in, first run |
| `metric` | 18 / 25 | the one number or question of a view |
| `title` | 16 / 22 | dialog titles (20 on a phone, for its sections too) |
| `lead` | 15 / 22 | the bar's title (600), the message box, what a side panel is about; a conversation and a note are read at this size |
| `body` | 14 / 20 | names, row titles, fields, tabs, buttons |
| `body-sm`, `small` | 13 / 18 | everything beside them: group titles (600), small buttons, switches, menus, popovers, second lines |

These are the sizes at a desk (`apps/web/src/styles.css` sets them over the tokens; a phone, the sign-in and the first run keep the larger ones). Never write a size in px.
| `small` | 13 / 18 | secondary lines, muted |
| `label` | 12 / 16 | tiny labels only |

On a phone the body follows the system's text size (16 to 22px) and the other sizes scale with it.

**Radii**: `tag` 6 · `control` / `item` / `row` 8 · `card` / `block` / `menu` / `tile` 12 ·
`dialog` / `panel` 16 (the main sheet uses `panel`) · `bubble` 16.

**Heights**: controls 36 (`sm` 30, `xs` 26, `lg` 44); touch 44 (40, 32, 48).
List row 56 (68 on a phone). Group strip 36. Menu row 34 (44 on touch). The app's header 44 and the screen's bar 44.
Controls have three heights: 32 in forms and dialogs, 28 in bars and rows, 24 inside a row (44 on touch).

**Spacing**: 4px grid. 32px between sections of a form, 12px from a section title to its card,
20px at the sides of every screen (16 on a phone): the bar's title, the group titles and the rows start on that one edge.

**No focus rings** (owner's decision): `:focus-visible { outline: none }` in `styles.css`.
Focus shows as the hover wash, or a field's brighter edge. Keyboard use still has to work.

## 3. Layout

`shell/frame.tsx`: rail, optional column, one rounded sheet on the black frame.

- **Rail** (52px, icons only): mark, search, the places, "More"; at the foot, notifications
  (amber dot) and the workspace switcher. Names show beside an icon on hover and focus.
  Places reorder by drag. "More" holds the hidden places, Usage, Settings, pause.
- **Column** (248px): Projects (each opens to its chats) and Channels, beside Chats and Projects.
  Pressing the open place's icon again, or `Mod+.`, folds it. Folded by itself below 900px.
  A screen with its own menu puts it here with `SideColumn` (Settings, Customer chats).
- **The header** (`shell/app-header.tsx`): one bar across the top of the window, the same on every screen: the mark, the column's button, back and forward;
  the search in the middle; notices and where you work at the end. The rail under it has only places. A screen never adds to the header.
- **The bar** (`TopBar`): one 44px bar on every screen, under the header, from edge to edge, with a hairline under it. It never scrolls.
  In this order: where you are (a title, or `crumbs` for a step inside a place), the tabs beside it with their coral line on the
  bar's edge, then at the end filters, view, search and the main action. Never add a second `h1`.
  A page inside a screen sends its controls there with `PageControls`.
- **Tabs or a switch.** Tabs (`Segmented role="tabs"`, a coral line, beside the title) change what you see. A switch (`Segmented`, one tray with a raised part,
  at the end of the bar) changes how you see the same thing: List / Board, Week / List, Day / Week / Month. In words, never icons alone. A state ("not saved") is
  small text beside the title, never between buttons.
- **A calendar** (Agenda, Routines) fills the window: `PeriodNav` beside the title, `FOOT` under the grid with what the colours mean and what it shows.
- **The content** (`Page`) fills the window. `list`: a centred 848px column of cards, one per group.
  `form`: something to fill in, in a 744px column. The conversation is 848px, Settings 744px (wide sections 1064px), Home 720px.
- **The side panel** (`SidePanel`, `SideGroup`, `sideRowStyles`): what the thing is and who takes part, on the right, docked to the bar and
  the window's edge with a hairline and its own scroll. The same in a project, an agent, a conversation and Home. Groups parted by hairlines:
  a small muted title, its count, one quiet action at the end; rows of 36px with a 24px face, the name, and what it is at the end.

**Phone** (`phone:`, up to 760px; `touch:` is a coarse pointer):
- Bottom tabs: Home, Chats, Tasks, Agents, More. Chats and More are pages of their own.
- A step inside a place (a chat, an agent, a document) has no tabs, only the way back.
- One column, same content and order. Side content goes under the main one. Cards of rows lose the box
  in Tasks and Notifications.
- Side panels cover the screen. Tabs that do not fit scroll and fade at the edge.
- Targets at least 44px. No sideways scroll of the page at 360px.
- Keep clear of the notch and home bar (`pad-safe`). The tabs hide while the keyboard is up.
- A chat gives the screen to the conversation: a header of one short bar (the open request is its count, beside the search), and a message box of one line. Who answers and the model show while the box is in use. The
  thread fades under the header and over the box.
- What is missing before anyone can answer (`SetupNotice`) is a line inside the message box, on every size, never a card of its own.
- A new screen slides in from the right and Back slides it away. Back keeps the scroll position.

## 4. Components and patterns

Use `@zorel/ui` (React Aria underneath). Do not build a second kit.

**Lists** (`ListGroup` with `listRowsStyles`, in `<Page list>`): a group is a card with a 40px head (title, count, a few words, one action) that
stays in view while its rows scroll; the rows are parted by inset hairlines. Tasks, Agents, Projects, Memory, Routines. `flat` inside a panel.
On a phone the strip is a title and the rows sit on the page or on a card.

**Notifications** are a 460px panel under the bell, over the screen you are on, with a button to their page: the same list in an
848px column. `data-narrow` with the `narrow:` variant lays rows out as on a phone inside a narrow panel.

**Sidebar lists**: quiet titles; the row says what it is: a folder (open or closed) for a project, `#` for a channel, one step in when it
is inside a project. Agents at work show as faces under the channel's name. A row's actions take no room until the pointer is on it.

**Task board**: filled lanes with an icon, a title and a count. A card is its state's mark, the title, the channel, then who has it and, at the end,
its checks and its state or age. Only the mark and the state have colour. A task opens in a dialog over Tasks: its work at the left, its facts
and actions at the right (in a chat it stays in the side panel; on a phone it covers the screen).

**Cards** hold a group of rows, a form's settings or an object (an artifact, a request, Home's lists): `bg-surface`, `rounded-card`,
one border, hairlines between rows, 20px at the sides. Never a card inside a card.
`SettingsCard`, `SettingsGroup`, `Section`, `SettingLink`, `Card`.
The row that leads what waits for you has a thin amber edge.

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

**The message box** (`MessageBox`) is the same on Home and in a conversation: what you say on top, and under it who answers, where and with which model.
The microphone (`Dictate`) sits beside Send; while it listens, discard, the level, the time and a check take their place, in ink, never red.

**Choosing an agent** uses `agentOptions` (`components/agent-options.tsx`) in a `Select`: face, name, role, the same everywhere.

**Dialogs**: `Field`, `SelectField` and `CheckList` carry the label and the hint; a choice with one option does not show. Sizes 420, 520, 640px; 18px title; a footer band with Cancel first and the action last,
all filled. The X is only for a dialog with nothing to decide. Two or three ways to do it are a `Segmented` with one line under it saying what the chosen one means. A change that cannot be undone asks first (`ConfirmDialog`), never `window.confirm`.

**Several people or agents** are picked in a `CheckList`. **What to hand over** (an invite, a device's code) is `CodeDialog`: one line per thing, each with its own Copy, the best one first.
**Editor bars**: the header has undo, redo and find, in the same place for documents, sheets and boards; the dock below has only the tools that edit, each one once, with everything that adds something under one **Insert** menu. On a phone undo and redo lead the dock. One icon, one meaning: the agent's face asks the agent, a bubble is a comment.
**Dropdown cells** in a sheet: a full-width pill (`PILL_LOOK`) with the arrow inside. Its colour is the rule's or the cell's fill, else the option's place in the list; the cell stays plain.
**Colours**: one `ColorPicker` for documents, sheets, boards and tags: the swatches, the ones in use, then any colour. `ColorPick` with `Swatch` where only the app's hues apply
(a project's folder, an agent). A choice shows at once and is saved behind it.
**Drag and drop** uses `drag.ts`: what is dragged leaves a small chip under the pointer, the place that takes it lights up. "Move to…" opens the folder tree for whoever does not drag.
**Catalogs** (agents, connectors) share `components/catalog.tsx`: a search, kinds as chips, tiles with a logo or a face, one line and one action; pressing a tile opens its page.

**A voice message** is a player (`screens/desk/voice.tsx`): a round play, the wave to move in, the length. What can be done with it is a quiet text under it, never a solid button, and its transcript is folded there.

**Search**: `useScreenSearch` puts an icon in the bar (`Mod+F`) that opens `SearchBar` floating at the top
right, without moving the content. The app's search (`Mod+K`) narrows by kind with chips. Artifacts on desktop and the Settings column use a `SearchField`.

**Empty states**: `EmptyState` with a `scene`, a title, one hint, one way out, only for a page that is empty as a whole. One empty section is an `EmptyRow`.
While the sidebar's lists load they show their shape (a skeleton), then all of them at once.
**Out of reach**: while the server restarts or the network is gone, a screen keeps what it already showed (`state/resource.ts`) and reads again; it never empties.
Loading an artifact is one centred ring (`CenterSpinner`), not a skeleton.

**The mark** (`BrandMark`, `public/brand/logo.svg`) is an agent's face in a speech bubble with the team behind it, 28px in the bars.
Under 20px use `favicon.svg`, with larger eyes. Its colours are its own, not tokens. No honeycomb or hexagons anywhere.
The opening page (`index.html`, `public/startup.css`) moves from its first frame: the team steps out, the agent looks around, a silver line with a coral head passes. Still with reduced motion.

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
- Your message is a bubble on the right. A reply has the face, the name and the time on one line, then the text under them at the full width, with no bubble.
- The work is folded inside the reply: one line ("Worked for 2 min", or what it does now).
  Opened, it is a thread beside a thin line: short remarks and actions.
  On the line, each action has its mark: a check, a red cross, a pause, a clock when it waits, a pulsing green dot for the current one.
  Beside it, what was done in words (`model/step-names.ts`, never a tool's id) and on what, in mono; at the right the result and the time.
  It opens to the command and output.
- **A request in parts** (`rows/work-card.tsx`): a card up to 520px. Closed: title, how many are ready, a bar with a piece per part, who is
  working, the time so far and about how much is left (from the pace, no tokens). Open: the parts as steps, ready first. What waits for you is always in sight.
- Resting on an agent's face, name or `@mention` opens its card: role, where it works now, what it does, model, limits, memory.
- **A request that waits** is one frame whatever is asked (`inbox/request-frame.tsx`), in the reply (a card with a thin amber ring), in the dialog over
  the chat and in Notifications: its kind's icon on amber, what it wants, what it holds in a box, what a yes does, then Ask for a change at the left, Deny and the action's
  own verb at the right (Always allow is in that button's menu). The title, what a yes does and the verb are the server's words, never the agent's. Once answered it is one quiet line.
- **The browser an agent uses** (`rows/browser-card.tsx`) is a small window up to 440px: who and which model, the address, the page with the agent's cursor in its colour
  (`browser/agent-cursor.tsx`, also in the panel), and its last action, which opens to all of them. An older reply keeps one line.
- Text of a live reply is revealed over a few frames (at once with reduced motion).
- Row actions (copy, info) show on hover or focus.
- **Composer**: one raised box: attach, text, tools, Stop, Send. On Home it has two layers: what you say, and a darker
  strip under it with who does it, the project and the model.
- **List icons** that are not a face sit on a small neutral tile (`iconTileStyles`), in the artifact kind's colour when there is one.
  Enter sends and Shift+Enter breaks the line; on touch Enter only breaks.
  `@`, `$`, `/` open a list above (arrows, Enter or Tab, Esc). `Mod+U` attaches.
  The context meter turns amber at 80%. What is sent during a turn waits in a queue tray.

**Chat header**: one line: title, project, the plan (its step and count, opens the steps), then who answers, search, panel.
**A trace** (what a reply did, over time) covers the window: the facts on top, bars on a time axis, the pressed step's detail beside them. When a team did the work it opens on **a map** (`screens/chat/team-map`): who leads on top, each part under who asked for it. A card has a face, a name, one line and a state, nothing else; the rest opens beside it (from below on a phone). Only the line of who works moves.

**What a reply holds**: prose is 15px; h1/h2 16 semibold, h3 15 semibold, h4 and under 13. Everything that is not prose (table, code, drawing, task, A page an agent made runs under the reply in the same frame (title, Expand), at its own height between 120 and 720px; it brings its own look and is offered our colours by name.
what it changed) uses `FRAME` (`rows/parts.tsx`): the whole column, one radius, one fill, 13px text, 36px head. Lines of facts (`FRAME_LINE`: changed files, the browser)
share one frame, a hairline between them, actions at the end. Pictures of artifacts come before the lines. A message's buttons hang under its text, never under the face.

**Side panel**: docked beside the conversation; the button in the chat's bar opens and closes it, always in the same place. Tabs Steps, Results, Files, Changes, Browser, Terminal as words,
the rest behind "⋯" (fewer words when narrow). "Artifacts" lists what the conversation made. Default 460px, minimum 360; its left edge drags and
takes arrow keys. Right-click pins a tab to the chat's header. The width is the
panel's: changing tabs never changes it. A task's session, a command's output and an agent's session open in the
same region (`panels/dock.tsx`), in the place of the tabs, with an arrow back to them: never a third column. Every tab's body starts 8px under the tabs.
**Full window** (a file, the browser) covers the app's header too, with its own bar and a named way out (Esc also leaves): nothing around it may mask or transform it.

**Settings rows** (`SettingRow`, `SettingLink`): title and muted hint left, one control right,
inside a `SettingsGroup`. The menu lives in the side column, with its own search.

**Artifacts**: a strip of kinds under the bar, folders, then the files as cards or rows. On a phone the last changed one leads.
A card is a preview on a faint tint of its kind, then kind icon, title, "kind · when", who made it.
Files can be dropped on the list; items can be dragged onto folders.
`Cmd`/`Ctrl` click opens an item beside the list.

**Open artifact**: the bar over the editor; chat, comments and history are inset cards beside it,
and overlay the editor when there is no room. History is a list by day, the current one marked, with its actions at the foot. Comments: write at the foot, delete from the "⋯" or with
Delete. **Share**: general access, people and agents, what comes from the folder, then the public link (off until an admin allows it; the address shows once; `/shared`, read only).

**Tasks**: groups of rows (face, title, "who · where · state"), one button for what moves it, "⋯" and
right-click for the rest. There is also a board view. `N` makes one.

**Agenda**: day, week, month; wide. Overlapping events sit side by side; from four on,
two stay and a narrow "+N" lists the others. A meeting's page has its notes and tasks first, then the transcript as bubbles: yours on the right, a name once per run of lines, no faces.

**Routines**: a list or a week; the week is wide. A routine shows its path as steps from top to bottom. A run is a stepper: a check, a cross, a clock or a live dot on
the line, green after a done step, and the error in a soft red block under the step that failed. **Memory**: Facts, Map, Pages as tabs. The map hides names that would cover each other.
**A project** has its chats, tasks and artifacts as tabs, and "Details" in the bar opens the side panel (people, agents, folder); it starts closed.
**Team**: people as rows (role, "⋯"), Invite in the bar opens a dialog, then the link to hand over.
**Agents**: tabs, rows grouped by what they need, a side panel beside the list (a page on a phone).
**Usage**: the range's facts in one strip (`StatStrip`; a change over 999% is not shown), the chart, then agents and accounts in rows. No giant numbers.
Resting on Usage in the rail shows only the accounts and how much of each limit is used.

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
- **Cursor**: the arrow everywhere; the hand only on links that leave the app.
- **Selection and drag**: titles, rows, labels and buttons are not text to select, and links and icons do not drag out. What people write, read or copy is
  selectable: fields, code, errors, and parts marked `select-text` (conversation, documents, notes, transcripts, codes to hand over). The page is `user-select: none`: mark what is read.
- **Right-click** opens the app's own menu or nothing. The browser's stays in fields, on selected text and, in a browser, on outside links and pictures.
- **Scrollbars** show only while their area scrolls. What says there is more is the end that fades (`zr-fade-end`; `FadeScroll bar={false}` where it scrolls sideways,
  as the task board).
- **Resizing**: the edge of a panel shows a light thread that fades at both ends, under the pointer and while it is dragged. Never a solid accent line.
- **Panels slide**: the column and the side panel open and close by sliding, and what opened one closes it, in the same place.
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
- No page title over the content, no intro paragraph on a screen that has content.
- Do not copy code or CSS from projects with a non-commercial licence.

## 7. Keeping it true

- Change a value in `tokens.css`, then this file (including the block at the top).
- Run `bun packages/ui/scripts/native-tokens.ts` to regenerate `native-tokens.ts` for the phone app;
  `--check` fails when it is stale. Run it by hand: CI does not.
- `bun test packages/ui` checks a few key tokens (`tokens.test.ts`). Nothing else enforces these rules,
  so look at the real screens.
- Decisions and their reasons: `.agent/memory/design-system.md`; its log is
  `.agent/memory/changelog/design-system.md`. What users notice goes in the root `CHANGELOG.md`.
