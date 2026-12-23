// A login of the vault (spec 048): the dialog that saves or edits one. The settings page and the chat's card use it. A
// saved password is never shown: the field starts empty, and stays empty to keep it.
import { EngineError, loginOrigin } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogBody, DialogForm, Field } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { ErrorLine } from "../../screens/settings/sections-b/ui"

export type VaultItem = Awaited<ReturnType<typeof engine.vault.list>>[number]

/** `item`: the one to edit (none: a new one). `site`: a new one's address, when an agent asked for it. `addAgent`: may use it once saved. */
export function LoginDialog({ item, site: asked = "", addAgent, passwordLocked = false, onClose, onSaved }: { item?: VaultItem | undefined; site?: string; addAgent?: string | undefined; passwordLocked?: boolean; onClose: () => void; onSaved: (item: VaultItem) => void }) {
  const [name, setName] = useState(item?.name ?? URL.parse(asked)?.host ?? "")
  const [site, setSite] = useState(item?.origin ?? asked)
  const [username, setUsername] = useState(item?.username ?? "")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<{ site?: string; other?: string }>({})
  const [busy, setBusy] = useState(false)
  const keeps = item?.hasPassword === true && loginOrigin(site) === item.origin
  const short = password !== "" && password.length < engine.vault.passwordMin
  const ready = !busy && name.trim() !== "" && site.trim() !== "" && (passwordLocked ? !!item : !short && (password !== "" || keeps))
  const hint = keeps ? t("vault.passwordKeep") : item?.hasPassword ? t("vault.passwordAgain") : undefined

  const save = () => {
    if (!ready) return
    setBusy(true)
    setError({})
    const fields = { name: name.trim(), site: passwordLocked && item ? item.origin : site.trim(), username: username.trim() }
    const agentIds = [...new Set([...(item?.agentIds ?? []), ...(addAgent ? [addAgent] : [])])]
    const sent = item
      ? engine.vault.change(item.id, { ...fields, agentIds, ...(!passwordLocked && password !== "" && { password }) })
      : engine.vault.add({ ...fields, password, agentIds, unattended: false })
    sent.then(
      (saved) => {
        onSaved(saved)
        onClose()
      },
      (e: unknown) => {
        console.error("vault: save", e instanceof EngineError ? e.name : "failed") // never the request: it has the password
        setBusy(false)
        const reason = e instanceof EngineError ? (e.body as { _tag?: string } | undefined)?._tag : undefined
        setError(reason === "BadRequest" ? { site: t("vault.badSite") } : { other: t(reason === "Conflict" ? "vault.unavailable" : "vault.saveFailed") })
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
        {passwordLocked && <DialogBody>{t(item ? "vault.editLocked" : "vault.unavailable")}</DialogBody>}
        <Field label={t("vault.site")} description={t("vault.siteHint")} placeholder={t("vault.sitePlaceholder")} value={passwordLocked && item ? item.origin : site} onChange={setSite} isReadOnly={passwordLocked} error={error.site} autoFocus={!item && asked === ""} />
        <Field label={t("vault.name")} placeholder={t("vault.namePlaceholder")} value={name} onChange={setName} maxLength={80} />
        <Field label={t("vault.username")} value={username} onChange={setUsername} autoComplete="off" maxLength={200} autoFocus={asked !== ""} />
        {!passwordLocked && <Field label={t("vault.password")} type="password" autoComplete="new-password" description={hint} value={password} onChange={setPassword} maxLength={500} error={short ? t("vault.passwordShort", { count: engine.vault.passwordMin }) : undefined} />}
        {error.other && <ErrorLine>{error.other}</ErrorLine>}
        <DialogActions>
          <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!ready}>{t("common.save")}</Button>
        </DialogActions>
      </DialogForm>
    </Dialog>
  )
}
