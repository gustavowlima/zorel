2026-11-03 | DESIGN.md + sidecar created from the current tokens | /impeccable document (D19)
2026-11-03 | shadcn init --base aria; shadcn tokens → --z-*; primitives in src/ui; Button on React Aria | D19, user decision (aria, not Radix)
2026-11-03 | Input/Textarea/Select/Tooltip/Dialog on React Aria; native confirm() → ConfirmButton | D19
2026-11-03 | design moves to the UI phase, after phases 1 and 2 | user decision: start with the engine
2026-11-03 | tokens and DESIGN.md from the prototype; agent palette; text-dim contrast | start of the UI phase
2026-11-03 | missing primitives, /dev/ui gallery, check:ui (ratchet) in CI, detector on | UI phase step 1
2026-11-03 | navigation, popover, pill and layout primitives; default border in @layer base | UI phase steps 2 and 3
2026-11-03 | /dev/ui gallery removed | user decision: must not exist
2026-11-03 | desktop sidebar: only the tree scrolls without bar, fixed rows, overlaid actions, usage % only on alert | impeccable critique 24/40
2026-11-03 | sidebar on React Aria Tree with drag and drop, 28px rows, Chats section, desktop title bar | critique 23/40 + drag request
2026-11-03 | main screen redesign absorbed (sidebar, chat, composer) | user's choice in the artifact
2026-11-04 | polish of global components (concentric radii, offsets, integer line-heights) and home screen with ghost pickers outside the box | impeccable critique + user request
2026-11-04 | contrast (accent and light-theme grays), IconButton xs/sm/md, pill shape, header actions sm, document without scrolling | sweep of all screens + critical bug
2026-11-04 | Settings refined by impeccable critique: ListRow, status with action on providers, visible active nav, empty states, General split, storage with the browser | user request
2026-11-04 | Build with AI in full-screen steps and powers as pickers (no access / read / read and write) | user found it corporate; simpler, guided creation
2026-11-05 | agent colors: one lightness/chroma, hues clear of states and the blue, dark initial | old ones read as states (rose=danger, green=success, sky=blue) and white initials failed contrast
2026-11-05 | control tokens translucent instead of opaque greys | a secondary button vanished on surface cards
2026-11-05 | neutrals tinted toward the brand blue; floating layers translucent with shadow; selection in blue | the app read as dull grey and menus covered the chat like slabs (user: "muito opaco")
2026-11-05 | dark neutrals to the landing's graphite (chroma 0.005, sidebar a step above the rail) | user preferred the landing's tone over the stronger blue tint
2026-11-05 | New project and Add custom server open centred dialogs; projects are added by browsing folders | user: the project picker should be a centred modal that maps folders like T3 Code
2026-11-05 | Input size prop, SearchInput, OptionList/OptionRow; check:ui rules hand-search, hand-listbox, input-height | five hand-built search fields with different icon offsets and sizes; two hand-rolled listboxes; height classes on fields
2026-11-05 | IconTile, Notice; hairline lists through Rows; check:ui hand-list, hand-notice | ideas from the old design-system-pass worktree, rewritten on current main
2026-11-05 | agent avatars from open-bot-avatar in a tinted tile; Builder review takes the middle | user asked for friendlier avatars and a clearer proposal panel
2026-11-05 | project agent picker as avatar tiles, Builder chat fixed right, model per card | user: too compact, Assistant label, customize before create
2026-11-05 | FacePicker on home, project overview Team→Chats→About, sidebar folds under 900px | user asked for a more intuitive, fluid UI
2026-11-05 | FacePicker removed; Select gets option icons + search past 8 options | user: a row of faces does not scale to hundreds of agents
2026-11-05 | floating lists unified (focus blue, float surface, 6px rows), open triggers lit, popover body shrinks, team picker search | user asked for layout+polish of menus, inputs, selects, dropdowns
2026-11-05 | Popover triggers light while open (data-popup-open wrapper); context menu checked on screen | leftover items from the menus/selects polish
2026-11-05 | page sections become grouped cards (Rows) with SettingRow; replaces "rows on the canvas, never in cards" | user preferred the grouped-inset settings style
2026-11-05 | grouped settings adopted as the standard; check:ui hand-setting-row | user approved after seeing it in dev
2026-11-05 | focus rings only during keyboard navigation; home picks who answers with # (agent select removed) | user: blue ring after closing a select felt like a web page; # already does what the select did
2026-11-05 | model picker reasoning tabs → StepSlider footer; footer text removed, Providers gear on the rail | user found the picker cluttered
2026-11-05 | picker: fixed body height, unavailable providers just point to their settings page | user: squeezed rail, no "Add key" instructions in the picker
2026-11-05 | agent pages: rows instead of cards, grouped profile with kept drafts, filtered Knowledge route, routines dialog, Builder recovery; DESIGN.md one spec per surface | impeccable critique of agent pages, user: apply all
2026-11-10 | fields use bg-field (faint veil + border-strong), not bg-control | grey slab on dialogs
2026-11-10 | Team Desk redesign (spec 014: Onest/JetBrains Mono, soft-night palette, 14px scale, continuity spine, settings search) prototyped, partly applied, then fully reverted | user decided to keep the existing design
2026-11-10 | EmptyState gains inset (dashed row card) for empties inside a Section; MCP modes legend sm:grid-cols-4 | plain EmptyState in sections left the project Tools tab sparse
2026-11-10 | subtle motion across the app: sliding tab/segment pill, Fold cards, overlay exits, check fade, page crossfade | /impeccable animate
2026-11-10 | title bar drag note: .app-drag (Electron), not Electrobun | stale name
2026-11-10 | agent colors allowed beyond the avatar as the identity tint (chosen/live things about one agent) | user: the app felt lifeless
2026-11-10 | darker neutral scale, settling content swaps, per-tab tint, orbit backdrop, page editor toolbar + page headings | user requests
2026-11-10 | SETTLE moved from ui/tabs.tsx to ui/motion.tsx | motion primitives in one place
2026-11-10 | logo: blue core removed, one color | user request
2026-11-11 | logo core back, white like the rest (removing it was a misread) | user: the dot should be white
2026-11-11 | app-full: full-screen layers start under the desktop title bar | user: tabs hidden behind the macOS window buttons
2026-11-11 | soft button variant, onboarding patterns (opaque cards over the set, transform-only motion, core cut in the mark) | user feedback
2026-11-12 | spec 018 implemented: three token layers, new neutrals/blue #2a6af0/states/agent hues, 6-step type, 32/26 controls, radius 10/16, faces with white pill eyes + flat working ring, amber waiting, quiet links, personal action colour, Home first, search field, no New chat button, Builder card, week without side panel, first-run ready step | user asked for the design refresh spec and its implementation
2026-11-12 | consistency pass against the prototype: concentric floating lists (16/6/10), segmented items 7, row hovers 6px inset, titles on the type scale (page/dialog 17, first-run/sign-in 26), cards 16 (sheet only for dialogs/popovers), no shadows on week blocks, blue removed from labels/unread/merged/ahead/pending, faces carry state in the chat header and Needs you, action buttons never pills, sidebar places 32px, composer with controls inside under the text | user: "revise todas as telas… tudo consistente"
2026-11-12 | scenes rebuilt as card + icon + one accent face | user: first scenes too childish, off-tone colours
2026-11-12 | Home sections in one column at the composer width | user: two-column layout looked disorganised
2026-11-13 | palette near-neutral + cool-white fills, --z-select, --z-bg-glass, size tokens (font 14, control 36, field 40, nav 36/56, row 60, card 18) | prototype redesign applied at the token source
2026-11-13 | native audit: one chosen style (layout::chosen), content card padding, tag radius token, card radii/paddings from tokens, ghost buttons text-secondary, AI icons replaced (Orbit/Plus/KeyRound/Layers/Pencil) | user asked to validate selectors, buttons, colours and cards for consistency
2026-11-13 | menus on the overlay tone, one action→icon table (Menu::act), aligned labels; sidebar search became an icon beside the fold | user: context menu not in harmony with the rows; search only as an icon
2026-11-13 | dark tones cut to three (frame, canvas, surface): raised and float now the surface tone, floats lifted by line + shadow; n5/n6 removed | user: too many off-pattern tones (the lighter menu)
2026-11-13 | page tabs (quiet segmented) use the selection tone too | user: tabs didn't follow the sidebar's colour
2026-11-13 | quoted @handle → mention chip (native + web); native inline code drawn as a pill | user: mentions and code not styled right
2026-11-13 | syntax tokens + editor highlight theme exported; file icons bundled with a guard test; Files tabs/rows got roles | user: icons missing, editor style bad (light default theme)
2026-11-13 | ponytail audit cuts applied (see design-system.md) | user ran /ponytail-audit and approved
2026-11-17 | authority moved to apps/desktop (DESIGN.md, PRODUCT.md); check:ui and the web primitives removed; tokens edited by hand in theme/tokens.rs | cutover (apps/web deleted)
2026-11-22 | access request card for full access and allowed sites specified (spec 025) | sandbox blocks must ask for the exact access on the existing card
2026-11-30 | authority moved to packages/app (DESIGN.md, PRODUCT.md) and packages/ui/src/tokens.css; native ratchets gone, no replacement yet | spec 036 phase 4b cleanup
2026-11-30 | DESIGN.md and PRODUCT.md moved from packages/app to apps/web (packages/app removed) | UI folded into apps/web
2026-12-05 | AgentFace is now the hexagon-ring avatar (name-derived, idle/working), scenes are the twelve drawn illustrations, icons are the honeycomb Z | user approved the prototypes (avatar, logo, scenes) on 2026-12-05
2026-12-05 | avatar mirror turned off; fallback avatar name is app.name | symmetric drawings made Zorel's avatar look like a smiley; built-in assistant drew differently on Home vs chat
2026-12-05 | avatar ring tone 3 is a light tint of the hue instead of white | pure white clashed with the agent colours; tones now vary only within the hue
2026-12-05 | memory map count split into mapPoints/mapLinks plurals (packages/i18n); memory page layout rhythm, centred empty Pages pane | '1 ligações' was wrong; Pages empty state sat in a 320px strip at the top
2026-12-06 | menu and select items drop the global :focus-visible ring (the fill marks focus) | the ring was clipped by the list overflow and showed only as top and bottom lines
2026-12-06 | agent face edges are always drawn and transition between open and closed | a name change redrew the avatar abruptly
2026-12-06 | a dialog's lone Close button is solid (secondary), not ghost: trace, computer-app picker, connector marketplace | ghost stays for Cancel beside a primary action; user asked
2026-12-06 | screen illustrations: navy-tinted greys, gradients, glossy disc and heavy shadow replaced by the app's neutrals, flat fills, faint shadow, hexagon agent mark; quieter hex glow | the scenes did not match the rest of the app (flat neutral surfaces, hairline borders)
2026-12-06 | global scrollbars: one rule in apps/web/src/styles.css (thin standard props on every element + 6px ::-webkit-scrollbar, faint thumb tokens --color-scrollbar/-hover in tokens.css); old :root scrollbar lines removed | the model picker's list showed a fat native grey bar; a :root scrollbar-color does not reach nested scroll containers and WebKit ignores scrollbar-width
2026-12-06 | scrollbars: `::-webkit-scrollbar*` is the one path (Chromium + WebKit); scrollbar-width/color only in `@supports not selector(::-webkit-scrollbar)`; memory no longer cites a `.scroll-quiet` class (it never existed) | Chromium ignores the webkit pseudo when the standard properties are set, so the old rule drew two bars of different widths
2026-12-06 | EmptyState scenes: colours from tokens (`--color-illus-*` in tokens.css + the app's own, `--zs-*` removed), no ids/filters (flat shadow, split wifi arcs), markup cached per scene, test added | strict review: literals in components.css, blurred filter repainted every frame, cut-out colour wrong on cards, no test
2026-12-06 | focus rings removed app-wide: global `:focus-visible { outline: none; }`, ~60 component ring rules and the `--color-focus` token deleted, DESIGN.md Focus section rewritten | owner decision after seeing a ring on the chat-jump button; keyboard focus is no longer visible (accepted)
2026-12-06 | Dialog: className + header render prop | New agent modal needs a fixed-size two-step layout
2026-12-06 | control md 40->36 (field-h = control-h), sm 36->30; menu rows 32px with check, dialog title 15px, Dialog size sm/md/lg | owner asked to standardise selects, menus and dialogs (Share dialog looked oversized)
2026-12-07 | option tag recipe + `--tbl-c-*` palette tokens in the table editor | data tables need coloured select tags
2026-12-07 | artifacts load with a centred CenterSpinner, no content skeleton | owner rule: artifact content shows a circular progress while loading
2026-12-07 | pointer to the new icon set (icons.md); lucide stays until migration | icon study chosen, set drawn in packages/icons
2026-12-07 | EmptyState scenes redrawn clean (<=2 surfaces + one accent), hexagon glow and scene animations removed | owner rejected the busy illustrations and the hexagon background
2026-12-07 | per-kind identity colour tokens (--kind-*), artifact card stage/paper redesign, FilterChip/Menu kindId | owner: one colour per kind system-wide; card previews faithful and calm
2026-12-07 | Top-bar breadcrumb is the shared composable Crumbs (shell/crumbs.tsx: Crumbs.Link, Crumbs.Current); agent and project pages use it and their actions moved into the bar; artifact header lost the kind icon | one header pattern on every screen, user feedback
2026-12-07 | className is composed with cx (packages/ui/src/cx.ts), never template literals; 103 sites converted | user rule, one class-joining format
2026-12-07 | folder cards draw FolderArt on a steel-blue kind tint (--kind-folder) | folders were indistinguishable from empty cards
2026-12-07 | added MenuSearch, MenuFooter, MenuCheckboxItem, MenuRow trailing, MenuList group role, Popover body enum, menuScrollStyles | sheet filter popover bypassed the menu kit
2026-12-30 | new tokens (charcoal surfaces, Geist, 28/18/15/13 type, cards 12, sheet 16), colour by meaning (amber waits, blue main action, green the step now, red failure), hexagon faces and their code removed | owner approved the new design
2026-12-30 | sign-in: no card, five fixed agent faces over the form, the mark in a panel from 960px (replaces Hive), last person kept in localStorage (name and e-mail, "Switch" forgets) | user: the redesigned page was lifeless; liked both proposals, so they were joined
2026-12-30 | new mark: agent in a speech bubble, team behind (user's own SVG; the blue now runs under the face, no hairline); honeycomb removed from the first run, usage rings, blanks, sign-in and site wave | user: the honeycomb identity is over
2026-12-30 | sign-in: agents, big mark and gaze removed; the poster is an animated day of work crossing a "now" line (`Day`), light theme white with ink text | user: the light theme was lifeless, the mascots childish and like every other AI bot; asked for productivity, animated
2026-12-30 | first run: beside the sign-in poster, which reacts to each answer; order is now name, task, agent, AI (`stage.tsx`); big mark and tiles removed; answers kept in sessionStorage while on the providers page | owner approved the clickable prototype, two halves instead of the centred column of 2026-12-16
2026-12-30 | shared components redrawn: coral "now" line as the mark (tabs, caret, current hour, StepSlider), Segmented as a raised part in a tray, radii 10/14/16/20, no hover shift on buttons; effort on StepSlider in the model picker; one gliding highlight in menus, stretching indicators, bigger switch on touch (ideas from AffectUI, own code) | user request: refined and professional, then creative
2026-12-30 | first run and sign-in poster calmer: five steps with one question each, options without boxes, two lanes of tasks | user feedback: crowded, needs room
2026-12-30 | quiet menus with 34px rows, Segmented without a tray in the dark, two-layer composer on Home, icon tiles | user references (AffectUI screenshots)
2026-12-30 | new palette (graphite frame 08080a, canvas 0f0f11, surface 19191c: the page darker than its cards, the owner turned down the inverse), solid action in ink instead of blue, colour = time (past silver, now coral, next violet) and state; Usage total with a 7-day forecast | user: "do not hold on to the current design"
2026-12-30 | StepSlider: rail, round knob and the level names under the stops, in place of the rising bars | the owner disliked the bars and wants a slider
2026-12-30 | .mem-prose redrawn once for documents, notes and memory pages (em sizes, own check box, light tables); data table without column lines; model picker folds older models and shows limits as one line | owner approved the refinements, asked for global components and tokens
2026-12-30 | desktop anatomy: one 48px TopBar (title, tabs, tools), Page fills the window (list / form), ListGroup strips with edge-to-edge rows, SidePanel + SideGroup in project, agent, chat and Home; agentOptions shared; CheckList is a framed list box; app words not selectable, right-click menu hidden in browsers with a mouse; column and panel slide | owner: loose layout and large headers read as a website, it must behave as a desktop app
2026-12-30 | AppHeader across the window (column, back, forward, search, notices, workspace; the rail keeps places); desk scale 12/13/14/15/16/18 and heights 32/28/24 set in styles.css over the tokens; popovers take `small`; Segmented has a tray, no iconOnly; MessageBox has one layout; PeriodNav + FOOT for Agenda and Routines; FadeScroll moved to components, zr-fade-end; scrollbars only while scrolling | owner: needs a fixed standard header, sizes and switches differed from screen to screen
2026-12-31 | green is also done/connected; red only for failure, a menu's last row and the confirming button; EmptyRow for one empty section; user-select none needs select-text on what is read | owner: success should be green; text could not be selected
