import { t } from "@zorel/i18n"
import { Lock } from "@zorel/icons"
import { Button, Dialog, DialogActions, DialogBody, DialogForm, Field, Note, SettingRow } from "@zorel/ui"
import { type FormEvent, useId, useState } from "react"
import { changePassword, type ChangeError } from "../auth/api"
import { ERROR_TEXT, MAX_PASSWORD, MIN_PASSWORD } from "../auth/forms"
import { PasswordStrength } from "../auth/password-strength"

function errorText(error: ChangeError) {
  if (error === "wrong_password" || error === "no_password" || error === "signed_out") return t(`auth.change.${error}`)
  return t(ERROR_TEXT[error], { min: MIN_PASSWORD, max: MAX_PASSWORD })
}

const NEW_PASSWORD_ERRORS: readonly ChangeError[] = ["too_short", "too_long", "too_common", "too_simple", "has_email"]

export function ChangePassword({ name }: { name: string }) {
  const hintId = useId()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<typeof changePassword>>>()
  const error = result?.ok === false ? result.error : undefined
  const nextError = error !== undefined && NEW_PASSWORD_ERRORS.includes(error)
  const currentError = error === "wrong_password"

  function close() {
    setOpen(false)
    setCurrent("")
    setNext("")
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !current || !next) return
    setBusy(true)
    setResult(undefined)
    const outcome = await changePassword(current, next)
    if (outcome.ok) close()
    setResult(outcome)
    setBusy(false)
  }

  return (
    <div>
      <SettingRow
        lead={<Lock size={18} aria-hidden />}
        title={t("settings.profile.password")}
        hint={t("settings.profile.passwordHint")}
        control={<Button size="sm" onPress={() => { setResult(undefined); setOpen(true) }}>{t("auth.change.title")}</Button>}
      />
      <div role="status" className="text-small text-success">
        {result?.ok && <p className="m-0 pb-3">{t("auth.change.success")}</p>}
      </div>
      <Dialog title={t("auth.change.title")} isOpen={open} onClose={() => { if (!busy) close() }} size="sm">
        <DialogBody>{t("settings.profile.changeHint")}</DialogBody>
        <DialogForm onSubmit={submit}>
          <Field name="current" type="password" autoComplete="current-password" label={t("auth.change.current")}
            maxLength={MAX_PASSWORD} value={current} onChange={setCurrent} isReadOnly={busy}
            error={currentError ? errorText(error) : undefined} autoFocus />
          <div className="flex flex-col gap-2">
            <Field name="next" type="password" autoComplete="new-password" label={t("auth.change.next")}
              maxLength={MAX_PASSWORD} value={next} onChange={setNext} isReadOnly={busy}
              aria-describedby={hintId} error={nextError ? errorText(error) : undefined} />
            <PasswordStrength password={next} related={[name]} hintId={hintId} />
          </div>
          {error && !currentError && !nextError && <Note tone="danger">{errorText(error)}</Note>}
          <DialogActions>
            <Button variant="ghost" onPress={close} isDisabled={busy}>{t("common.cancel")}</Button>
            <Button variant="primary" type="submit" isDisabled={busy || !current || !next}>{t(busy ? "auth.ui.working" : "auth.change.title")}</Button>
          </DialogActions>
        </DialogForm>
      </Dialog>
    </div>
  )
}
