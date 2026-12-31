// The engine's sign-in screens (login, join with an invitation, reset with a code): React, on the design system, outside
// the app's router and without a session (served by the engine's page fallback at /login, /join and /reset).
import { type FormEvent, useEffect, useState } from "react"
import { t } from "@zorel/i18n"
import { Link } from "react-aria-components"
import { Eye, EyeOff } from "@zorel/icons"
import { Button, buttonStyles, cx, Field, IconButton, PersonAvatar } from "@zorel/ui/auth"
import { firstRun, send } from "./api"
import { BrandMark } from "../../shell/brand-mark"
import { Day } from "./day"
import { ERROR_TEXT, FIELD_OF, FORMS, type Kind, MIN_PASSWORD } from "./forms"
import { keepPerson, lastPerson } from "./last-person"
import { PasswordStrength } from "./password-strength"

interface Problem {
  field?: string
  text: string
}

/** The account whose password was just set: kept for the sign-in page that follows, until someone signs in. */
const RESET_EMAIL = "zorel.reset-email"

/** A link-like action that does not compete with the button; tall enough for a finger on a phone. */
const QUIET = "px-0 text-fg-muted touch:inline-flex touch:min-h-11 touch:items-center"

const initial = (kind: Kind): Record<string, string> => {
  const values = Object.fromEntries(FORMS[kind].fields.map((f) => [f.name, ""]))
  if (kind === "login") values.email = sessionStorage.getItem(RESET_EMAIL) ?? ""
  // An invitation or reset link carries its code: the page opens with it filled in.
  else values.code = (new URLSearchParams(location.search).get("code") ?? "").slice(0, 32)
  return values
}

export function AuthScreen({ kind }: { kind: Kind }) {
  const form = FORMS[kind]
  const [values, setValues] = useState(() => initial(kind))
  const [problem, setProblem] = useState<Problem>()
  const [refused, setRefused] = useState(0) // counts refusals, so a repeated one shakes its field again
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false) // the password in the clear
  const [askEmail, setAskEmail] = useState(false) // a reset for an account that has no e-mail yet
  const [resetEmail] = useState(() => (kind === "login" ? sessionStorage.getItem(RESET_EMAIL) : null))
  const [known, setKnown] = useState(() => (kind === "login" && !resetEmail ? lastPerson() : undefined))
  const [typing, setTyping] = useState(false) // the cursor is in a password
  const [caps, setCaps] = useState(false)
  const [help, setHelp] = useState(false) // how a forgotten password is replaced
  const [arrived, setArrived] = useState(false)
  const fields = form.fields.filter((f) => f.name !== "email" || (kind === "reset" ? askEmail : !known))
  const needsLink = kind === "join" && !values.code // a sign-up opens from its invitation link

  // A server still waiting for its first owner has nobody to sign in: /login would bounce back, so no link points there.
  const [waiting, setWaiting] = useState<boolean>() // unknown until the server answers: no link flashes in and out
  useEffect(() => {
    firstRun().then(setWaiting)
  }, [])
  const text = known ? t("auth.login.backLead") : needsLink ? t("auth.join.needLink") : resetEmail ? t("auth.reset.done", { email: resetEmail }) : form.lead && t(form.lead)
  const links = waiting === undefined ? [] : form.links.filter((l) => !(waiting && l.href === "/login"))

  // At a computer the cursor starts in the first empty field; on a phone that would open the keyboard over the page.
  useEffect(() => {
    if (kind !== "login" || !window.matchMedia?.("(pointer: fine)").matches) return
    document.getElementById(known || resetEmail ? "auth-password" : "auth-email")?.focus()
  }, [kind, known, resetEmail])

  // The field an error is about takes the focus, so the fix is where the cursor is.
  useEffect(() => {
    if (problem?.field) document.getElementById(`auth-${problem.field}`)?.focus()
  }, [problem])

  const refuse = (p: Problem) => {
    setProblem(p)
    setRefused((n) => n + 1)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const empty = fields.find((f) => f.required && !values[f.name]?.trim())
    if (empty) return refuse({ field: empty.name, text: t("auth.ui.empty", { field: t(empty.label) }) })
    setBusy(true)
    setProblem(undefined)
    const email = known?.email ?? values.email ?? ""
    const result = await send(kind, { ...values, ...(known && { email }) })
    if (result.ok) {
      if (kind === "reset" && result.email) sessionStorage.setItem(RESET_EMAIL, result.email)
      else sessionStorage.removeItem(RESET_EMAIL)
      if (kind !== "reset") {
        const name = result.name ?? known?.name
        if (name) keepPerson({ name, email: email.trim() })
        setArrived(true)
        await new Promise((r) => setTimeout(r, 400)) // the day fills up (Day) before the app replaces the page
      }
      return location.assign(kind === "reset" ? "/login" : "/")
    }
    setBusy(false)
    if (result.error === "bad_email" && kind === "reset" && !askEmail) {
      setAskEmail(true)
      return refuse({ field: "email", text: t("auth.reset.needEmail") })
    }
    refuse({ field: FIELD_OF[result.error], text: t(ERROR_TEXT[result.error], { min: MIN_PASSWORD, max: 128 }) })
  }

  const forget = () => {
    keepPerson(undefined)
    setKnown(undefined)
    setProblem(undefined)
    setValues((all) => ({ ...all, password: "" }))
  }

  return (
    <div className="zr-auth zr-screen-canvas h-full overflow-y-auto bg-frame pad-safe text-fg">
      <div className="grid min-h-full grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] p-2 min-[960px]:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] min-[960px]:grid-rows-1">
      <Day done={arrived} />
      <main className="grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_1fr] justify-items-center p-6 phone:p-4">
        <div className="flex items-center gap-2 text-title font-semibold tracking-tight min-[960px]:justify-self-start"><BrandMark className="size-8" />Zorel</div>
        <form noValidate onSubmit={submit} className="flex w-full max-w-90 flex-col gap-7 self-center py-6">
          <header className="flex flex-col items-center gap-2 text-center min-[960px]:items-start min-[960px]:text-left">
            <h1 className="m-0 text-headline leading-headline font-semibold tracking-tight text-balance text-fg min-[960px]:text-display min-[960px]:leading-display">{known ? t("auth.login.back", { name: known.name.split(" ")[0] ?? known.name }) : t(form.title)}</h1>
            {text && <p className="m-0 text-body leading-body text-pretty text-fg-muted">{text}</p>}
          </header>
          {problem && !fields.some((f) => f.name === problem.field) && <p role="alert" className="m-0 text-body text-danger">{problem.text}</p>}
          {!needsLink && (
            <div className="flex flex-col gap-5">
              {known && (
                <div className="flex items-center gap-3 rounded-item border border-border bg-surface px-3 py-2.5">
                  <PersonAvatar name={known.name} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body-sm font-medium">{known.name}</div>
                    <div className="truncate text-small text-fg-muted">{known.email}</div>
                  </div>
                  <Button variant="link" className={QUIET} onPress={forget}>{t("auth.login.switch")}</Button>
                  {/* For the browser's password manager: whose password this is. */}
                  <input type="email" autoComplete="username" value={known.email} readOnly hidden />
                </div>
              )}
              {fields.map((f) => {
                const secret = f.type === "password"
                const hintId = f.auto === "new-password" ? `auth-${f.name}-hint` : undefined
                return (
                  <div key={f.name} className="flex flex-col gap-2">
                    <Field
                      id={`auth-${f.name}`}
                      name={f.name}
                      label={t(f.label)}
                      type={secret && shown ? "text" : f.type ?? "text"}
                      autoComplete={f.auto}
                      maxLength={f.max}
                      value={values[f.name] ?? ""}
                      onChange={(v) => setValues((all) => ({ ...all, [f.name]: v }))}
                      aria-describedby={hintId}
                      error={problem?.field === f.name ? problem.text : undefined}
                      shake={problem?.field === f.name ? refused : undefined}
                      inputClassName={secret ? "h-11 bg-canvas pr-12" : "h-11 bg-canvas"}
                      {...(secret && {
                        onFocusChange: setTyping,
                        onKeyDown: (e) => setCaps(e.getModifierState("CapsLock")),
                        onKeyUp: (e) => setCaps(e.getModifierState("CapsLock"))
                      })}
                      action={secret && (
                        <IconButton variant="ghost" icon={shown ? EyeOff : Eye} iconSize={20} label={shown ? t("auth.ui.hide") : t("auth.ui.show")} className="touch:size-11" onPress={() => setShown((s) => !s)} />
                      )}
                    />
                    {secret && caps && typing && <p role="status" className="m-0 text-small text-warning">{t("auth.ui.caps")}</p>}
                    {hintId && <PasswordStrength password={values[f.name] ?? ""} related={[values.person, values.email]} hintId={hintId} />}
                  </div>
                )
              })}
            </div>
          )}
          {(!needsLink || links.length > 0) && <div className="flex flex-col gap-3">
            {!needsLink && (
              <Button type="submit" variant="primary" size="lg" isDisabled={busy}>
                {busy ? t("auth.ui.working") : t(form.button)}
              </Button>
            )}
            <nav className={cx("flex flex-wrap justify-center gap-x-4 gap-y-1 min-[960px]:justify-start", needsLink && "flex-col")}>
              {links.map((l) => kind === "login" && !help ? (
                <Button key={l.href} variant="link" className={QUIET} onPress={() => setHelp(true)}>{t(l.text)}</Button>
              ) : (
                <Link key={l.href} href={l.href} className={needsLink ? buttonStyles({ variant: "secondary", size: "lg" }) : cx(buttonStyles({ variant: "link" }), "order-1", QUIET)}>
                  {t(kind === "login" ? "auth.login.haveCode" : l.text)}
                </Link>
              ))}
              {help && <p role="status" className="m-0 text-center text-small leading-small text-pretty text-fg-muted min-[960px]:text-left">{t("auth.reset.lead")}</p>}
            </nav>
          </div>}
        </form>
      </main>
      </div>
    </div>
  )
}
