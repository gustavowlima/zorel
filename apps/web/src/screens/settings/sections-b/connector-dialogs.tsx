// Settings › Connectors: a connector's tile and test result, a custom server's row, and the dialogs that connect one
// (GitHub's key, "Add a custom connector").
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, Menu, Segmented, SettingRow, Switch, cx } from "@zorel/ui"
import { Check, Clock, Paste, ExternalLink, Warning } from "@zorel/icons"
import { useState, type ReactNode } from "react"
import { address, hiddenInReadMode, isRemote, MODES, parsePasted, type CatalogEntry, type Kind, type Mode, type NewConnector, type RowState, type Tested } from "./rules/connectors"
import { m } from "./connector-messages"
import { LogoTile } from "../../../components/logo-tile"
import { MONO } from "../parts"
import { shell } from "./shell"
import { Actions, Badge, FieldBlock, Muted, Status } from "./ui"
import type { McpServer } from "./types"

/** A connector's tile: its logo when Zorel ships one, else its initial. */
/** The colour of a tool class's badge: a tool that writes is amber, one that touches sensitive data red. */
const TOOL_CLASS_TONE: Record<string, string> = { write: "text-warning", sensitive: "text-danger" }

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

/** Where a connector stands, over what it may do: the same two lines on every connected row. */
export function ConnectorState({ state, account, mode }: { state: RowState; account?: string | undefined; mode: Mode }) {
  return (
    <FieldBlock className="items-end gap-0">
      {state === "waiting" && <Status tone="wait" icon={<Clock size={16} aria-hidden />}>{t("connectors.waiting")}</Status>}
      {(state === "attention" || state === "notSignedIn") && <Status tone="warn" icon={<Warning size={16} aria-hidden />}>{state === "attention" ? t("connectors.attention") : t("connectors.notSignedIn")}</Status>}
      {state === "connected" && <Status tone="ok" icon={<Check size={16} aria-hidden />}>{account ?? t("connectors.connected")}</Status>}
      <Muted>{t(`mcp.modes.${mode}` as const)}</Muted>
    </FieldBlock>
  )
}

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

/** A connector that takes keys (headers or variables): each person fills theirs, one masked field per name it needs. */
export function KeysDialog({ server, onClose, onConnect }: { server: McpServer; onClose: () => void; onConnect: (env: Record<string, string>) => void }) {
  const [values, setValues] = useState<Record<string, string>>({})
  const ready = server.envKeys.every((k) => (values[k] ?? "").trim() !== "")
  return (
    <Dialog title={m("keysTitle", { name: server.name })} isOpen onClose={onClose} size="sm">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onConnect(Object.fromEntries(server.envKeys.map((k) => [k, (values[k] ?? "").trim()])))
        }}
      >
        <Muted className="block">{m("keysWhy")}</Muted>
        {server.envKeys.map((k, i) => <Field key={k} autoFocus={i === 0} type="password" label={k} value={values[k] ?? ""} onChange={(v) => setValues((prev) => ({ ...prev, [k]: v }))} />)}
        <Actions className="justify-end">
          <Button size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" size="sm" isDisabled={!ready} data-testid={`keys-go-${server.id}`}>{t("connectors.connect")}</Button>
        </Actions>
      </form>
    </Dialog>
  )
}

/** The name of an account, and what it is for; or that another one has it. Short: it goes in the name of every tool, which has 64 characters. */
export function AccountField({ value, onChange, used }: { value: string; onChange: (v: string) => void; used: boolean }) {
  return <Field autoFocus label={m("accountName")} placeholder={m("accountPlaceholder")} maxLength={20} value={value} onChange={onChange} {...(used ? { error: m("accountTaken") } : { description: m("accountWhy") })} />
}

/** Connects an account: its key in a masked field (GitHub) with where to make one, and, for one more account of a service (`taken`), what to call it. */
export function TokenDialog({ entry, taken, onClose, onConnect }: { entry: CatalogEntry; taken?: (account: string) => boolean; onClose: () => void; onConnect: (token: string, account: string) => void }) {
  const [token, setToken] = useState("")
  const [account, setAccount] = useState("")
  const keyed = entry.auth === "token"
  const used = taken?.(account) ?? false
  const ready = (!keyed || token.trim() !== "") && (!taken || (account.trim() !== "" && !used))
  return (
    <Dialog title={taken ? m("addAccountName", { name: entry.name }) : t("connectors.connectTitle", { name: entry.name })} isOpen onClose={onClose} size="sm">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready) onConnect(token.trim(), account.trim())
        }}
      >
        {taken && <AccountField value={account} onChange={setAccount} used={used} />}
        <Muted className="block">{keyed ? t("connectors.tokenWhy", { name: entry.name }) : m("accountBrowser", { name: entry.name })}</Muted>
        {keyed && <Field autoFocus={!taken} type="password" label={t("connectors.token", { name: entry.name })} placeholder={t("connectors.tokenPaste")} value={token} onChange={setToken} />}
        {entry.tokenUrl && (
          <Button variant="ghost" size="sm" onPress={() => void shell.openUrl(entry.tokenUrl!)} data-testid={`token-make-${entry.id}`}>
            <ExternalLink size={16} aria-hidden />
            {t("connectors.createToken")}
          </Button>
        )}
        <Actions className="justify-end">
          <Button size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" size="sm" isDisabled={!ready} data-testid={`token-go-${entry.id}`}>{t("connectors.connect")}</Button>
        </Actions>
      </form>
    </Dialog>
  )
}

/** "Add a custom connector": any MCP server, local (a command) or remote (a URL), its name, the environment it needs (secrets go to the system keychain). */
/** `initial`: what an agent asked to connect, to check before adding. */
export function CustomDialog({ initial, onClose, onAdd }: { initial?: NewConnector | undefined; onClose: () => void; onAdd: (c: NewConnector) => void }) {
  const [form, setForm] = useState<NewConnector>(initial ?? { kind: "local", name: "", target: "", env: "" })
  const [pasteNote, setPasteNote] = useState<{ ok: boolean; text: string } | undefined>()
  const kind = form.kind
  const set = (change: Partial<NewConnector>) => setForm((f) => ({ ...f, ...change }))
  const paste = async () => {
    let text = ""
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // No clipboard access: the same refusal as a copy that is not JSON.
    }
    const found = parsePasted(text)
    if (found) {
      setForm(found)
      setPasteNote({ ok: true, text: t("mcp.pasteFilled") })
    } else setPasteNote({ ok: false, text: t("mcp.pasteBad") })
  }
  const secrets: { label: string } | undefined = kind === "local" ? { label: t("mcp.env") } : kind === "key" ? { label: t("mcp.headers") } : undefined
  const ready = form.name.trim() !== "" && form.target.trim() !== ""
  const authKind: Record<string, Kind> = { none: "open", key: "key", oauth: "oauth" }
  return (
    <Dialog title={t("settings.addCustom")} isOpen onClose={onClose} size="lg">
      <FieldBlock className="gap-3">
        <Actions className="justify-between">
          <Segmented
            label={t("mcp.type")}
            options={[{ id: "local", label: t("mcp.local") }, { id: "remote", label: t("mcp.remote") }]}
            value={isRemote(kind) ? "remote" : "local"}
            onChange={(id) => set({ kind: id === "local" ? "local" : kind === "local" ? "open" : kind })}
          />
          <Button variant="ghost" size="sm" onPress={() => void paste()} data-testid="mcp-paste-json"><Paste size={16} aria-hidden />{t("mcp.pasteJson")}</Button>
        </Actions>
        {pasteNote && <span className={pasteNote.ok ? "text-small text-fg-muted" : "text-danger"} role={pasteNote.ok ? "status" : "alert"}>{pasteNote.text}</span>}
        <Field autoFocus label={t("mcp.name")} placeholder={t("mcp.namePlaceholder")} value={form.name} onChange={(name) => set({ name })} />
        <Field label={isRemote(kind) ? t("mcp.url") : t("mcp.command")} placeholder={isRemote(kind) ? t("mcp.urlExample") : t("mcp.commandHint")} value={form.target} onChange={(target) => set({ target })} />
        {isRemote(kind) && (
          <FieldBlock>
            <span className="zr-field-label">{t("mcp.auth")}</span>
            <Segmented
              label={t("mcp.auth")}
              options={[{ id: "none", label: t("mcp.authNone") }, { id: "key", label: t("mcp.authKey") }, { id: "oauth", label: t("mcp.authOauth") }]}
              value={kind === "key" ? "key" : kind === "oauth" ? "oauth" : "none"}
              onChange={(id) => set({ kind: authKind[id]! })}
            />
          </FieldBlock>
        )}
        {kind === "oauth" && <Muted>{t("mcp.oauthHint")}</Muted>}
        {secrets && <Field multiline label={secrets.label} placeholder={t("mcp.envHint")} value={form.env} onChange={(env) => set({ env })} />}
        <Actions className="justify-end">
          <Button size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" size="sm" isDisabled={!ready} onPress={() => onAdd({ ...form, name: form.name.trim(), target: form.target.trim() })} data-testid="mcp-create">{t("mcp.add")}</Button>
        </Actions>
      </FieldBlock>
    </Dialog>
  )
}
