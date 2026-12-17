# 048 Vault (logins an agent uses without seeing them)

Status: approved by the owner on 2026-12-15 with the recommendations V1 to V4; built the same day (the four steps of "Order").

## Goal

A person saves a site's login once and says which agents may use it. An agent then signs in to that site without the
password ever reaching the model, the chat, a log or a tool result.

Not a goal: hiding the account from the agent. An agent that signs in can act in that account. The vault protects the
password, not what is done after it.

## Before this spec

- **Page reading (done 2026-12-15).** `readPage` (`apps/server/src/browser-tools.ts`) hides password and card fields from
  `browser_snapshot`. Before it, a password typed by a person could reach the model.
- **Secret values.** `Secrets` (`secrets.ts`) keeps them in the system keychain (desktop) or in `vault.json`, sealed with
  AES-256-GCM under `vault.key` (a server without a keychain). Each value is registered with `mask`
  (`observability.ts`), which the logger uses.
- **Saved sign-ins.** Each agent has its own browser profile (per person on a team server, `profileOf`), sealed on disk.
- **The data folder is closed to agents.** Below full access, the sandbox refuses to read it (`engines/fs-scope.ts`,
  `denyRead`). An agent with **full access** runs commands as the same user and has no such wall.
- **Missing:** a place for a person's logins, a rule for who uses them, and a way to type one without the model.

## Rules

1. **The model never gets a value.** Not in an argument, a result, an error, a step, an approval card or an event. Tools
   speak of an item by id, and show its name, site and username.
2. **A saved value never comes back.** No route returns it, to anyone. The screen says that a password is saved; changing
   it means typing a new one.
3. **An item is its owner's.** It is used only in a turn that its owner started (`ctx.person`), by an agent on its list.
   A new item starts with no agents. The check runs on every use, never from a cache.
4. **Only on its own site.** A value is typed only when the **frame that holds the field** (not just the page) has the
   item's exact origin: scheme, host and port. Only https, except localhost.
5. **Only into a password field**, and the username only into a text or e-mail field of the same frame. The field is held
   as an element handle from the check to the typing, so a page that navigates in between fails instead of receiving it.
6. **No second factor is stored.** For a code, the agent asks the person to take the browser, as today.
7. **Every use is recorded:** item, agent, chat, site, result and time. Never the value.
8. **Only in a chat nobody but its owner can see.** In a shared chat a teammate could steer the agent or edit a routine,
   and so use a login that is not theirs. For the same reason, never in a browser that a project shares.
9. **With nobody there, only items marked for it** (`unattended`, off by default). Nobody there: a routine (also "Run
   now"), a webhook, a Telegram message. Text from outside always asks first; "Always" does not cover it.
10. **A new address asks for the password again**, so nobody can point a saved password at another site.
11. **A secret field can't be copied, cut or dragged**, also after "show password" turned it into plain text.

## Design

### Data

Table `vault_items`: `id`, `owner_id`, `name`, `origin`, `username`, `agent_ids` (JSON), `unattended`, `created_at`, `updated_at`.
The password is in `Secrets` under `vault:<id>`, never in the database. `Secrets.layer` preloads those
names with the others. Deleting an item deletes its value first; a row without a value is shown as "password missing".

Uses go to the existing audit log (`vault.used`, `vault.created`, `vault.changed`, `vault.deleted`, `vault.refused`,
`vault.signed_out`).

### Agent tools (`turn-tools/vault.ts`)

| Tool | What it does |
|---|---|
| `zorel_vault_list` | Name, site and username of the items this agent may use for this person. |
| `zorel_vault_login {item, password_ref, username_ref?, submit?}` | Types the login into the open page. Refs come from `browser_snapshot`. Answers "Typed", "Typed and submitted" or why not. |
| `zorel_vault_request {site, reason}` | Shows a card in the chat asking the person for that site's login. The answer is only "saved" or "declined". |

- Sites that ask for the username and the password on two pages: the agent types the username with `browser_type` (it is
  not a secret) and calls `zorel_vault_login` with only `password_ref` on the second.
- Every browser tool result also goes through `mask`, so a site that prints the password back does not leak it. `mask`
  ignores values shorter than 6 characters, so the vault refuses passwords that short.
- The agent cannot move a value around: rule 11.
- The panel's picture is already hidden from other people while a password field has focus (`hiddenFrom`).

### Routes

`GET /api/vault` (metadata), `POST /api/vault`, `PATCH /api/vault/:id`, `DELETE /api/vault/:id`,
`GET /api/vault/:id/uses`, `POST /api/vault/:id/sign-out` (an agent, out of the item's site). Each checks that the item
is the person's. The request card posts the password to `POST /api/vault`, never as a chat message,
and answers the card only after the save (a login already saved for that site opens to add the agent). Bodies of these
routes are never logged.

### Screen

**Settings › Vault** ("Cofre"): a list with name, site, username and who uses it; the shared empty state with a scene; a
dialog to add or edit (site, name, username, password). The item's page has a switch per agent, the one for "nobody
there", and its last uses. On the phone, the request card only says to save the login on the computer.

**Taking an agent off an item** stops new sign-ins at once, but the agent's browser may still be signed in. The same
page therefore offers "Sign this agent out of this site", which clears that origin's cookies and storage from its
profile.

### Backups and moving

The workspace export carries the items without their passwords. After an import they show "password missing".

### On a server

The passwords are in a file with its key beside it, so every agent must be kept out of the data folder
(`vaultBlock`, `vault.ts`). The vault is closed (no sign-in, no new password; `GET /api/vault/status` and the screen say
why) while the sandbox can't start, an agent has full access, or an agent may use Codex where it can't be fenced. On
Linux Codex runs behind a fence that hides the data folder (`dataFence`, `engines/bwrap.ts`). Only an owner or admin
gives full access (`mayGiveFull`, `access.ts`): on the agent, on a past version of it, or on an approval card.

Later, with its own spec: agents run as another user of the system, with no access to the data folder at any level.

## What it does not protect from

- An agent acting badly inside an account it may use. Risky clicks still ask (`RISKY`); accounts with few permissions
  are the real limit. The screen says so when an agent is added.
- An agent with **full access**: adding one shows a warning that commands on this computer could reach the vault. On a
  server it could read the passwords already saved, with the key beside them; see "On a server".
- The site itself, or a script running on it: it receives the password, as with any sign-in.
- Someone with access to the computer's user account.

## Owner decisions

| # | Question | Recommendation |
|---|---|---|
| V1 | Does an agent on an item's list ask before each sign-in? | Follow the agent's level: "ask" asks (with "Always"), the others do not. Adding it to the list is already a yes. |
| V2 | May routines sign in with nobody present? | Yes, only with items whose owner turned it on (off by default). Built as rule 9. |
| V3 | Keys for commands in the first version? | No. A command that receives a key can print or send it. |
| V4 | Team items? | Later. First version: personal only. |

## Order

1. Storage, rules and routes, with tests.
2. `zorel_vault_list` and `zorel_vault_login`, tested on a real Chromium.
3. Settings › Vault.
4. `zorel_vault_request` and its card.

Later, each with its own decision: keys, team items, contacts, password managers, import.

## Tests that must exist

- The value appears in no tool result, step, approval, event, log line, route answer or export (one test plants a known
  value and searches all of them).
- Refused: another origin, another port, http, a cross-origin frame inside the right page, a field that is not a
  password, a page that navigates between the check and the typing.
- Refused: an agent off the list, a turn started by someone else, an agent removed while its turn runs.
- A site that shows the password after the sign-in: the agent reads `***`.
- Windows, macOS and Linux: storing and reading a value in each keychain, and the file vault. **Not done yet for the
  keychains**: the tests run with the file vault; the vault adds only names to the storage the API keys already use.
