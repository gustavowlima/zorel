import { type AuthError, ERRORS, type Kind } from "./forms"

const PATH: Record<Kind, string> = { login: "/login", join: "/join", reset: "/reset" }
const known = (e: unknown): e is AuthError => ERRORS.includes(e as AuthError)

export type Outcome = { ok: true } | { ok: false; error: AuthError }

/** Sends a sign-in form to the engine. A session cookie comes back with a sign-in or sign-up; nothing else is kept here. */
export async function send(kind: Kind, values: Record<string, string>, post: typeof fetch = fetch): Promise<Outcome> {
  try {
    const res = await post(PATH[kind], {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(values)
    })
    if (res.ok) return { ok: true }
    const body = (await res.json().catch(() => ({}))) as { error?: unknown }
    return { ok: false, error: known(body.error) ? body.error : "server_error" }
  } catch {
    return { ok: false, error: "network" }
  }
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
