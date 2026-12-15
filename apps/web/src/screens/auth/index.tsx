// The engine's sign-in screens (login, join with an invitation, reset with a code): React, on the design system, outside
// the app's router and without a session (served by the engine's page fallback at /login, /join and /reset).
import { type FormEvent, useEffect, useState } from "react"
import { t } from "@zorel/i18n"
import { Link } from "react-aria-components"
import { Button, buttonStyles, Card, cx, Field, Hive } from "@zorel/ui"
import { BrandMark } from "../../shell/brand-mark"
import { firstRun, send } from "./api"
import { ERROR_TEXT, FIELD_OF, type FieldSpec, FORMS, type Kind, MIN_PASSWORD } from "./forms"

interface Problem {
  field?: string
  text: string
}

const initial = (kind: Kind): Record<string, string> => {
  const values = Object.fromEntries(FORMS[kind].fields.map((f) => [f.name, ""]))
  // An invitation link carries its code: the page opens with it filled in.
  if (kind === "join") values.code = (new URLSearchParams(location.search).get("code") ?? "").slice(0, 32)
  return values
}

export function AuthScreen({ kind }: { kind: Kind }) {
  const form = FORMS[kind]
  const [values, setValues] = useState(() => initial(kind))
  const [problem, setProblem] = useState<Problem>()
  const [refused, setRefused] = useState(0) // counts refusals, so a repeated one shakes its field again
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false) // the password in the clear
  const needsLink = kind === "join" && !values.code // a sign-up opens from its invitation link

  // A server still waiting for its first owner has nobody to sign in: /login would bounce back, so no link points there.
  const [waiting, setWaiting] = useState<boolean>() // unknown until the server answers: no link flashes in and out
  useEffect(() => {
    firstRun().then(setWaiting)
  }, [])
  const text = needsLink ? t("auth.join.needLink") : form.lead && t(form.lead)
  const links = waiting === undefined ? [] : form.links.filter((l) => !(waiting && l.href === "/login"))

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
    const empty = form.fields.find((f) => f.required && !values[f.name]?.trim())
    if (empty) return refuse({ field: empty.name, text: t("auth.ui.empty", { field: t(empty.label) }) })
    setBusy(true)
    setProblem(undefined)
    const result = await send(kind, values)
    if (result.ok) return location.assign(kind === "reset" ? "/login" : "/")
    setBusy(false)
    refuse({ field: FIELD_OF[result.error], text: t(ERROR_TEXT[result.error], { min: MIN_PASSWORD, max: 128 }) })
  }

  const hintOf = (f: FieldSpec) => {
    if (!f.hint) return undefined
    const n = values[f.name]?.length ?? 0
    return f.type === "password" && n > 0 ? (n < MIN_PASSWORD ? t("auth.ui.short", { n, min: MIN_PASSWORD }) : t("auth.ui.ok")) : t(f.hint, { min: MIN_PASSWORD })
  }

  return (
    <div className="relative min-h-screen bg-frame text-fg">
      <Hive className="absolute inset-0 opacity-50" />
      <main className="pointer-events-none relative grid min-h-screen place-items-center p-6">
        <Card className="pointer-events-auto w-full max-w-sm p-8">
        <form noValidate onSubmit={submit} className="flex flex-col gap-8">
          <header className="flex flex-col items-center gap-3 text-center">
            <BrandMark className="mb-3 size-14" />
            <h1 className="m-0 text-headline leading-headline font-semibold tracking-tight text-balance text-fg">{t(form.title)}</h1>
            {text && <p className="m-0 text-body text-pretty text-fg-muted">{text}</p>}
          </header>
          {problem && !form.fields.some((f) => f.name === problem.field) && <p role="alert" className="m-0 text-body text-danger">{problem.text}</p>}
          {!needsLink && (
            <div className="flex flex-col gap-5">
              {form.fields.map((f) => {
                const secret = f.type === "password"
                return (
                  <div key={f.name} className="relative">
                    <Field
                      id={`auth-${f.name}`}
                      name={f.name}
                      label={t(f.label)}
                      type={secret && shown ? "text" : f.type ?? "text"}
                      autoComplete={f.auto}
                      maxLength={f.max}
                      value={values[f.name] ?? ""}
                      onChange={(v) => setValues((all) => ({ ...all, [f.name]: v }))}
                      description={problem?.field === f.name ? undefined : hintOf(f)}
                      error={problem?.field === f.name ? problem.text : undefined}
                      shake={problem?.field === f.name ? refused : undefined}
                      inputClassName={secret ? "pr-20" : undefined}
                    />
                    {secret && (
                      <Button variant="ghost" size="xs" className="absolute top-8 right-1.5" onPress={() => setShown((s) => !s)} aria-pressed={shown}>
                        {shown ? t("auth.ui.hide") : t("auth.ui.show")}
                      </Button>
                    )}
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
            <nav className={cx("flex flex-wrap justify-center gap-x-4 gap-y-1", needsLink && "flex-col")}>
              {links.map((l) => (
                <Link key={l.href} href={l.href} className={needsLink ? buttonStyles({ variant: "secondary", size: "lg" }) : buttonStyles({ variant: "link" })}>
                  {t(l.text)}
                </Link>
              ))}
            </nav>
          </div>}
        </form>
        </Card>
      </main>
    </div>
  )
}
