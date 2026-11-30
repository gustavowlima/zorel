// "Add connector": a dialog for any MCP server, local (a command) or remote (a URL), its name, the environment it needs
// (secrets go to the system keychain), and Paste JSON, which fills the form from a copied MCP config.
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, Segmented } from "@zorel/ui"
import { useEffect, useState } from "react"
import { connectorBody, isRemote, parsePasted, type ConnectorForm, type Kind } from "./rules"

const EMPTY: ConnectorForm = { kind: "local", name: "", target: "", env: "" }

export function ConnectorDialog({ isOpen, projectId, onClose, onAdd }: { isOpen: boolean; projectId: string | null; onClose: () => void; onAdd: (body: ReturnType<typeof connectorBody>) => void }) {
  const [form, setForm] = useState<ConnectorForm>(EMPTY)
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (isOpen) {
      setForm(EMPTY)
      setNote(null)
    }
  }, [isOpen])
  const remote = isRemote(form.kind)
  const set = (patch: Partial<ConnectorForm>) => setForm((old) => ({ ...old, ...patch }))
  const paste = async () => {
    let text = ""
    try {
      text = await navigator.clipboard.readText()
    } catch (failure) {
      console.error("clipboard:", failure)
    }
    const found = parsePasted(text)
    if (found) {
      setForm(found)
      setNote({ ok: true, text: t("mcp.pasteFilled") })
    } else setNote({ ok: false, text: t("mcp.pasteBad") })
  }
  const ready = form.name.trim() !== "" && form.target.trim() !== ""
  return (
    <Dialog title={t("mcp.add")} isOpen={isOpen} onClose={onClose} width={520}>
      <form className="zr-projects-form" onSubmit={(e) => { e.preventDefault(); if (ready) onAdd(connectorBody(form, projectId)) }}>
        <Segmented label={t("mcp.type")} value={remote ? "remote" : "local"} onChange={(id) => set({ kind: id === "local" ? "local" : form.kind === "local" ? "open" : form.kind })} options={[{ id: "local", label: t("mcp.local") }, { id: "remote", label: t("mcp.remote") }]} />
        {remote && (
          <Segmented
            label={t("mcp.auth")}
            value={form.kind}
            onChange={(id) => set({ kind: id as Kind })}
            options={[{ id: "open", label: t("mcp.authNone") }, { id: "key", label: t("mcp.authKey") }, { id: "oauth", label: t("mcp.authOauth") }]}
          />
        )}
        <Field label={t("mcp.name")} placeholder={t("mcp.namePlaceholder")} value={form.name} onChange={(name) => set({ name })} autoFocus />
        <Field label={remote ? t("mcp.url") : t("mcp.command")} placeholder={remote ? t("mcp.urlExample") : t("mcp.commandHint")} value={form.target} onChange={(target) => set({ target })} />
        {form.kind === "oauth" && <p className="zr-projects-muted">{t("mcp.oauthHint")}</p>}
        {(form.kind === "local" || form.kind === "key") && <Field label={form.kind === "local" ? t("mcp.env") : t("mcp.headers")} description={form.kind === "local" ? t("mcp.envHint") : t("mcp.headersHint")} multiline value={form.env} onChange={(env) => set({ env })} />}
        {note && <p className={note.ok ? "zr-projects-muted" : "zr-projects-error"} role={note.ok ? undefined : "alert"}>{note.text}</p>}
        <div className="zr-dialog-actions">
          <Button variant="ghost" onPress={() => void paste()}>{t("mcp.pasteJson")}</Button>
          <span className="zr-projects-grow" />
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" type="submit" isDisabled={!ready}>{t("mcp.add")}</Button>
        </div>
      </form>
    </Dialog>
  )
}
