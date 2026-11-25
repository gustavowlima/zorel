# 028 — Custom connector dialog: auth, headers, paste JSON, edit

Decision page: "Conectores personalizados: autenticação, cabeçalhos, JSON e edição".
Code: `apps/desktop/src/screens/settings/servers.rs` (`custom_connector_dialog`, `Connectors::row`), used by
Settings › Connectors and the project's Connectors tab (`screens/project/tools.rs`).

## Goal

Add a remote connector that needs a token or OAuth, paste the `mcpServers` block other apps use, and fix a connector
after it exists. One dialog, three entry points: **Add**, **Add from pasted JSON** (same dialog, filled) and **Edit**.

Non-goals: several connectors from one paste, editing catalog connectors (`catalog_of(s).is_some()`), showing a
stored secret.

## Reuse (no new components or tokens)

`ui::dialog::sheet` (Width::Lg), `Segmented`, `drawer::field`, `field::frame` + `Input`, `field::area` + `Textarea`,
`Button` (Ghost / Primary, Size::Sm), `space::*`, `TypeScale::Small`, palette `text_muted` / `danger`.

## Layout (top to bottom)

```
┌ Adicionar conector personalizado ───────────────────────── ┐
│ [ Local | Remoto ]                          Colar JSON ⧉  │  ← row: type left, ghost button right (Add only)
│ (error or "Preenchido a partir do JSON…", small, one line)│
│ Nome        [ doop                                    ]   │
│ URL         [ https://design…/mcp                     ]   │  Local: "Comando"
│ Autenticação [ Nenhuma | Chave ou token | OAuth ]         │  Remote only
│ Cabeçalhos  [ Authorization=Bearer dpk_…              ]   │  Remote + "Chave ou token"; Local: "Variáveis de ambiente"
│   hint (small, muted)                                     │
│ O que cada modo significa (unchanged)                     │
│                                    [Cancelar] [Adicionar] │
└───────────────────────────────────────────────────────────┘
```

Field order never changes between modes; fields only appear or hide, so the eye doesn't re-scan.

## Authentication (Remote only)

Segmented `mcp.auth`, three options, under URL:

| Option | Secrets field | Payload | Hint under the selector |
|---|---|---|---|
| Nenhuma (default) | hidden | `auth: "none"`, `env: {}` | — |
| Chave ou token | "Cabeçalhos" textarea | `auth: "none"`, `env` = header lines | `mcp.headersHint` |
| OAuth | hidden | `auth: "oauth"`, `env: {}` | `mcp.oauthHint` |

Local: no selector; the textarea is "Variáveis de ambiente" (`mcp.env`, `mcp.envHint`), as today.

Edit opens on: `auth == oauth` → OAuth; else `envKeys` not empty → Chave ou token; else Nenhuma.

After creating an OAuth connector the row already shows "Entrar" (`providers.signInAction`); nothing new there.

## Secrets in Edit (names only, never values)

The same textarea, prefilled with one `NAME=` line per `envKeys` entry (empty value). Rules, stated in the hint
`mcp.secretsKeptHint` under the field:

- `NAME=` (empty) → keep the stored value.
- `NAME=value` → replace it.
- Line deleted → remove that secret.
- New line → add.

Payload: `env` with **every** remaining name; `""` means keep. Switching auth to Nenhuma or OAuth sends `env: {}`
(all stored headers removed); the hint then reads `mcp.secretsDropHint`.

**Backend dependency:** today PATCH `env` overwrites the whole keychain entry, so `""` would wipe the token. The
server must merge: for each name in `env`, `""` keeps the stored value, any other value replaces; names absent from
`env` are deleted. A test covers "edit name only, token survives".

## Paste JSON

Ghost button "Colar JSON" (`mcp.pasteJson`), right of the type selector, Add mode only (in Edit it would overwrite a
connector's identity; out of scope). One click reads the clipboard (`cx.read_from_clipboard`), parses, fills the form.
No extra textarea: the person already copied the block.

Accepted shapes (Rust parser in the client, with unit tests per shape and per error):
1. `{"mcpServers": {"<name>": {...}}}` (Claude, Cursor).
2. `{"<name>": {...}}` (the inner object alone).
3. `{...}` one server without a name → Name stays empty, focus goes to Name.

Mapping of one server object:
- `url` present (any `type`: `http`, `streamable-http`, `sse`) → Remote, URL.
- `command` present → Local, `command` + `args` joined by spaces into "Comando"; `env` → lines.
- `headers` → "Cabeçalhos" lines and auth = "Chave ou token". No headers → Nenhuma.
- Unknown keys ignored.

Feedback, one line under the type row (`TypeScale::Small`, `role=alert` for errors):

| Case | Color | Key |
|---|---|---|
| Filled | text_muted | `mcp.pasted` |
| Filled, more than one server in the block (first one taken) | text_muted | `mcp.pastedFirst` |
| Clipboard empty or not JSON | danger | `mcp.pasteNotJson` |
| JSON without any server object | danger | `mcp.pasteNoServer` |
| Server with neither `url` nor `command` | danger | `mcp.pasteNoTarget` |
| A header / variable name the server rejects (`^[A-Za-z_][A-Za-z0-9_-]*$`) | danger | `mcp.pasteBadKey` |

On error nothing in the form changes. The message clears on the next edit of any field.

## Edit

- Row action: ghost Sm button "Editar" (`common.edit`) between "Testar" and "Remover", only on custom connectors
  (catalog connectors keep their own screen). Order: `[Entrar] [Testar] [Editar] [Remover]`.
- Dialog title `mcp.editTitle` ("Editar %{name}"); primary `common.save`, disabled until a field changed and the form
  is valid (name and URL/command not empty). Esc / Cancelar closes without saving.
- Type, name, URL/command, auth and secrets are editable. Mode and on/off stay in the row.
- Send only the changed fields in the PATCH.
- Warning hint under URL (`mcp.oauthResetHint`, text_muted), shown when the connector is OAuth today and the URL
  changed or the auth leaves OAuth: the stored login is erased and the person signs in again.
- Failure: existing toast `mcp.updateFailed`; the dialog stays open with the values typed.

## States

- Add: Primary disabled until Name + URL/Comando are filled (as today).
- Saving: Primary shows the loading state of `Button` (no double submit); the dialog closes on success.
- Error from the server on Add / Save: existing toasts (`mcp.addFailed`, `mcp.updateFailed`), dialog stays open.
- Empty list: unchanged (`mcp.empty`, scene without face per the small-empty rule).

## Accessibility

- Every field keeps its visible label through `drawer::field`; the segmented controls have names (`mcp.type`,
  `mcp.auth`).
- Paste feedback is a live region (`role=alert` on errors); focus stays on "Colar JSON" after an error and moves to the
  first empty field (usually Name) after success.
- Tab order: type → Colar JSON → Name → URL → Autenticação → Cabeçalhos → Cancelar → Primary.
- Danger text on the dialog surface meets AA (existing token).

## Copy

| Key | pt-BR | en |
|---|---|---|
| `mcp.auth` | Autenticação | Authentication |
| `mcp.auths.none` | Nenhuma | None |
| `mcp.auths.headers` | Chave ou token | Key or token |
| `mcp.auths.oauth` | OAuth | OAuth |
| `mcp.headers` (change) | Cabeçalhos | Headers |
| `mcp.headersHint` | NOME=valor, um por linha. Ex.: Authorization=Bearer seu-token. Os valores vão para o chaveiro do sistema. | NAME=value, one per line. E.g. Authorization=Bearer your-token. Values go to the system keychain. |
| `mcp.oauthHint` | Depois de adicionar, clique em Entrar no conector para autorizar pelo navegador. | After adding it, click Sign in on the connector to authorize in your browser. |
| `mcp.secretsKeptHint` | Os valores guardados não aparecem. Deixe em branco para manter, escreva um novo para trocar ou apague a linha para remover. | Stored values aren't shown. Leave blank to keep, type a new one to replace, or delete the line to remove it. |
| `mcp.secretsDropHint` | Ao salvar, os cabeçalhos guardados são apagados. | Saving deletes the stored headers. |
| `mcp.oauthResetHint` | Ao salvar, o login atual é apagado. Depois, clique em Entrar de novo. | Saving signs you out of this connector. Click Sign in again afterwards. |
| `mcp.editTitle` | Editar %{name} | Edit %{name} |
| `mcp.pasteJson` | Colar JSON | Paste JSON |
| `mcp.pasted` | Preenchido a partir do JSON. Confira antes de adicionar. | Filled in from the JSON. Check it before adding. |
| `mcp.pastedFirst` | O JSON tem %{count} conectores. Preenchemos “%{name}”; adicione os outros depois. | The JSON has %{count} connectors. We filled in “%{name}”; add the others afterwards. |
| `mcp.pasteNotJson` | O que está copiado não é um JSON válido. Copie o bloco mcpServers inteiro e tente de novo. | What you copied isn't valid JSON. Copy the whole mcpServers block and try again. |
| `mcp.pasteNoServer` | Nenhum conector nesse JSON. O formato esperado é {"mcpServers": {"nome": {…}}}. | No connector in that JSON. Expected {"mcpServers": {"name": {…}}}. |
| `mcp.pasteNoTarget` | “%{name}” não tem url nem command. | “%{name}” has neither a url nor a command. |
| `mcp.pasteBadKey` | “%{key}” não serve como nome. Use letras, números, _ e -. | “%{key}” can't be used as a name. Use letters, numbers, _ and -. |

Unchanged and reused: `mcp.type`, `mcp.local`, `mcp.remote`, `mcp.name`, `mcp.url`, `mcp.command`, `mcp.env`,
`mcp.envHint`, `mcp.add`, `settings.addCustom`, `common.edit`, `common.save`, `common.cancel`,
`providers.signInAction`. `mcp.urlHint` stays the URL placeholder.

## Acceptance

1. Pasting the user's `doop` block fills: Remoto, `doop`, the URL, auth "Chave ou token", `Authorization=Bearer dpk_…`.
   Adicionar creates it; the token is in the keychain, never in the list response or audit.
2. Remote + OAuth creates `auth: "oauth"` with no headers; the row shows Entrar.
3. Edit of `doop` shows `Authorization=` with no value; renaming only and saving keeps the token (Testar still works).
4. Edit with a new `Authorization=Bearer x` replaces it; deleting the line removes it.
5. Changing the URL of an OAuth connector shows `mcp.oauthResetHint`; after saving the row asks to sign in again.
6. Each paste error in the table shows its message and leaves the form untouched.
7. Local still says "Variáveis de ambiente"; Remote with keys says "Cabeçalhos"; no "Headers" left in pt-BR.
8. Catalog connectors have no Editar.
9. Works the same in Settings and in the project's Connectors tab; `check:i18n`, `check:ui` pass.
