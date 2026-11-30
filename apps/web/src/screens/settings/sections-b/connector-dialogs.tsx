// Settings › Connectors: a connector's tile and test result, a custom server's row, and the dialogs that connect one
// (GitHub's key, "Add a custom connector").
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, Segmented, Switch } from "@zorel/ui"
import { ClipboardPaste, ExternalLink } from "lucide-react"
import { useState } from "react"
import { address, hiddenInReadMode, isRemote, MODES, parsePasted, type CatalogEntry, type Kind, type Mode, type NewConnector, type Tested } from "./rules/connectors"
import { LogoTile } from "../../../components/logo-tile"
import { shell } from "./shell"
import type { McpServer } from "./types"

/** A connector's tile: its logo when Zorel ships one, else its initial. */
export const Mark = ({ name, id }: { name: string; id?: string }) => <LogoTile kind="connectors" name={name} ids={[id]} className="zb-conn-mark" />

/** What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, on a read-only server, is dimmed and says so. */
export function TestedView({ result, readOnly }: { result: Tested; readOnly: boolean }) {
  if (result.kind === "checking") return <p className="zb-note" role="status">{t("common.checking")}</p>
  if (result.kind === "failed") return <p className="zb-note zb-error" role="alert">{t("mcp.failed", { error: result.error })}</p>
  return (
    <div className="zb-tools">
      {result.tools.map((tool) => {
        const hidden = hiddenInReadMode(readOnly, tool.cls)
        return (
          <div key={tool.name} className={`zb-tool${hidden ? " zb-tool-hidden" : ""}`}>
            <span className="zb-badge" style={tool.cls === "write" ? { color: "var(--color-warning)" } : tool.cls === "sensitive" ? { color: "var(--color-danger)" } : undefined}>{t(`mcp.cls.${tool.cls}` as const)}</span>
            <span className="zb-tool-name zb-mono">{tool.name}</span>
            <span className="zb-tool-desc">{tool.description}</span>
            {hidden && <span className="zb-muted">{t("mcp.hiddenInReadMode")}</span>}
          </div>
        )
      })}
    </div>
  )
}

export function CustomRow({ server: s, tested, onPatch, onTest, onSignIn, onRemove }: { server: McpServer; tested: Tested | undefined; onPatch: (c: { enabled?: boolean; mode?: Mode }) => void; onTest: () => void; onSignIn: () => void; onRemove: () => void }) {
  return (
    <div className="zb-field-block" style={{ padding: "12px 0", gap: 8 }} data-testid={`mcp-${s.id}`}>
      <div className="zb-actions">
        <Mark name={s.name} />
        <span className="zb-row-text">
          <span className="zb-row-title">{s.name}</span>
          <span className="zb-row-hint zb-mono">{address(s)}</span>
        </span>
        <Switch isSelected={s.enabled} onChange={(enabled) => onPatch({ enabled })} aria-label={t("mcp.enabled", { name: s.name })}>{""}</Switch>
      </div>
      <div className="zb-actions">
        <Segmented label={t("mcp.mode")} options={MODES.map((m) => ({ id: m, label: t(`mcp.modes.${m}` as const) }))} value={s.mode} onChange={(m) => onPatch({ mode: m as Mode })} />
        <span style={{ flex: 1 }} />
        {s.auth === "oauth" && <Button variant="ghost" size="sm" onPress={onSignIn} data-testid={`mcp-sign-${s.id}`}>{t("providers.signInAction")}</Button>}
        <Button variant="ghost" size="sm" onPress={onTest} data-testid={`mcp-test-${s.id}`}>{t("mcp.test")}</Button>
        <Button variant="ghost" size="sm" onPress={onRemove} data-testid={`mcp-rm-${s.id}`}>{t("common.remove")}</Button>
      </div>
      <span className="zb-muted">{t(`mcp.modeHints.${s.mode}` as const)}</span>
      {tested && <TestedView result={tested} readOnly={s.mode === "read"} />}
    </div>
  )
}

/** GitHub's key: the key in a masked field, where to make one, Connect. */
export function TokenDialog({ entry, onClose, onConnect }: { entry: CatalogEntry; onClose: () => void; onConnect: (token: string) => void }) {
  const [token, setToken] = useState("")
  return (
    <Dialog title={t("connectors.connectTitle", { name: entry.name })} isOpen onClose={onClose} width={420}>
      <form
        className="zb-field-block"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault()
          if (token.trim() !== "") onConnect(token.trim())
        }}
      >
        <p className="zb-muted">{t("connectors.tokenWhy", { name: entry.name })}</p>
        <Field autoFocus type="password" label={t("connectors.token", { name: entry.name })} placeholder={t("connectors.tokenPaste")} value={token} onChange={setToken} />
        {entry.tokenUrl && (
          <Button variant="ghost" size="sm" onPress={() => void shell.openUrl(entry.tokenUrl!)} data-testid={`token-make-${entry.id}`}>
            <ExternalLink size={14} aria-hidden />
            {t("connectors.createToken")}
          </Button>
        )}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" size="sm" isDisabled={token.trim() === ""} data-testid={`token-go-${entry.id}`}>{t("connectors.connect")}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** "Add a custom connector": any MCP server, local (a command) or remote (a URL), its name, the environment it needs (secrets go to the system keychain). */
export function CustomDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (c: NewConnector) => void }) {
  const [form, setForm] = useState<NewConnector>({ kind: "local", name: "", target: "", env: "" })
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
    <Dialog title={t("settings.addCustom")} isOpen onClose={onClose} width={560}>
      <div className="zb-field-block" style={{ gap: 12 }}>
        <div className="zb-actions" style={{ justifyContent: "space-between" }}>
          <Segmented
            label={t("mcp.type")}
            options={[{ id: "local", label: t("mcp.local") }, { id: "remote", label: t("mcp.remote") }]}
            value={isRemote(kind) ? "remote" : "local"}
            onChange={(id) => set({ kind: id === "local" ? "local" : kind === "local" ? "open" : kind })}
          />
          <Button variant="ghost" size="sm" onPress={() => void paste()} data-testid="mcp-paste-json"><ClipboardPaste size={16} aria-hidden />{t("mcp.pasteJson")}</Button>
        </div>
        {pasteNote && <span className={pasteNote.ok ? "zb-muted" : "zb-error"} role={pasteNote.ok ? "status" : "alert"}>{pasteNote.text}</span>}
        <Field autoFocus label={t("mcp.name")} placeholder={t("mcp.namePlaceholder")} value={form.name} onChange={(name) => set({ name })} />
        <Field label={isRemote(kind) ? t("mcp.url") : t("mcp.command")} placeholder={isRemote(kind) ? t("mcp.urlExample") : t("mcp.commandHint")} value={form.target} onChange={(target) => set({ target })} />
        {isRemote(kind) && (
          <div className="zb-field-block">
            <span className="zr-field-label">{t("mcp.auth")}</span>
            <Segmented
              label={t("mcp.auth")}
              options={[{ id: "none", label: t("mcp.authNone") }, { id: "key", label: t("mcp.authKey") }, { id: "oauth", label: t("mcp.authOauth") }]}
              value={kind === "key" ? "key" : kind === "oauth" ? "oauth" : "none"}
              onChange={(id) => set({ kind: authKind[id]! })}
            />
          </div>
        )}
        {kind === "oauth" && <span className="zb-muted">{t("mcp.oauthHint")}</span>}
        {secrets && <Field multiline label={secrets.label} placeholder={t("mcp.envHint")} value={form.env} onChange={(env) => set({ env })} />}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" size="sm" isDisabled={!ready} onPress={() => onAdd({ ...form, name: form.name.trim(), target: form.target.trim() })} data-testid="mcp-create">{t("mcp.add")}</Button>
        </div>
      </div>
    </Dialog>
  )
}
