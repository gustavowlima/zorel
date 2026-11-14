2026-11-04 | desktop moves from Electrobun to Electron (server stays Bun as a child process; native WebContentsView tabs driven over CDP) | native in-app browser controllable by agents; WKWebView has no CDP
2026-11-04 | Electrobun replaced by Electron; server as compiled child process | D11, desktop phase request
2026-11-04 | agents' native browser via WebContentsView + CDP, partition per agent | D11
2026-11-04 | full-width title bar on desktop, instead of the adjusted divider | user request
2026-11-04 | open at login, automatic update and release in CI | item 1 (Developer ID still missing)
2026-11-04 | CI and release for Windows and Linux besides macOS | rule: everything on the three systems
2026-11-04 | menu/context/zoom/permissions/fuses, icon on Apple's grid, update notice in the rail | request: Electron best practices and updated icon
2026-11-04 | version 0.2.0; install.sh + ad hoc signing + manual update on macOS; macOS 27 rejects ad hoc | request: strategy without certificate (tested: does not run on macOS 27)
2026-11-04 | session secret via header from main; navigation by origin | audit: API without credential; prefix accepted http://127.0.0.1:PORT@other
2026-11-04 | removed browser-host.ts and remote-debugging-port; agents use the server's Chrome over pipe | Electron CDP without authentication
2026-11-04 | no clipboard-read in the window; keep awake on AC power; shortcut to notification settings | review of the window's permissions
2026-11-04 | no keychain identity discovery; ad hoc signs the bundled Chromium | a revoked Apple Development cert made macOS flag the app as malware and trash it
2026-11-11 | quit question in Zorel's own dialog, native as fallback | user: native dialog off the design system
2026-11-11 | electron-vite for build and dev (HMR, main restart) | user: desktop is the focus
2026-11-11 | own computer: host option, lent folders, live state, start/restart/open; Podman always when installed; app icons | user request
2026-11-11 | no bundled Chromium: Chrome/Edge first, else one download into the data folder; idle browser closes after 15 min | smaller app, less memory
2026-11-11 | desktop connects to team servers (own window and partition each); local server starts only when needed | user request
2026-11-11 | spec 017 P1: server picker, window swap in place, on-demand check | user request
2026-11-12 | spec 019 planned: native GPUI client proposed to replace Electron, gated by a measured prototype | Electron shell measured at ~530 MB idle and 243 MB of a 571 MB app
2026-11-12 | D11/D20 rewritten: the desktop client is native (GPUI, apps/native), the engine stays Bun | owner waived the prototype gate after the 73 MB vs ~530 MB idle measurement
2026-11-12 | native client uses gpui-component too, themed from styles.css | owner: use gpui-kit's components; tokens drive the kit's 99 colour keys
2026-11-12 | native Home built (composer, Needs you, Working now, Today); crew rules in state/crew.rs | parity with apps/web home.tsx and the prototype
2026-11-12 | native UI standardised on the styles.css scale: own Button/Select/float; bg-float opaque in native tokens | owner asked for pixel-perfect radii, heights and spacing; kit popovers showed text through the translucent float
2026-11-12 | own components on gpui-base; gpui-component kept only for heavy non-visual widgets | owner: kit visuals (one radius, stroke 2, 20/24/32 heights) do not match the prototype
2026-11-12 | spacing scale ui/space; menu/select rows 26→32px | owner found 26px menu rows cramped
2026-11-12 | hot reload via Subsecond (native:hot); ui/header top bar; uniform rail squares | owner asked for hot reload, the prototype's top bar and a standard folded sidebar
2026-11-12 | title moved from a bar inside the card to a strip of the frame above it | owner: it is a recessed space of the container, not a continuous bar
2026-11-12 | notifications only inside an app bundle on macOS; model picker | "Choose Application: where is use_default?" kept popping up
2026-11-12 | chat screen rebuilt (timeline, live turn reveal, folds, tray, queue, stop, shared composer); page transitions | owner: 'bem interativa fluida e animada' and 'mudança de telas está crua'
2026-11-12 | composer # @ $ / menus with inline-token chips; mentioned agents join before send | parity/chat.md B
2026-11-12 | live drag reorder with grip; Pending renamed Notifications | owner: drag looked like a copy-paste; rename asked
2026-11-12 | live thinking: server publishes reasoning words (Claude thinking deltas) as 'reasoning'; native shows 'Pensando' + last words, then 'Pensou por Xs'; face Waiting when a turn waits on you | user asked for thinking steps and the Builder looked busy while asking
2026-11-12 | native mutations update the Store before the engine answers | deleting a chat took seconds to disappear
2026-11-12 | native side panel tabs, terminal (alacritty_terminal), browser stream, agent page | chat parity (parity/chat.md › C) and T052
2026-11-13 | Prefs global, Store::write, concurrent load, Remote<T>, one send path, chat/sidebar/agent page split under 1k lines | structural review found a prefs lost-update bug, lost queued messages, stuck spinners and 1k+ files
2026-11-13 | page tabs in the window strip; empty states as illustration scenes | owner rule: tabs always in the header; pages keep the web's illustrations
2026-11-13 | tabs on the strip's right, quiet; scene face normal eyes on a disc; dark only, theme choice removed | owner: tabs not harmonious, avatar odd and jagged, light theme off for now
2026-11-13 | brand tiles (colour background, white logo) for providers and connectors; no dividers in lists, quiet ones in setting rows | owner rule: standard icons; UX review of the dividers
2026-11-13 | settings groups as cards; skills create/view; processes 24h history (engine route + sampler) | owner: buttons lost without dividers, skills creation/view, processes with a 24h chart and personality
2026-11-13 | single block heading, empty notes in cards, no section captions; header primary action swaps with Save | user asked to standardize every screen
2026-11-13 | memory screen, routine steps/trace/delivery, flow model rules | parity with web
2026-11-13 | first run, shell system features, settings channels/storage/audit, memory, routine steps | parity push while the user was away
2026-11-13 | ui/field.rs is the one input frame (frame/area/search/mono, _sm variants); collapsibles use collapse::Measured; pages use layout::PAGE_W; clickable rows carry a role + aria label | anti-pattern sweep: ad-hoc input frames drifted in height/border, Audit details snapped open
2026-11-13 | native team servers: place picker, servers.json, device sign-in through the browser (/link), signed sessions and approvals | T047 decided: best way without a password in the app, passkeys keep working
2026-11-13 | native add-project dialog: none / folder / git repository | user request
2026-11-13 | native splash/first run redone: self-drawing turning mark (ui/mark.rs) as loader, opening orbits with agent faces, staggered words, step band + sheet card, landing ready screen; ZOREL_CONFIG_DIR for clean-profile checks | user asked to polish onboarding and the opening screen now that the client is GPUI
2026-11-13 | prototype palette, friendly sizes, selection role and glass frame moved into styles.css tokens; native reads them (nav/field/segmented/settings/home rows, window blur) | user asked to apply the prototype's design concepts, organized
2026-11-13 | place picker moved to the sidebar foot; pause moved to the head; fixed 'agents paused' notice with Resume on the content card | user request
2026-11-13 | Add a server opens its own dialog instead of Settings; paused notice corners rounded | user request
2026-11-13 | failed turn offers Use another model (other providers), switch saved before retry | user: offer switching AI when a provider fails
2026-11-13 | memory suggestions shown as chips in the chat where learned; remembered event also for proposals; Needs you memory card clarified (who, what, whose, why, source) | user: suggestions should appear in the chat; notifications card unclear
2026-11-13 | browser full screen and image viewer on one full-window layer clearing the macOS buttons | user: viewer should be full screen like the browser; browser controls hidden behind the window buttons
2026-11-13 | in-app folder browser for New project (engine-listed, local and team server) | user: pick the folder inside the interface
2026-11-13 | Files panel: tree-sitter code editor with file icons, language name, unsaved dot, save, full window; chat header ⋯ removed | user requests
2026-11-13 | window min size, side panel leaves the chat 420px, composer tools wrap | user: layout broke at narrow widths
2026-11-13 | native over-engineering cuts: dark-only used tokens, shared Action/hm/day_times/random_hex/body_json, narrowed pub items | less code to keep in sync
2026-11-13 | pairing by one-time code: zorel-server pair + the app's code field, confirmed codes in the DB | user asked to drop the browser from desktop sign-in safely
2026-11-14 | native: browser sign-in removed (no /link loopback), Add a server = address + code (+ name for an invite), Settings › Team (people, invites, new code, devices, another computer) | same: server sign-in is code-only
2026-11-14 | native project page: people in the project and shared agents browser on team servers; sign-in splash button primary | web server pages were removed
2026-11-14 | native reloads a list when `changes` says it changed | lists stayed stale until restart
2026-11-14 | native project crew editor (teams and agents taking part) | web parity
