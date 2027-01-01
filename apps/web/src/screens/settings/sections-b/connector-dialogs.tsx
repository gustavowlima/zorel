// Settings › Connectors: a connector's tile and test result, a custom server's row, and the dialogs that connect one
// (GitHub's key, "Add a custom connector").
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogForm, Field, fieldLabelStyles, IconButton, Menu, Segmented, SettingRow, Switch, cx } from "@zorel/ui"
import { Check, Clock, Close, ExternalLink, Globe, Laptop, Paste, Plus, Warning } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { address, hiddenInReadMode, isRemote, MODES, parsePasted, type CatalogEntry, type Kind, type Mode, type NewConnector, type RowState, type Tested } from "./rules/connectors"
import { m } from "./connector-messages"
import { LogoTile } from "../../../components/logo-tile"
import { MONO } from "../parts"
import { shell } from "./shell"
import { Badge, FieldBlock, Muted, Status } from "./ui"
import type { McpServer } from "./types"

/** The colour of a tool class's badge: a tool that writes is amber, one that touches sensitive data red. */
const TOOL_CLASS_TONE: Record<string, string> = { write: "text-warning", sensitive: "text-danger" }

/** A connector's tile: its logo when Zorel ships one, else its initial. */
export const Mark = ({ name, id, size = "md" }: { name: string; id?: string; size?: "md" | "lg" }) => <LogoTile kind="connectors" name={name} ids={[id]} className={cx("inline-flex flex-none items-center justify-center bg-control font-semibold text-fg-secondary", size === "lg" ? "size-16 rounded-block" : "size-9 rounded-item")} />

/** What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, on a read-only server, is dimmed and says so. */
export function TestedView({ result, readOnly }: { result: Tested; readOnly: boolean }) {
  if (result.kind === "checking") return <p className="py-3 text-fg-muted" role="status">{t("common.checking")}</p>
  if (result.kind === "failed") return <p className="py-3 text-danger" role="alert">{t("mcp.failed", { error: result.error })}</p>
  return (
    <div className="flex flex-col gap-1 py-2">
      {result.tools.map((tool) => {
        const hidden = hiddenInReadMode(readOnly, tool.cls)
        return (
          <div key={tool.name} className="flex items-center gap-2">
            <Badge className={TOOL_CLASS_TONE[tool.cls]}>{t(`mcp.cls.${tool.cls}` as const)}</Badge>
            <span className={cx("flex-none text-small", MONO, hidden && "text-fg-dim")}>{tool.name}</span>
            <span className="min-w-0 flex-1 truncate text-small text-fg-muted">{tool.description}</span>
            {hidden && <Muted>{t("mcp.hiddenInReadMode")}</Muted>}
          </div>
        )
      })}
    </div>
  )
}

/** Where a connector stands, over what it may do: the same two lines on every connected row. On a phone they start the line under the name; with more than one button after them, they have it whole. */
export function ConnectorState({ state, account, mode }: { state: RowState; account?: string | undefined; mode: Mode }) {
  return (
    <FieldBlock className={cx("items-end gap-0 phone:mr-auto phone:items-start", state !== "connected" && "phone:w-full")}>
      {state === "waiting" && <Status tone="wait" icon={<Clock size={16} aria-hidden />}>{t("connectors.waiting")}</Status>}
      {(state === "attention" || state === "notSignedIn") && <Status tone="warn" icon={<Warning size={16} aria-hidden />}>{state === "attention" ? t("connectors.attention") : t("connectors.notSignedIn")}</Status>}
      {state === "connected" && <Status tone="ok" icon={<Check size={16} aria-hidden />}>{account ?? t("connectors.connected")}</Status>}
      <Muted>{t(`mcp.modes.${mode}` as const)}</Muted>
    </FieldBlock>
  )
}

/** On a phone, a connected row's state and buttons take a line of their own, in line with its name (past the 36px mark and its gap). */
export const CONTROL_LINE = "phone:[&>.zr-set-control]:w-full phone:[&>.zr-set-control]:pl-12"

/** The access modes as menu rows, the one in use checked. */
export const modeEntries = (mode: Mode) => MODES.map((id) => ({ id: `mode:${id}`, label: t(`mcp.modes.${id}` as const), checked: id === mode }))

/** A server the person added: the catalog row's shape, plus the switch that turns it off without removing it. */
export function CustomRow({ server: s, state, tested, badge, onPatch, onTest, onSignIn, onConnectKey, onCancel, onRemove }: { server: McpServer; state: RowState; tested: Tested | undefined; badge?: ReactNode; onConnectKey?: () => void; onPatch?: (c: { enabled?: boolean; mode?: Mode }) => void; onTest: () => void; onSignIn: () => void; onCancel: () => void; onRemove?: () => void }) {
  const attention = state === "attention" || state === "notSignedIn"
  const entries = [
    ...(onPatch ? [...modeEntries(s.mode), { type: "separator" as const }] : []),
    { id: "test", label: t("connectors.test") },
    ...(s.auth === "oauth" && !attention ? [{ id: "reconnect", label: t("connectors.reconnect") }] : []),
    ...(onRemove ? [{ id: "remove", label: t("common.remove"), danger: true }] : [])
  ]
  return (
    <div data-testid={`mcp-${s.id}`}>
      <SettingRow
        className={CONTROL_LINE}
        lead={<Mark name={s.name} />}
        anchor={s.name}
        title={<span className="flex items-center gap-2">{s.name}{badge}</span>}
        hint={<span className={cx("block truncate", MONO)} title={address(s)}>{address(s)}</span>}
        actions={s.mode === "auto" && <Muted>{t("mcp.modeHints.auto")}</Muted>}
        control={
          <>
            {s.enabled && <ConnectorState state={state} mode={s.mode} />}
            {state === "waiting" && <Button size="sm" onPress={onCancel}>{t("common.cancel")}</Button>}
            {onConnectKey ? (
              <Button variant="primary" size="sm" onPress={onConnectKey} data-testid={`mcp-key-${s.id}`}>{m("connectKey")}</Button>
            ) : s.auth === "oauth" && attention ? (
              <Button variant="primary" size="sm" onPress={onSignIn} data-testid={`mcp-sign-${s.id}`}>{t("providers.signInAction")}</Button>
            ) : null}
            <Menu
              trigger={<Button size="sm" data-testid={`mcp-gear-${s.id}`}>{t("connectors.manage")}</Button>}
              items={entries}
              onAction={(id) => {
                if (id.startsWith("mode:")) onPatch?.({ mode: id.slice(5) as Mode })
                else if (id === "test") onTest()
                else if (id === "reconnect") onSignIn()
                else onRemove?.()
              }}
            />
            <Switch isSelected={s.enabled} isDisabled={!onPatch} onChange={(enabled) => onPatch?.({ enabled })} aria-label={t("mcp.enabled", { name: s.name })}>{""}</Switch>
          </>
        }
      />
      {tested && <TestedView result={tested} readOnly={s.mode === "read"} />}
    </div>
  )
}

/** The head of a dialog about one connector: its tile, the title and a line on what happens next. */
export const connectorHead = (name: string, id: string | undefined, line: string) => (title: ReactNode) => (
  <div className="flex items-center gap-3">
    <Mark name={name} {...(id ? { id } : {})} />
    <div className="flex min-w-0 flex-col gap-0.5">
      {title}
      <Muted>{line}</Muted>
    </div>
  </div>
)

/** A connector that takes keys (headers or variables): each person fills theirs, one masked field per name it needs. */
export function KeysDialog({ server, onClose, onConnect }: { server: McpServer; onClose: () => void; onConnect: (env: Record<string, string>) => void }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = server.envKeys.every((k) => (values[k] ?? "").trim() !== "")
  return (
    <Dialog title={m("keysTitle", { name: server.name })} header={connectorHead(server.name, undefined, m("keysWhy"))} isOpen onClose={onClose}>
      <DialogForm
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onConnect(Object.fromEntries(server.envKeys.map((k) => [k, (values[k] ?? "").trim()])))
        }}
      >
        {server.envKeys.map((k, i) => <Field key={k} autoFocus={i === 0} type="password" label={k} placeholder={m("valuePlaceholder")} value={values[k] ?? ""} onChange={(v) => setValues((prev) => ({ ...prev, [k]: v }))} />)}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready} data-testid={`keys-go-${server.id}`}>{t("connectors.connect")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

/** The name of an account, and what it is for; or that another one has it. Short: it goes in the name of every tool, which has 64 characters. */
export function AccountField({ value, onChange, used }: { value: string; onChange: (v: string) => void; used: boolean }) {
  return <Field autoFocus label={m("accountName")} placeholder={m("accountPlaceholder")} maxLength={20} value={value} onChange={onChange} {...(used ? { error: m("accountTaken") } : { description: m("accountWhy") })} />
}

/** Connects an account: its key in a masked field (GitHub) with where to make one, and, for one more account of a service (`taken`), what to call it. */
export function TokenDialog({ entry, why, taken, onClose, onConnect }: { entry: CatalogEntry; /** What the key is for, where it isn't a repository's. */ why?: string; taken?: (account: string) => boolean; onClose: () => void; onConnect: (token: string, account: string) => void }) {
  const [token, setToken] = useState("")
  const [account, setAccount] = useState("")
  const keyed = entry.auth === "token"
  const used = taken?.(account) ?? false
  const ready = (!keyed || token.trim() !== "") && (!taken || (account.trim() !== "" && !used))
  return (
    <Dialog
      title={taken ? m("addAccountName", { name: entry.name }) : t("connectors.connectTitle", { name: entry.name })}
      header={connectorHead(entry.name, entry.id, keyed ? (why ?? t("connectors.tokenWhy", { name: entry.name })) : m("accountBrowser", { name: entry.name }))}
      isOpen
      onClose={onClose}
    >
      <DialogForm
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onConnect(token.trim(), account.trim())
        }}
      >
        {taken && <AccountField value={account} onChange={setAccount} used={used} />}
        {keyed && <Field autoFocus={!taken} type="password" label={t("connectors.token", { name: entry.name })} placeholder={t("connectors.tokenPaste")} value={token} onChange={setToken} />}
        {entry.tokenUrl && (
          <Button size="sm" className="self-start" onPress={() => void shell.openUrl(entry.tokenUrl!)} data-testid={`token-make-${entry.id}`}>
            <ExternalLink size={16} aria-hidden />
            {t("connectors.createToken")}
          </Button>
        )}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready} data-testid={`token-go-${entry.id}`}>{t("connectors.connect")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}

/** NAME=value lines as rows: a name, its masked value, and an X. A pasted .env fills one row per line. */
function PairsField({ label, add, hint, value, onChange }: { label: string; add: string; hint: string; value: string; onChange: (lines: string) => void }) {
  const rows = value === "" ? [] : value.split("\n")
  const put = (i: number, ...lines: string[]) => onChange(rows.toSpliced(i, 1, ...lines).join("\n"))
  return (
    <fieldset aria-label={label} className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
      <div className="flex min-h-(--control-h-sm) items-center justify-between gap-3">
        <span className={fieldLabelStyles}>{label}</span>
        <Button variant="ghost" size="sm" onPress={() => onChange([...rows, "="].join("\n"))} data-testid="mcp-pair-add"><Plus size={16} aria-hidden />{add}</Button>
      </div>
      {rows.map((row, i) => {
        const at = row.indexOf("=")
        const name = at < 0 ? row : row.slice(0, at)
        const secret = at < 0 ? "" : row.slice(at + 1)
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a row is a line of the text, it has no id and is controlled
          <div key={i} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-center gap-2 phone:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <Field
              hideLabel
              label={m("pairName", { n: i + 1 })}
              placeholder={m("namePlaceholder")}
              inputClassName={MONO}
              value={name}
              onChange={(v) => put(i, `${v.replaceAll("=", "")}=${secret}`)}
              onPaste={(e) => {
                const lines = e.clipboardData.getData("text").split(/\r?\n/).map((l) => l.trim()).filter((l) => l.includes("=") && !l.startsWith("#"))
                if (lines.length === 0) return
                e.preventDefault()
                put(i, ...lines)
              }}
            />
            <Field hideLabel type="password" autoComplete="off" label={m("pairValue", { n: i + 1 })} placeholder={m("valuePlaceholder")} value={secret} onChange={(v) => put(i, `${name}=${v}`)} />
            <IconButton icon={Close} label={m("pairRemove", { n: i + 1 })} onPress={() => put(i)} />
          </div>
        )
      })}
      <Muted>{hint}</Muted>
    </fieldset>
  )
}

const WAYS_IN = [{ id: "open", hint: "openHint" }, { id: "key", hint: "keyHint" }, { id: "oauth", hint: "signInHint" }] as const

/** "Add a custom connector": any MCP server, local (a command) or remote (a URL), its name, the environment it needs (secrets go to the system keychain).
 * `initial`: what an agent asked to connect, to check before adding. `mayRun`: may this person add one that is a command. */
export function CustomDialog({ initial, mayRun, onClose, onAdd }: { initial?: NewConnector | undefined; mayRun: boolean; onClose: () => void; onAdd: (c: NewConnector) => void }) {
  const [form, setForm] = useState<NewConnector>(initial ?? { kind: mayRun ? "local" : "open", name: "", target: "", env: "" })
  const [pasteNote, setPasteNote] = useState<{ ok: boolean; text: string } | undefined>()
  const [refused, setRefused] = useState(0)
  const { kind } = form
  const remote = isRemote(kind)
  const set = (change: Partial<NewConnector>) => setForm((f) => ({ ...f, ...change }))
  // A key goes in a header, nearly always this one: its row is there to fill.
  const setKind = (next: Kind) => set({ kind: next, env: next === "key" && form.env === "" ? "Authorization=" : next === "local" && form.env === "Authorization=" ? "" : form.env })
  const paste = async () => {
    let text = ""
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // No clipboard access: the same refusal as a copy that is not JSON.
    }
    const found = parsePasted(text)
    const barred = found?.kind === "local" && !mayRun
    if (found && !barred) setForm(found)
    setPasteNote(barred ? { ok: false, text: m("onlyAdminRuns") } : found ? { ok: true, text: t("mcp.pasteFilled") } : { ok: false, text: t("mcp.pasteBad") })
  }
  const target = form.target.trim()
  const badUrl = remote && !(/^https?:\/\//i.test(target) && URL.canParse(target))
  const ready = form.name.trim() !== "" && target !== ""
  const way = WAYS_IN.find((w) => w.id === kind)
  return (
    <Dialog
      title={t("settings.addCustom")}
      isOpen
      onClose={onClose}
      size="lg"
      header={(title) => (
        <div className="flex items-start justify-between gap-3 phone:flex-col">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title}
            <Muted>{m("customWhy")}</Muted>
          </div>
          <Button size="sm" className="flex-none" onPress={() => void paste()} data-testid="mcp-paste-json"><Paste size={16} aria-hidden />{t("mcp.pasteJson")}</Button>
        </div>
      )}
    >
      <DialogForm
        onSubmit={(e) => {
          e.preventDefault()
          if (!ready) return
          if (badUrl) setRefused((n) => n + 1)
          else onAdd({ ...form, name: form.name.trim(), target })
        }}
      >
        {pasteNote && <span className={cx("text-small", pasteNote.ok ? "text-fg-muted" : "text-danger")} role={pasteNote.ok ? "status" : "alert"}>{pasteNote.text}</span>}
        <FieldBlock className="items-start gap-1.5">
          <span className={fieldLabelStyles}>{m("where")}</span>
          {mayRun && <Segmented
            label={m("where")}
            options={[{ id: "local", label: m("whereLocal"), icon: Laptop }, { id: "remote", label: m("whereRemote"), icon: Globe }]}
            value={remote ? "remote" : "local"}
            onChange={(id) => {
              setRefused(0)
              setKind(id === "local" ? "local" : remote ? kind : "open")
            }}
          />}
          <Muted>{!mayRun ? m("onlyAdminRuns") : remote ? m("whereRemoteHint") : m("whereLocalHint")}</Muted>
        </FieldBlock>
        <Field autoFocus label={t("mcp.name")} placeholder={t("mcp.namePlaceholder")} value={form.name} onChange={(name) => set({ name })} />
        <Field
          key={remote ? "url" : "command"}
          label={remote ? m("address") : t("mcp.command")}
          placeholder={remote ? "https://mcp.example.com/mcp" : "bunx @modelcontextprotocol/server-filesystem ~/dev"}
          inputClassName={MONO}
          value={form.target}
          onChange={(value) => (setRefused(0), set({ target: value }))}
          shake={refused}
          {...(refused > 0 && badUrl ? { error: m("addressBad") } : {})}
        />
        {way && (
          <FieldBlock className="items-start gap-1.5">
            <span className={fieldLabelStyles}>{m("wayIn")}</span>
            <Segmented label={m("wayIn")} options={[{ id: "open", label: m("wayOpen") }, { id: "key", label: m("wayKey") }, { id: "oauth", label: m("wayAccount") }]} value={kind} onChange={(id) => setKind(id as Kind)} />
            <Muted>{m(way.hint)}</Muted>
          </FieldBlock>
        )}
        {(kind === "local" || kind === "key") && <PairsField label={remote ? t("mcp.headers") : t("mcp.env")} add={remote ? m("addHeader") : m("addVariable")} hint={remote ? m("headersHint") : m("pairsHint")} value={form.env} onChange={(env) => set({ env })} />}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready} data-testid="mcp-create">{t("mcp.add")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
