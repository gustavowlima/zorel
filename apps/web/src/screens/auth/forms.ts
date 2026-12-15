import type { MessageKey } from "@zorel/i18n"

// What the sign-in screens ask for. The server decides (apps/server/src/passwords.ts); these only shape the form.
export const MIN_PASSWORD = 12
export const MAX_PASSWORD = 128

export type Kind = "login" | "join" | "reset"
export const KINDS = ["login", "join", "reset"] as const

/** The screen a path opens, if it is one of these. */
export const kindOfPath = (path: string): Kind | undefined => KINDS.find((k) => path === `/${k}`)

export interface FieldSpec {
  name: string
  label: MessageKey
  hint?: MessageKey
  type?: "email" | "password"
  auto: string
  required: boolean
  max: number
}

const EMAIL: FieldSpec = { name: "email", label: "auth.field.email", type: "email", auto: "username", required: true, max: 254 }
const NEW_PASSWORD: FieldSpec = { name: "password", label: "auth.field.password", hint: "auth.hint.password", type: "password", auto: "new-password", required: true, max: MAX_PASSWORD }

interface Form {
  title: MessageKey
  lead: MessageKey
  button: MessageKey
  fields: FieldSpec[]
  /** The links below the button: where they go and what they say. */
  links: Array<{ href: string; text: MessageKey }>
}

export const FORMS: Record<Kind, Form> = {
  login: {
    title: "auth.login.title",
    lead: "auth.login.lead",
    button: "auth.login.button",
    fields: [EMAIL, { name: "password", label: "auth.field.password", type: "password", auto: "current-password", required: true, max: MAX_PASSWORD }],
    links: [{ href: "/reset", text: "auth.login.reset" }]
  },
  join: {
    title: "auth.join.title",
    lead: "auth.join.lead",
    button: "auth.join.button",
    // The invitation code is not a field: it comes in the invitation link (?code=) and goes with the form.
    fields: [
      { name: "person", label: "auth.field.name", auto: "name", required: true, max: 80 },
      EMAIL,
      NEW_PASSWORD
    ],
    links: [{ href: "/login", text: "auth.join.login" }]
  },
  reset: {
    title: "auth.reset.title",
    lead: "auth.reset.lead",
    button: "auth.reset.button",
    fields: [
      { name: "code", label: "auth.field.resetCode", hint: "auth.hint.resetCode", auto: "off", required: true, max: 32 },
      { ...EMAIL, hint: "auth.hint.emailOptional", required: false },
      NEW_PASSWORD
    ],
    links: [{ href: "/login", text: "auth.reset.back" }]
  }
}

export const ERRORS = ["bad_login", "locked", "code_invalid", "code_used", "code_expired", "wrong_address", "bad_email", "email_unusable", "name_needed", "too_short", "too_long", "too_common", "too_simple", "has_email", "network", "server_error"] as const
export type AuthError = (typeof ERRORS)[number]

/** The field an error is about: it alone gets the focus and the red line. The rest (locked, network…) are about the form. */
export const FIELD_OF: Partial<Record<AuthError, string>> = {
  bad_login: "password",
  code_invalid: "code",
  code_used: "code",
  code_expired: "code",
  wrong_address: "email",
  bad_email: "email",
  email_unusable: "email",
  name_needed: "person",
  too_short: "password",
  too_long: "password",
  too_common: "password",
  too_simple: "password",
  has_email: "password"
}

export const ERROR_TEXT: Record<AuthError, MessageKey> = Object.fromEntries(ERRORS.map((e) => [e, `auth.error.${e}`])) as Record<AuthError, MessageKey>
