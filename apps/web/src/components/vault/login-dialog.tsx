// A login of the vault (spec 048): the dialog that saves or edits one. The settings page and the chat's card use it. A
// saved password is never shown: the field starts empty, and stays empty to keep it.
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogForm, Field } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { ErrorLine } from "../../screens/settings/sections-b/ui"

export type VaultItem = Awaited<ReturnType<typeof engine.vault.list>>[number]

/** The address as the engine keeps it, as far as this needs to know: whether it is another one than the saved. */
const sameSite = (typed: string, origin: string) => {
  const text = typed.trim()
  return (URL.parse(text.includes("://") ? text : `https://${text}`)?.origin ?? text) === origin
}

/** `item`: the one to edit (none: a new one). `site`: a new one's address, when an agent asked for it. `addAgent`: may use it once saved. */
export function LoginDialog({ item, site: asked = "", addAgent, onClose, onSaved }: { item?: VaultItem | undefined; site?: string; addAgent?: string | undefined; onClose: () => void; onSaved: (item: VaultItem) => void }) {
  const [name, setName] = useState(item?.name ?? URL.parse(asked)?.host ?? "")
  const [site, setSite] = useState(item?.origin ?? asked)
  const [username, setUsername] = useState(item?.username ?? "")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<{ site?: string; other?: string }>({})
  const [busy, setBusy] = useState(false)
  const keeps = item?.hasPassword === true && sameSite(site, item.origin)
  const short = password !== "" && password.length < engine.vault.passwordMin
  const ready = !busy && name.trim() !== "" && site.trim() !== "" && !short && (password !== "" || keeps)
  const hint = keeps ? t("vault.passwordKeep") : item?.hasPassword ? t("vault.passwordAgain") : undefined

  const save = () => {
    if (!ready) return
    setBusy(true)
    setError({})
    const fields = { name: name.trim(), site: site.trim(), username: username.trim() }
    const agentIds = [...new Set([...(item?.agentIds ?? []), ...(addAgent ? [addAgent] : [])])]
    const sent = item
      ? engine.vault.change(item.id, { ...fields, agentIds, ...(password !== "" && { password }) })
      : engine.vault.add({ ...fields, password, agentIds, unattended: false })
    sent.then(
      (saved) => (onSaved(saved), onClose()),
      (e: unknown) => {
        console.error("vault: save", e instanceof EngineError ? e.name : "failed") // never the request: it has the password
        setBusy(false)
        const refused = e instanceof EngineError && (e.body as { _tag?: string } | undefined)?._tag === "BadRequest"
        setError(refused ? { site: t("vault.badSite") } : { other: t("vault.saveFailed") })
      }
    )
  }

  return (
    <Dialog title={item ? t("vault.edit") : t("vault.add")} isOpen onClose={onClose} size="md">
      <DialogForm
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <Field label={t("vault.site")} description={t("vault.siteHint")} placeholder={t("vault.sitePlaceholder")} value={site} onChange={setSite} error={error.site} autoFocus={!item && asked === ""} />
        <Field label={t("vault.name")} placeholder={t("vault.namePlaceholder")} value={name} onChange={setName} maxLength={80} />
        <Field label={t("vault.username")} value={username} onChange={setUsername} autoComplete="off" maxLength={200} autoFocus={asked !== ""} />
        <Field label={t("vault.password")} type="password" autoComplete="new-password" description={hint} value={password} onChange={setPassword} maxLength={500} error={short ? t("vault.passwordShort", { count: engine.vault.passwordMin }) : undefined} />
        {error.other && <ErrorLine>{error.other}</ErrorLine>}
        <DialogActions>
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready}>{t("common.save")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
