// Server mode's front door (spec 014): the guard every request passes. Only devices come in (devices.ts): no browser
// sign-in, no setup page. Locally none of this is loaded (main.ts keeps LocalOnly and the per-launch secret).
import type { ServerInfo } from "@zorel/contracts/routes"
import { Effect, Layer } from "effect"
import { HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { Actor, People, Peer } from "#server/access/access"
import { hasOwner, personOf, roleOf, sessionCookie, teamName, type ZorelAuth } from "./auth"
import type { ServerMode } from "./server-mode"
import { teamRoutes } from "./team-routes"
import { canonicalPath, capabilityOf, phoneCheck, isSelfSigned, ruleOf, SIGNATURE_HEADERS, SIGNED_CAPABILITIES, adminCheck, SAFE_METHODS as SAFE } from "@zorel/contracts/capabilities"
import { deviceKindOf, deviceRoutes, peerOf, requestSignatures, type ServerIdentity } from "#server/devices/devices"
import { FolderRoots } from "#server/workspace/folders"
import { CLOSE_GRACE_MS, LiveSessions, OpenSockets, SocketEnd } from "./live-sessions"
import { mayReach } from "#server/access/visibility"
import { GOOGLE_CALLBACK } from "#server/agenda/google"
import { CSRF_HEADER, webRoutes } from "./web"
import { WebPush, webPush } from "#server/devices/web-push"

// Open without a session: the page saying to use the app, a device's claim and sign-in (checked by the code or its
// signature), a program's /mcp (its own token, spec 064), OAuth returns (state-bound), routine webhooks and public artifact links (token-bound) and whether this is a server.
// `path` is always the canonical one (capabilities.ts canonicalPath), compared in lower case as the router does.
export const isReturnPath = (path: string) => {
  const p = path.toLowerCase()
  return p === "/api/oauth/callback" || p === GOOGLE_CALLBACK.toLowerCase() || p.startsWith("/api/hooks/") || p.startsWith("/api/public/")
}
export const openPath = (path: string) => {
  const p = path.toLowerCase()
  return (!p.startsWith("/api/") && p !== "/rpc") || p === "/api/server" || signedByDevice(p) || isReturnPath(p)
}
// What programs call (spec 064): /mcp, which asks for their token itself, and a file's one-use address, sent by curl with no
// cookie, no Origin and no token.
const forPrograms = (path: string) => path.toLowerCase() === "/mcp" || path.toLowerCase().startsWith("/mcp/files/")
const deny = (status: number, error: string) => HttpServerResponse.jsonUnsafe({ error }, { status })


// A device's pairing and sign-in: no cookie and no Origin (a phone app), checked by the code or the device's signature.
const signedByDevice = (path: string) => path.toLowerCase() === "/api/devices/claim" || /^\/api\/devices\/[^/]+\/session$/i.test(path)

const isUpgrade = (req: HttpServerRequest.HttpServerRequest) => (req.headers.upgrade ?? "").toLowerCase() === "websocket"
const jsonOf = (raw: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(raw))
  } catch {
    return undefined
  }
}

/** The team's own directory (access.ts People): for each request here, and for the runtime (main.ts). */
export const directoryOf = (a: ZorelAuth) => ({
  exists: (id: string) => roleOf(a, id) !== undefined,
  role: (id: string) => roleOf(a, id),
  name: (id: string) => (a.db.query("SELECT name FROM auth_users WHERE id = ?").get(id) as { name: string } | null)?.name
})

export function serverRoutes<R = never>(mode: ServerMode, a: ZorelAuth, identity: ServerIdentity, onRemoved?: (userId: string) => Effect.Effect<void, never, R>, live = new LiveSessions()) {
  const origin = mode.publicUrl.origin
  const folderLimit = { roots: mode.folderRoots } // a project's folder is picked only inside these (folders.ts)
  const signatures = requestSignatures(a.db)
  const people = directoryOf(a)
  const allowed = new Set([origin, ...(mode.allowedOrigins ?? [])]) // spec 037: the public URL, and only the origins the operator named
  // A device's request against the capability matrix: its kind, whether it carried a valid signature, or why it's
  // refused (a bad signature, whatever the route; a phone's unsigned request that must be signed).
  const deviceCheck = (req: HttpServerRequest.HttpServerRequest, deviceId: string, path: string) =>
    Effect.gen(function* () {
      const url = new URL(req.url, "http://x")
      const upgrade = isUpgrade(req)
      const signedHeader = req.headers[SIGNATURE_HEADERS.signature] !== undefined
      const rule = ruleOf(req.method, path)
      // The body counts in the signature, and some rules read it (what a change sets): read once, cached for the handler.
      const withBody = !upgrade && !SAFE.has(req.method) && (signedHeader || typeof rule?.capability === "function")
      const raw = withBody ? new Uint8Array(yield* Effect.orElseSucceed(req.arrayBuffer, () => new ArrayBuffer(0))) : new Uint8Array()
      const check = yield* signatures(deviceId, req.method, url.pathname + url.search, req.headers, raw)
      if (check === "invalid") return { denied: deny(403, "bad_signature") }
      const kind = deviceKindOf(a.db, deviceId)
      if (kind === "phone" && phoneCheck(req.method, path)) return { denied: deny(403, "read_only_on_phone") }
      const capability = capabilityOf(req.method, path, { body: withBody ? jsonOf(raw) : undefined, deviceId, upgrade })
      const signed = check === "valid"
      if (kind === "phone" && SIGNED_CAPABILITIES.has(capability) && !signed && !isSelfSigned(req.method, path))
        return { denied: HttpServerResponse.jsonUnsafe({ error: "signature_required", capability }, { status: 403 }) }
      return { kind, signed }
    })
  // Every request: an Origin, when sent, must be the public URL (other sites can't act or open sockets with the
  // person's cookie); a request that changes something from a browser must say it's same-origin; past the open paths,
  // a signed-in team member, who becomes the request's Actor.
  const push = webPush(identity)
  const Guard = HttpRouter.middleware(
    (app) =>
      Effect.gen(function* () {
        const req = yield* HttpServerRequest.HttpServerRequest
        const path = canonicalPath(req.url) // what the router will run: every check below is on this one path
        if (path === undefined) return deny(400, "bad_path")
        // The public name of /mcp serves nothing else, whatever the tunnel in front lets through.
        if (mode.mcpUrl && req.headers.host?.toLowerCase() === mode.mcpUrl.host && !forPrograms(path)) return deny(404, "not_found")
        const unsafe = !SAFE.has(req.method)
        if (req.headers.origin && !allowed.has(req.headers.origin)) return deny(403, "wrong_origin")
        if (unsafe && req.headers["sec-fetch-site"] && req.headers["sec-fetch-site"] !== "same-origin") return deny(403, "cross_site")
        if (unsafe && !req.headers.origin && !req.headers.authorization && !signedByDevice(path) && !forPrograms(path)) return deny(403, "no_origin") // a browser always sends it; devices use a bearer
        if (openPath(path)) return yield* app.pipe(Effect.provideService(People, people), Effect.provideService(Peer, (r) => peerOf(mode, r))) // open routes limit by the real client address
        // A browser's cookie (spec 037; only with a web build) is ambient: the site it comes from must be this one, a change
        // carries the header only our page can set, and a socket says where it opens from (a browser always does).
        // A bearer isn't ambient, so a request that carries one skips this.
        if (!req.headers.authorization && sessionCookie(a, req.headers)) {
          const site = req.headers["sec-fetch-site"]
          const sameSiteSocket = site === "same-site" && isUpgrade(req) && !!req.headers.origin // an origin the operator named (checked above)
          if (site && site !== "same-origin" && !sameSiteSocket && !(site === "none" && !unsafe && !isUpgrade(req))) return deny(403, "cross_site")
          if (unsafe && req.headers[CSRF_HEADER] !== "1") return deny(403, "csrf")
          if (isUpgrade(req) && !req.headers.origin) return deny(403, "no_origin")
        }
        const person = yield* personOf(a, req.headers)
        if (!person) return deny(401, "signed_out")
        const refused = adminCheck(req.method, path, person)
        if (refused) return deny(403, refused)
        // A chat, project or attachment the person can't see answers as if it didn't exist.
        if (!(yield* mayReach(person, path, new URLSearchParams(req.url.includes("?") ? req.url.slice(req.url.indexOf("?") + 1) : "")))) return deny(404, "not_found")
        // What a device may do (packages/contracts capabilities.ts): reading and working are free; a phone signs what
        // decides, controls or changes for everyone. Whether it's a device comes from the session, not from the header
        // that carried the token.
        const device = person.deviceId ? yield* deviceCheck(req, person.deviceId, path) : undefined
        if (device && "denied" in device) return device.denied
        const actor = { id: person.id, role: person.role, device: person.deviceId !== undefined, deviceKind: device?.kind, signed: device?.signed ?? false }
        const served = app.pipe(Effect.provideService(Actor, actor), Effect.provideService(People, people), Effect.provideService(WebPush, push), Effect.provideService(FolderRoots, folderLimit), Effect.provideService(Peer, (r) => peerOf(mode, r)), Effect.provideService(OpenSockets, live))
        if (!isUpgrade(req) || !person.session) return yield* served
        // A socket lives as long as what let it in (live-sessions.ts): its handler hears why it ends and closes with the
        // code; one that doesn't (the RPC's) is cut a moment later.
        const held = live.hold({ personId: person.id, sessionId: person.session.id, deviceId: person.deviceId ?? person.browserId, expiresAt: person.session.expiresAt })
        return yield* served.pipe(
          Effect.provideService(SocketEnd, held.ended),
          Effect.raceFirst(Effect.promise(() => held.ended).pipe(Effect.delay(CLOSE_GRACE_MS), Effect.as(HttpServerResponse.empty()))),
          Effect.ensuring(Effect.sync(held.release))
        )
      }),
    { global: true }
  )

  // Whether this is a server, whether it still needs its first owner (`zorel-server pair` makes its invite) and the
  // team's name once an admin gave one (a phone shows it before the address), and its key's fingerprint (an invite's
  // `fp`: the desktop shows "verified" before it spends the code). Open: nothing else is said here.
  const ServerInfo = HttpRouter.add("GET", "/api/server", () =>
    Effect.sync(() => {
      const name = teamName(a)
      return HttpServerResponse.jsonUnsafe({ mode: "server", needsOwner: !hasOwner(a), ...(name && { name }), fingerprint: identity.fingerprint } satisfies ServerInfo)
    })
  )

  const routes = Layer.mergeAll(Guard, ServerInfo, teamRoutes(a, onRemoved, live, { url: mode.publicUrl.origin, fp: identity.fingerprint, web: mode.webDir !== undefined }), deviceRoutes(mode, a, identity, live), ...(mode.webDir ? [webRoutes(mode, a, live, identity)] : []))
  return Object.assign(routes, { ui: mode.webDir !== undefined }) // `ui`: the web app answers browsers, so main.ts leaves out its one-page answer
}
