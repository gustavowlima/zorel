# 029 · Canvas parity: the desktop app follows the prototype, screen by screen

> Status (2026-11-30): superseded by `specs/036-react-tauri-migration/`. The GPUI client this spec describes was removed on 2026-11-30; the desktop is now Tauri 2 + React. Kept as history.

Branch `029-canvas-parity` (from `019-native-desktop`). The prototype is the source of truth for the look
(`apps/desktop/AGENTS.md`, owner decision 2026-11-19): the Doop canvas **QCZDK_vZug**,
https://design.beyondthebytes.com.br/c/QCZDK_vZug. Where the code or `DESIGN.md` differ from it, the canvas wins.
`DESIGN.md` still describes the old palette and is **not yet updated** (see Backlog).

## How a screen is checked

Every screen is compared with its frame (1200 × 800) on the running app, never by reading code alone.

1. `cargo build -p zorel-native`, then `apps/desktop/scripts/visual/seed.sh 4330`: a throwaway engine on its own home
   with three agents and a project, and the app on a throwaway profile (`ZOREL_CONFIG_DIR`) that skips the first run.
2. `shot.sh OUT.png` places the window (the main display by default; see `env.sh`) and captures only that window (2x on a Retina display).
   `go.sh home|pend|agents|routines|memory|settings OUT.png` opens a place; `set.sh` opens a Settings section.
3. Compare with the frame (`mcp__doop__get_frame_screenshot` on its id; `get_frame` gives the HTML with the exact
   numbers). Measure pixels, not impressions: positions and colours of the capture against the frame's.
4. Done means: compiles, `cargo test -p zorel-native --lib`, `cargo clippy -p zorel-native --locked -- --deny warnings`,
   `bun run check:native-ui`, `bun run check:i18n`, `cargo fmt --check`.

**Hazards (learned the hard way).**
- The throwaway engine still finds the signed-in Claude/Codex CLIs of this computer. A message sent in the app's box is
  answered by the real account. Never type into a message box in these runs; check the capture shows what you expect
  before sending any key (keys go to whatever has focus).
- Without `ZOREL_CONFIG_DIR` the app writes the person's real `native-prefs.json` (a click on "Pular" saved
  `firstRunSkipped`). The scripts always set it.
- Stage Manager shrinks an unfocused window to a thumbnail; the first click on a placed window only focuses it.

## Status by frame

| State | Frames |
|---|---|
| Done, checked on the window | DS · 01 Fundamentos (tokens, radii, Display type); DeskSidebar (nav item); the window shell (black ground, 52px strip, 24px panel); Primeira vez 1 to 6 (all six steps); Início · Primeiro uso; Ajustes · Geral (layout, top-bar search, pill selects); Rotinas (week bar); Agentes (rows, model glyph, group title); ScreenTabs capsule (top-bar tabs); Agente (header card, "Agentes / Duda" title, tabs with icons); Ajustes · Conectores (rows, three-column grid); Ajustes · Celular (no page title, "Dispositivos conectados"); the agent tabs (Ferramentas e acesso power rows, Memória e habilidades card, Atividade versions); Ajustes · Habilidades, Armazenamento, Registro de auditoria and Provedores (list); Memória (strip search, two tabs); Início as a summary dashboard; the chat's question card and steps (compact lines with status discs, no card) |
| Partly | Agente · Perfil (the structure matches; the frame has no group headings, a two-row colour grid and different hints); Início with data (needs approvals and live runs); Memória (search belongs in the top bar, tabs are Todas / Sobre você in the frame); the other Settings sections inherit the grid but their content was not compared |
| Not started | Agente (Ferramentas, Trabalho, Memória e habilidades, Atividade contents; Conectores e apps, Escolher apps); Agentes · Novo agente; Pendências · Aprovações; Uso, Uso · Duda; Chat and its variants (Pergunta, Etapas abertas, Quem responde) and the side panel (Navegador, Arquivos, Terminal, Pull request, Tarefas); Ajustes · Celular · Desconectar, Provedores, Habilidades, Processos, Armazenamento, Registro de auditoria (Processos: the frame is one card of three figures, one memory chart, a four-part bar and a "Rodando agora" list; the app has two figure cards, a two-line chart and an empty state; Habilidades: the frame puts "Nova habilidade" in the group heading and has no in-page search); Rotinas · Lista; Início · Consumo, Carregando, Estados; the five Conector personalizado dialogs |

## Decisions and deviations

- Tokens are the canvas's, in `theme/tokens.rs` (`Palette`, `RADIUS_*`, `TEXT_*`, and the first run's `ONB_*` grid);
  `themes/zorel.json` follows for the solid colours only. Screens read tokens, never literals; the few hand-measured
  numbers (the first run's two illustrations) are recorded in `ui-baseline.json` as reviewed debt.
- Corners that must fit: a multi-line field is a rounded box (`RADIUS_AREA` 12, never a capsule), a code or note block is
  `RADIUS_BLOCK` 18 (a capsule on one line, a box on more), and an item inside a floating panel (menu, select, model
  picker, palette) is `RADIUS_ITEM` = card radius − inset = 12, concentric with the panel.
- Rows are `RADIUS_ROW` 24 (a pill on 36px items, rounded on tall rows); controls and segments are pills; cards 20;
  dialogs 24; the panel 24 (`RADIUS_PANEL`); the menu stays 14.
- The window ground is solid black: the old blurred glass (`bg_glass`) is opaque black now.
- First run: six steps. Place (the workspace's name) is gone; **Permissões** takes its place. A work folder chosen
  there becomes the first agent's project; "open at login" is applied on finishing; finishing shows the ready screen
  (step six) before Home.
- Kept although the frames do not draw them (they are functions, not decoration): "Pular" in the first run's corner,
  the "Automático" model picker and the context ring in Home's box, the "Novo agente" menu chevron, the extra text
  and actions of Settings rows ("Enviar um teste", "Ouvir"), the "Alterar" link as a secondary link (the frame's is
  blue).
- Removed because the frame omits them: the orbit backdrop on Home; the "Criar com IA" button of the start card
  (Agents' "Novo agente" and `@zorel` still reach the Builder).
- Zorel's face is the lavender face, no longer the logo tile.

## Owner calls made while reviewing (they override the frames)

- The model and context controls stay **under** the message box (Home and chat), never inside it.
- Home is a summary: stat cards, one compact line per pending request (decided in Pending), suggestions; no inline approval cards.
- Settings content is centred, with a divider after its nav; Connectors has the custom-connector button on top, wide cards, and GitHub connects in a dialog.
- Agent rows keep their menu in sight (no gear). Code and output blocks use the neutral faint fill (`bg_code`).
- Steps are plain compact lines (disc, title, mono detail, fact on the right); thoughts are steps too.

## Backlog (in the order that pays most)

1. (Done for DESIGN.md, 2026-11-24; PRODUCT.md unchanged: it states the product, not the look.)
2. The Agent page, five tabs plus the two tool pickers (the most-used screen after Home and the chat).
3. The chat: header, messages, composer, approvals tray, steps; then the side panel's five tools. Needs a conversation
   with an agent: do it on a model that cannot run, or with the owner's say-so, because it spends their subscription.
4. Settings sections: Provedores (a different information architecture: subscriptions with usage windows, cards in two
   columns, API keys, the CLI), Habilidades, Processos, Armazenamento, Auditoria. (Conectores and Celular are done.)
5. Memória (top-bar search, the Todas / Sobre você tabs, owner cards), Pendências with data, Uso, Rotinas · Lista.
6. The first run's backdrop: the canvas draws plain concentric rings centred 22% down, with a faint blue glow and the
   agents' hue dots; the app's `Orbit` draws rings, spokes and motes.
7. The Doop component library (52 components) against `ui/`: names and variants should match the code listing each
   component's `code.path`.
