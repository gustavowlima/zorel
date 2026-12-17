# Access request card: full access and allowed sites (design spec)

status: ready for frontend · updated: 2026-11-22 · owner: Designer

## Goal

When the sandbox blocks an agent (network, files outside the folder, opening apps), the agent says so in its first
reply and asks for the exact access it needs, on the approval card that `zorel_request_access` already uses. The person
should understand in five seconds **who asks, why, what changes, what the risk is and how to undo it**, then decide
with one press. Nothing new is invented: this is one more kind of the existing approval card (`screens/approval.rs`).

Two new requests:

| request | `what` | effect when approved |
|---|---|---|
| Full access | `"full"` | the agent's level goes from `workspace` / `ask` to `full` |
| Allow these sites | `"hosts"` + `hosts[]` | the new hosts join `permissions.hosts`; the agent's sandbox can reach them |

## Audit (what is reused)

- **Card**: `approval::item` (lead row: face, title, meta) plus `card_focus` (body, decisions). Same card in the chat
  tray, in Pending and on Home (`Place`, `CardFace`). No new component.
- **Buttons**: `ui/button` `Variant::Secondary` (Deny) and `Variant::Primary` (approve, solid accent), `Size::Sm`,
  `Variant::Ghost` for links. No "Always allow" (these requests have no `alwaysKey`).
- **Chip**: the agent page's "Always allowed" chip (`agent_page/powers.rs`, `bg_control`, `RADIUS_SEG`, Small 500) is
  reused for hosts, read-only on the card and removable on the agent page. It is the second use, so extract it as
  `ui/chip.rs` (`Chip::new(label).removable(on_remove)`), as the reuse rule asks.
- **Words**: the catalog's `approval.*` and `agent.perm.*`. The server rule stays: **the card's words never come from
  agent text** (`approval-words.ts`). The agent's `reason` is shown only as a quote labelled as the agent's.
- **Receipt**: `chat/receipt.rs` (mark, outcome word, `receipt_title`), extended with one line.
- **Tokens**: `p.warning` for the risk mark, `p.text_secondary` / `p.text_muted`, `p.border_strong`, `p.bg_control`,
  `space::X1…X5`, type roles from DESIGN.md. No new token.

## Data the card needs (contract dependency, Backend)

The card must not parse the agent's `reason` or the English `summary`. The approval needs structured data:

```
ProposalOf += { kind: "access", change: "full", from: "ask" | "workspace" }
            | { kind: "access", change: "hosts", hosts: string[] }   // already validated, deduped, only the new ones
```

- `hosts` are the ones the server validated (domain, `*.domain`, IP, optional `:port`), shown **in ASCII**: an IDN is
  shown as punycode (`xn--…`), so a look-alike domain can't pass for a real one.
- `words` (server): `approval.titles.accessFull` / `accessHosts`, `approval.consequences.accessFull` / `accessHosts`,
  `approval.actions.giveFull` / `allowSites`. The phone uses the same words.
- `args` keeps the `reason` (masked preview, ≤ 2000 characters), as it does today.
- When the computer has no sandbox (Windows, Linux without bwrap), the server refuses `hosts` before any card: the card
  for sites never shows where it would do nothing.

## Flow

1. A command fails on the sandbox. The engine adds the hint; the agent replies, first line: what was blocked and why.
2. The agent calls `zorel_request_access`. The card appears in the chat tray (and in Pending / Home, with the face).
3. The person reads and presses **Deny** or the approve button.
4. Approved: the card turns into a receipt in the timeline; the agent ends its turn and the next turn starts by itself
   with the access in place. Denied or expired: receipt; the agent goes on with what it has.
5. Undo, any time: the agent's page › **Tools and access** (level selector; the new **Allowed sites** group).

## Layout: pending card

Same shell as every approval: `layout::card`, `border_strong`, inset `X5`, column gap `X3`.

```
┌──────────────────────────────────────────────────────────────┐
│ (face)  Ana asks for full access                             │  lead row: Body 500 / meta Small muted
│         in "Release 0.7.6" · Zorel · 2 min                   │  (meta only outside the chat)
│                                                              │
│  Ana's reason                                                │  Small 500 secondary (field label role)
│  "I need to reach api.cloudflare.com to upload the release." │  Body, text_secondary, quoted, ≤ 4 lines
│  Show all                                                    │  Ghost link, only when cut
│                                                              │
│  What changes                                                │  Small 500 secondary
│  Workspace → Full access                                     │  Body 500 (level names from agent.perm.level)
│  She'll edit and delete files in any folder, run any         │  Body, text_secondary
│  command and go online, without asking.                      │
│                                                              │
│  ⚠ Risk: the whole computer and your sign-ins (GitHub,      │  icon TriangleAlert in p.warning + Small text
│    Cloudflare…) become reachable by this agent.              │  text_secondary (never colour alone)
│                                                              │
│  You can take it back on Ana's page, in Tools and access.   │  Small dim (field hint role) + inline Ghost link
│                                                              │
│  [Open the chat]                    [ Deny ] [■ Give full access ] │  existing actions row
└──────────────────────────────────────────────────────────────┘
```

Sites variant: title "Ana asks to reach 3 sites"; "What changes" is one sentence plus the chips:

```
│  What changes                                                │
│  Ana's network can reach these sites, besides what it       │
│  already reaches. Everything else stays blocked.            │
│  [api.cloudflare.com] [api.github.com] [registry.npmjs.org] │  read-only chips, wrap, gap X1_5
│  ⚠ Risk: Ana can send and receive data from these sites.   │
```

- Chips: at most 8 shown; more → a ninth chip "+N more" that opens the full list inline (same card, no popover).
  Each chip truncates in the **middle-left** (`…evil.example`), keeping the domain end visible, as the server does.
- Sections are separated by the column gap only; no dividers, no inner cards (opaque card, no decor).
- No AI icons. The only icon is the risk mark.

### Rules

- **Reason**: shown inside typographic quotes, labelled "{agent}'s reason", never as Zorel's own sentence. Empty reason:
  the block is hidden (the server requires one, so this is a fallback).
- **From → to**: for full access, the agent's current level and the new one, by their catalog names. If the chat's own
  access is above the agent's (chat set to full), the card still shows the agent's level; no extra text.
- **Approve button**: verb by request (`Give full access` / `Allow sites`), Primary solid, rightmost. Only the card in
  focus carries Primary (the current `focus` rule); others use Secondary.
- **Full access is never approved by Enter.** The card takes no default action on Enter; the person presses or tabs to
  the button and presses Space/Enter on it. Sites follow the normal card behaviour.
- **No "Always allow"** on either.
- The link "Tools and access" opens the agent page on that tab (`#/agent/<id>?tab=tools`), in the drawer when the card
  is in a chat.

## States

| state | what shows |
|---|---|
| pending | the card above |
| deciding (after a press) | both buttons disabled; the pressed one shows the button's own loader; the card stays until the engine answers |
| decision failed (network) | the buttons come back; under the actions, Small `p.danger`: `approval.access.failed`; nothing changed |
| approved | receipt (below) |
| denied | receipt (below) |
| expired | receipt (below) |
| already granted while waiting (level changed on the agent page) | approve still works; the engine applies to the agent as it is now; the receipt says what is now in place |

## Layout: receipt (timeline)

Existing receipt row, same mark, word and title; one more line under the title (Small muted) and the link.

| outcome | mark | word | title (`receipt_title`) | line |
|---|---|---|---|---|
| approved, full | CircleCheck `success` | Allowed | Full access for Ana | Ana goes on by herself with the new access. · Tools and access |
| approved, sites | CircleCheck `success` | Allowed | 3 sites allowed for Ana | api.cloudflare.com, api.github.com, +1 · Tools and access |
| denied | CircleX `text_muted` | Denied | Full access for Ana / 3 sites for Ana | Ana goes on with the access she has. |
| expired | Clock `text_muted` | Expired | (same) | The request expired. Ana goes on with the access she has. |

Pronouns: the catalog has no grammatical gender for agents, so the copy uses the agent's name, never "she/he/ela/ele".
(The diagrams above use "she" only to read naturally; the strings below don't.)

## Agent page › Tools and access: Allowed sites

Where the access goes back. A new group under "Always allowed", same `rows_card` pattern:

- Title (`layout::heading`): **Allowed sites**. Hint (`field::hint`): "Network beyond what Zorel allows. Only takes
  effect where agents run in a sandbox (macOS and Linux)."
- Removable chips (`Chip` with ×, accessible name "Stop allowing {host}"). Removing saves at once, as "Always allowed".
- Hidden when the list is empty.
- On a computer without a sandbox, the hint reads instead: "This computer runs agents without a sandbox, so this list
  has no effect here."
- The level (Ask first / Workspace / Full access) is the existing selector on the same tab: that's where full access
  goes back.

## Accessibility (WCAG AA)

- The card is a group whose accessible name is its title; the reason block's name is "{agent}'s reason".
- Risk is icon **and** text; `p.warning` on the surface is decorative only (text stays `text_secondary`, AA).
- Focus order: Show all → Tools and access link → Open the chat → Deny → approve. Visible focus ring on all.
- Targets ≥ 44 px hit area (Size::Sm buttons keep their padded hit area; chips' × as on the agent page).
- The host list is announced with its count ("3 sites: …"). Chips read their full host, not the truncated text.
- Reduced motion: the card appears and becomes a receipt without the spring (existing card motion honours it).

## Responsive

- Card width follows its container (chat column, Pending, Home). Below 420 px: the actions row wraps; "Open the chat"
  goes on its own line, Deny and approve share the next line, approve last.
- Chips wrap; the reason clamps at 4 lines at any width.

## Microcopy

Keys under `approval.access.*` (card and receipt) and `agent.perm.hosts*` (agent page), plus the server's
`approval.titles.*` / `consequences.*` / `actions.*`. `{agent}` is the agent's name, `{n}` a count (plural helper).

| key | pt-BR | en |
|---|---|---|
| approval.titles.accessFull | ganhar acesso total | get full access |
| approval.titles.accessHosts | acessar {n} sites | reach {n} sites |
| approval.access.titleFull | {agent} pede acesso total | {agent} asks for full access |
| approval.access.titleHosts | {agent} pede para acessar {n} sites (1: "1 site") | {agent} asks to reach {n} sites (1: "1 site") |
| approval.access.reason | Motivo de {agent} | {agent}'s reason |
| approval.access.showAll | Mostrar tudo | Show all |
| approval.access.changes | O que muda | What changes |
| approval.access.fromTo | {from} → {to} | {from} → {to} |
| approval.consequences.accessFull | {agent} passa a editar e apagar arquivos em qualquer pasta, rodar qualquer comando e acessar a internet, sem perguntar. | {agent} will edit and delete files in any folder, run any command and go online, without asking. |
| approval.consequences.accessHosts | A rede de {agent} passa a alcançar estes sites, além do que já alcança. O resto continua bloqueado. | {agent}'s network can reach these sites, besides what it already reaches. Everything else stays blocked. |
| approval.access.riskFull | Risco: o computador inteiro e os seus logins (GitHub, Cloudflare e outros) ficam ao alcance deste agente. | Risk: the whole computer and your sign-ins (GitHub, Cloudflare and others) come within this agent's reach. |
| approval.access.riskHosts | Risco: {agent} pode enviar e receber dados desses sites. | Risk: {agent} can send and receive data from these sites. |
| approval.access.undo | Dá para voltar atrás na página de {agent}, em {link}. | You can take it back on {agent}'s page, in {link}. |
| approval.access.undoLink | Ferramentas e acesso | Tools and access |
| approval.access.more | +{n} | +{n} more |
| approval.actions.giveFull | Dar acesso total | Give full access |
| approval.actions.allowSites | Liberar sites | Allow sites |
| approval.access.failed | Não deu para registrar sua decisão. Nada mudou; tente de novo. | Your decision didn't go through. Nothing changed; try again. |
| approval.access.receiptFull | Acesso total para {agent} | Full access for {agent} |
| approval.access.receiptHosts | {n} sites liberados para {agent} | {n} sites allowed for {agent} |
| approval.access.receiptHostsDenied | {n} sites para {agent} | {n} sites for {agent} |
| approval.access.goesOn | {agent} continua sozinho com o acesso novo. | {agent} goes on with the new access. |
| approval.access.keeps | {agent} segue com o acesso que já tem. | {agent} goes on with the access it has. |
| approval.access.expired | O pedido expirou. {agent} segue com o acesso que já tem. | The request expired. {agent} goes on with the access it has. |
| agent.perm.hostsTitle | Sites liberados | Allowed sites |
| agent.perm.hostsHint | Rede além do que o Zorel libera. Só vale onde os agentes rodam em sandbox (macOS e Linux). | Network beyond what Zorel allows. Only takes effect where agents run in a sandbox (macOS and Linux). |
| agent.perm.hostsNoSandbox | Este computador roda os agentes sem sandbox, então esta lista não tem efeito aqui. | This computer runs agents without a sandbox, so this list has no effect here. |
| agent.perm.removeHost | Deixar de liberar {host} | Stop allowing {host} |

Notes on copy:
- pt-BR avoids gendered pronouns for agents ("continua sozinho" agrees with "agente"; reads fine for any name).
- "Negar" / "Negado" stay as the existing deny words (`approval.deny`, `approval.denied`), for consistency with every
  other card, instead of introducing "Recusar".

## Acceptance criteria

1. A `full` request shows the card with: the agent's name in the title, the agent's reason as a labelled quote, the
   level change `<current> → Full access`, the consequence sentence, the risk line with the mark, and the undo line
   with a working link to the agent page on Tools and access.
2. A `hosts` request shows every new host as a chip (ASCII/punycode, middle-left truncation, full host as the
   accessible name); more than 8 collapse to "+N more", which expands inline.
3. No word on the card except the quoted reason comes from the agent: title, consequence, risk and button come from
   the catalog through the structured proposal (a test feeds a reason that tries to read as Zorel's text and checks it
   only appears inside the reason block).
4. Approve reads `Give full access` / `Allow sites`, Primary solid, rightmost; Deny is Secondary; there's no "Always
   allow"; Enter alone never approves a full-access card.
5. After a decision, the receipt matches the table (approved / denied / expired), including the extra line; approved
   shows the link to Tools and access.
6. The agent page shows **Allowed sites** with removable chips when the list isn't empty, and the no-sandbox hint on
   computers without one. Removing a chip saves and the next turn of that agent can't reach the host.
7. pt-BR and en strings exist in `packages/i18n`; `check:i18n` and `check-native-ui` pass; no literal px or colour.
8. Keyboard: every control reachable in the stated order with a visible focus ring; risk readable without colour.
9. At 360–420 px the actions wrap as described and nothing overflows.

## Out of scope

- Detecting the block and the agent's prompt rule (Backend).
- An app-wide banner for blocked commands: the card in the chat is the one place.
- Requests for `files` or `apps` as separate kinds: blocked files or app launches ask for `full`, as decided by the
  Tech Leader.
