2026-11-30 | domain created: Tauri 2 + React 19 desktop (spec 036), engine access through the Rust shell, packages/client and packages/ui | owner approved the migration from GPUI; phase 1 foundation built
2026-11-30 | VirtualRows for long lists; chat shared-channel people, builder edits, copies, attachments | spec 036 front gaps B
2026-11-30 | rewritten for the new layout: apps/desktop (shell), apps/web, packages/app, crates/zorel-wire only; GPUI and its crates deleted; pending list added | spec 036 phase 4b cleanup
2026-11-30 | layout changed again: packages/app folded into apps/web (the application, entry picks the platform, src/platform/tauri.ts the only @tauri-apps importer); apps/desktop is the Rust shell only and loads apps/web/dist; check:app covers web, client, ui | owner decision, mirrors agentes-chat
2026-11-30 | packaged engine staged by desktop:build; desktop-release CI job (unsigned) | the bundle carried no engine after the Velopack removal
2026-11-30 | site install section links to the GitHub release (dmg, NSIS exe, deb, AppImage; unsigned, how to open) instead of install.sh | install.sh and the Windows setup exe no longer exist
2026-11-30 | project page: grouped chats, memory tab, usage; first run draft | inspiration from Claude Projects doc
2026-12-06 | VirtualRows now LegendList; windowed rows are wrapped in `[data-index]` elements, hairline CSS adapted | owner asked for LegendList explicitly
2026-12-07 | real CSP in tauri.conf.json; open_attachment allowlist of passive types | security audit 2026-12-07 lows (csp null, incomplete denylist)
2026-12-15 | Settings › General, Agents group gains rows "Automatic runs per hour" and "Tokens per session" (select controls over settings client setMaxAutomatic / setSessionMaxContext) | owner asked for the two server limits next to the concurrency ones
2026-12-15 | chat budget_limit text names the agent's period, or a period-free wording when the agent is unknown (ending takes the period, no default) | the default hid a wrong word
2026-12-16 | `apps/site/install` (macOS arm64, Linux x64 .deb/AppImage) and `install.ps1` (Windows) install the app from the release; CI keeps each file under a fixed name with a .sha256 (Zorel-mac-arm64.dmg, Zorel-win-x64-Setup.exe, Zorel-linux-x64.deb/.AppImage) | `zorel.dev/install` was cited and did not exist: the old script went with the GPUI client. Windows script not run on Windows
2026-12-26 | the desktop app updates itself: background download, Restart now, latest.json signed in CI | owner request; before, a new version was the curl command again
2026-12-29 | a wait for a time on screen: the line with a clock and Cancel, "Waits until" on a request's card and in Tasks, nothing over the message box | spec 063 step 3, web side
