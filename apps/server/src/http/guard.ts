import type { ListChanged } from "@zorel/contracts/events"
import { changes } from "#server/lib/changes"
import { SESSION_BYTES, SESSION_ENV, SESSION_HEADER, SESSION_STDIN_ENV } from "@zorel/contracts/session"
import { Effect, PubSub } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { readFileSync } from "node:fs"
import { canonicalPath } from "@zorel/contracts/capabilities"
import { Actor, LOCAL_ACTOR } from "#server/access/access"
import { isReturnPath } from "#server/server-mode/server-routes"

// The server is local and only its owner's UI may call it. Host must be local (blocks DNS rebinding) and an Origin,
// when sent, must be this very origin (blocks CSRF from other sites and other localhost ports). Past that, every
// /api and /rpc request carries the per-launch session secret: other processes on this computer (agents included)
// reach 127.0.0.1 too, so a local address alone proves nothing. The desktop app adds it as a header from its main
// process. The secret never sits in process.env, so nothing the server spawns inherits it.
export const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]", "::1"])

export const hostname = (value: string | undefined) => {
  if (!value) return undefined
  try {
    return new URL(value.includes("://") ? value : `http://${value}`).hostname
  } catch {
    return "invalid"
  }
}

// From the desktop app: one line on stdin, which it then closes. Else the environment (development), else a new one.
export const fromStdin = process.env[SESSION_STDIN_ENV] === "1" ? readFileSync(0, "utf8").trim() : ""

export const SESSION = fromStdin || process.env[SESSION_ENV] || randomBytes(SESSION_BYTES).toString("hex")

delete process.env[SESSION_ENV]

delete process.env[SESSION_STDIN_ENV]

export const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

// Open without the secret: the OAuth return (state-bound) and routine webhooks (token-bound).
export const signedIn = (headers: Readonly<Record<string, string | undefined>>, session = SESSION) => same(headers[SESSION_HEADER] ?? "", session)

export function isLocalRequest(headers: Readonly<Record<string, string | undefined>>, path = "/", session = SESSION): boolean {
  const host = hostname(headers.host)
  if (!host || !LOCAL.has(host)) return false
  if (headers.origin) {
    try {
      if (new URL(headers.origin).host !== headers.host) return false // "null" (sandbox, file://) throws: rejected
    } catch {
      return false
    }
  }
  return isReturnPath(path) || signedIn(headers, session)
}

// Lists changed through the API (any person, any device): the `changes` stream tells every client which one, by the
// path's first part. A team member's project list also changes when an admin adds them (/api/team/projects).
// ponytail: one process, so one module-level hub.
export const LIST_OF: Record<string, ListChanged["list"]> = { projects: "projects", chats: "chats", agents: "agents", teams: "teams", routines: "routines", memories: "memories", tasks: "tasks", team: "projects", pause: "pause" }

export const Changes = HttpRouter.middleware(
  (app) =>
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      const res = yield* app
      const list = LIST_OF[canonicalPath(req.url)?.split("/")[2]?.toLowerCase() ?? ""]
      if (list && req.method !== "GET" && req.method !== "HEAD" && res.status < 400) yield* PubSub.publish(changes, { list })
      return res
    }),
  { global: true }
)

export const LocalOnly = HttpRouter.middleware(
  (app) =>
    Effect.gen(function* () {
      const req = yield* HttpServerRequest.HttpServerRequest
      const path = canonicalPath(req.url) // the path the router will run (capabilities.ts); one it can't read is refused
      return path !== undefined && isLocalRequest(req.headers, path) ? yield* app.pipe(Effect.provideService(Actor, LOCAL_ACTOR)) : HttpServerResponse.text("forbidden", { status: 403 })
    }),
  { global: true }
)
