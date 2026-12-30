import { type AuthError, ERRORS, type Kind } from "./forms"

const PATH: Record<Kind, string> = { login: "/login", join: "/join", reset: "/reset" }
const CHANGE_ERRORS = ["wrong_password", "no_password", "signed_out"] as const
export type ChangeError = AuthError | (typeof CHANGE_ERRORS)[number]
type Outcome<E = AuthError> = { ok: true; email?: string; name?: string } | { ok: false; error: E }

async function postForm<E extends string>(
  path: string, values: Record<string, string>, errors: readonly E[], post: typeof fetch, authenticated = false
): Promise<Outcome<E | "server_error" | "network">> {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json" }
  if (authenticated) headers["x-zorel-csrf"] = "1"
  try {
    const res = await post(path, {
      method: "POST",
      headers,
      credentials: "same-origin",
      ...(authenticated && { redirect: "error" }),
      body: JSON.stringify(values)
    })
    const body = (await res.json().catch(() => null)) as { error?: unknown; email?: unknown; name?: unknown } | null
    if (res.ok) return { ok: true, ...(typeof body?.email === "string" && { email: body.email }), ...(typeof body?.name === "string" && { name: body.name }) }
    const code = authenticated && res.status === 401 ? "signed_out" : authenticated && res.status === 429 ? "locked" : body?.error
    const error = errors.find((known) => known === code)
    return { ok: false, error: error ?? "server_error" }
  } catch {
    return { ok: false, error: "network" }
  }
}

/** Sends a sign-in form to the engine. A session cookie comes back with a sign-in or sign-up; nothing else is kept here. */
export function send(kind: Kind, values: Record<string, string>, post: typeof fetch = fetch): Promise<Outcome> {
  return postForm(PATH[kind], values, ERRORS, post)
}

export function changePassword(current: string, next: string, post: typeof fetch = fetch): Promise<Outcome<ChangeError>> {
  return postForm("/api/web/password", { current, next }, [...ERRORS, ...CHANGE_ERRORS], post, true)
}

/** Whether the server still waits for its first owner (then there is nobody to sign in as). Unknown counts as no. */
export async function firstRun(get: typeof fetch = fetch): Promise<boolean> {
  try {
    const res = await get("/auth/state", { credentials: "same-origin" })
    return res.ok && ((await res.json()) as { firstRun?: unknown }).firstRun === true
  } catch {
    return false
  }
}
