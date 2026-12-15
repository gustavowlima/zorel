// Web access on a team server (spec 037): the React app's static build, and a browser's way in that reuses what the
// server already has. Only when ZOREL_WEB_DIR is set; without it none of this exists and the server answers browsers
// as before. A browser signs in on the engine's own pages with an e-mail and a password (Better Auth's emailAndPassword,
// its routes unmounted: these are ours, behind the guard), an account made only from an invitation, and gets a
// first-party session cookie: HttpOnly (the page's scripts never see it), SameSite=Strict, `__Host-` and Secure on
// https. The cookie is a Better Auth session like a device's, with no device behind it; auth.ts `personOf` turns it
// into the bearer the rest already understands, so roles, visibility and revocation are unchanged. Spec 037.
import { createHash } from "node:crypto"
import { realpathSync, statSync } from "node:fs"
import { extname, join, sep } from "node:path"
import { Effect, Layer } from "effect"
import { HttpRouter, type HttpServerRequest, HttpServerResponse } from "effect/http"
import { addPerson, auditRaw, browserName, checkPassword, dropSessions, endBrowser, emailTaken, hasPlaceholderEmail, normalizeEmail, personOf, roleOf, setCredential, WEB_ABSOLUTE_MS, WEB_AGENT, WEB_IDLE_MS, type ZorelAuth } from "./auth.ts"
import { MAX_PASSWORD, MIN_PASSWORD, passwordProblem, throttle } from "./passwords.ts"
import { type CopyKey, type Locale, localeOf, type MessageKey, t } from "./web-copy.ts"
import { claimLimit, peerOf } from "./devices.ts"
import { ENDED, type LiveSessions } from "./live-sessions.ts"
import { clip, codeFailure, peekCode, useCode } from "./pairing.ts"
import type { ServerMode } from "./server-mode.ts"

export const CSRF_HEADER = "x-zorel-csrf" // the page sets it on every call that changes something; a form on another site can't

// ---- static files -----------------------------------------------------------------------------------------------


// A bundler's hashed file (assets/index-DfK3a1bC.js): its name changes with its content, so it's kept for a year.
const HASHED = /^\/assets\/.+-[A-Za-z0-9_-]{8,}\.[a-z0-9]+$/
export const cacheOf = (urlPath: string) => (HASHED.test(urlPath) ? "public, max-age=31536000, immutable" : "no-cache")

// The file a URL path names inside `root` (a real path), or undefined. One decode only; no NUL, backslash or hidden
// (dot) segment, so `..`, `.env` and `.git` never resolve; the real path of the result must still be inside the root
// (a link pointing out is refused) and a file.
export function resolveStatic(root: string, urlPath: string): string | undefined {
  let rel: string
  try {
    rel = decodeURIComponent(urlPath)
  } catch {
    return undefined
  }
  if (rel.includes("\0") || rel.includes("\\") || (process.platform === "win32" && rel.includes(":"))) return undefined
  const parts = rel.split("/").filter(Boolean)
  if (parts.some((p) => p.startsWith("."))) return undefined
  try {
    const real = realpathSync(join(root, ...(parts.length ? parts : ["index.html"])))
    return real.startsWith(root + sep) && statSync(real).isFile() ? real : undefined
  } catch {
    return undefined
  }
}

// What a browser gets with every page of ours: scripts and connections only from this server, nothing frames it, no
// referrer leaves. `connect-src` names the server's own origin and its WebSocket twin (Safari doesn't count 'self' for
// ws:). Styles may be inline (React's style attributes); scripts never.
export function securityHeaders(mode: ServerMode): Record<string, string> {
  const origin = mode.publicUrl.origin
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' ${origin} ${origin.replace(/^http/, "ws")}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'"
  ].join("; ")
  return {
    "content-security-policy": csp,
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin", // not no-referrer: with it a browser sends `Origin: null` on a form POST, and the Origin check refuses sign-in
    "x-frame-options": "DENY",
    "cross-origin-opener-policy": "same-origin"
  }
}

// ---- the engine's own pages ----------------------------------------------------------------------------------------

// The sign-in pages carry their own stylesheet (the CSP allows only this hash): the app's design tokens, written out
// (packages/ui/src/tokens.css), because these pages load before and apart from the app. The form sits on an opaque
// panel, so the background's rings never cross a field; borders and focus keep 3:1 against it; inputs are 16px (no
// zoom on iOS); the button is the app's pressed blue, 4.8:1 with white.
const PAGE_CSS = `*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:radial-gradient(60rem 36rem at 50% -8%,rgba(10,132,255,.1),transparent 70%),#000;color:#fff;font:14px/21px system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(26rem,100%)}
form{display:grid;gap:14px;padding:28px 24px 12px;border-radius:28px;border:1px solid rgba(255,255,255,.1);background:#111112;box-shadow:0 24px 60px rgba(0,0,0,.55)}
.mark{justify-self:center;width:44px;height:44px;margin-bottom:6px}
h1{margin:0;text-align:center;font-size:30px;line-height:35px;font-weight:700;letter-spacing:-.01em}
.lead{margin:-6px 0 8px;text-align:center;color:rgba(235,235,245,.6)}
.err{margin:0;text-align:center;color:#ff6961}
.err:empty{display:none}
.f{display:grid;gap:6px}
label{font-size:13px;font-weight:500;color:rgba(235,235,245,.82)}
small{font-size:12.5px;font-weight:400;color:#8a8b97}
code{padding:1px 6px;border-radius:6px;background:rgba(255,255,255,.08);color:rgba(235,235,245,.82);font:12px ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
input{width:100%;height:44px;padding:0 18px;border-radius:999px;border:1px solid rgba(235,235,245,.5);background:rgba(210,214,240,.035);color:#fff;font:inherit;font-size:16px;outline:none;transition:border-color .15s}
input:focus{border-color:#7aa9ff;outline:2px solid #7aa9ff;outline-offset:2px}
input[aria-invalid=true]{border-color:#ff6961}
.pw{position:relative}
.pw input{padding-right:88px}
.pw button{position:absolute;right:5px;top:5px;height:34px;margin:0;padding:0 14px;background:transparent;color:rgba(235,235,245,.82);font-size:13px;font-weight:500}
.pw button:hover{color:#fff;background:rgba(255,255,255,.08)}
button{border:0;border-radius:999px;font:inherit;font-weight:600;cursor:pointer;transition:background .15s,transform .12s}
.go{height:44px;margin-top:4px;background:#0070e0;color:#fff}
.go:hover{background:#0062c4}
button:active{transform:scale(.98)}
[hidden]{display:none!important}
button:focus-visible,a:focus-visible{outline:2px solid #7aa9ff;outline-offset:2px}
.bg{position:fixed;inset:0;z-index:-1;overflow:hidden;pointer-events:none}
.bg .glow{position:absolute;inset:0;background:radial-gradient(34rem 26rem at var(--gx,50%) var(--gy,34%),rgba(10,132,255,.09),transparent 70%)}
.bg svg{position:absolute;inset:0;width:100%;height:100%;transition:transform .7s cubic-bezier(.2,.7,.2,1);will-change:transform}
.bg .l1{transform:translate3d(calc(var(--mx,0)*-6px),calc(var(--my,0)*-6px),0)}
.bg .l2{transform:translate3d(calc(var(--mx,0)*-14px),calc(var(--my,0)*-14px),0)}
.bg .l3{transform:translate3d(calc(var(--mx,0)*-26px),calc(var(--my,0)*-26px),0)}
@keyframes turn{to{transform:rotate(360deg)}}
.bg .spin{transform-origin:600px 360px;animation:turn 240s linear infinite}
.bg{animation:fade 1.2s ease-out backwards}
@keyframes fade{from{opacity:0}}
@media(prefers-reduced-motion:no-preference){@view-transition{navigation:auto}}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
@keyframes tell{from{opacity:0;transform:translateY(-3px)}}
@keyframes shake{20%{transform:translateX(-6px)}45%{transform:translateX(5px)}70%{transform:translateX(-3px)}}
form>*{animation:rise .4s cubic-bezier(.2,.7,.2,1) backwards}
form>:nth-child(2){animation-delay:.04s}
form>:nth-child(3){animation-delay:.08s}
form>:nth-child(n+4){animation-delay:.12s}
form.again>*{animation:none}
form.again{animation:shake .38s ease-out}
form.again .err{animation:tell .25s ease-out}
nav{display:flex;justify-content:center;flex-wrap:wrap;column-gap:6px;margin-top:-6px;font-size:13px}
a{display:inline-flex;align-items:center;min-height:44px;padding:0 10px;color:rgba(235,235,245,.7);text-decoration:none;border-radius:999px}
a:hover{color:#fff}

/* Invitation signup has four fields and two hints. Keep the heading compact. */
main.join{width:min(28rem,100%);min-width:0}
.join form{grid-template-columns:minmax(0,1fr);padding:26px clamp(18px,5vw,32px) 10px;border-radius:22px}
.join h1{display:flex;align-items:center;gap:10px;text-align:left;font-size:clamp(21px,6vw,26px);line-height:1.2;letter-spacing:-.025em}
.join .mark{flex:none;width:36px;height:36px;margin:0 0 0 -4px}
.join .lead,.join .err{text-align:left;text-wrap:pretty}
.join .lead{margin:-6px 0 6px;color:#b5b6c1}
.join .f{grid-template-columns:minmax(0,1fr)}
.join .pw{min-width:0}
.join label{color:#e4e4ec}
.join input{min-width:0;padding-left:13px;border-radius:11px;background:#1b1b1f}
.join small{color:#a6a7b4;line-height:18px;text-wrap:pretty}
.join code{white-space:nowrap}
.join .go{border-radius:12px;height:46px}
.join a{color:#a6caff}
.join a:hover{text-decoration:underline;text-underline-offset:3px}
@media(max-width:400px){.join form{padding-top:20px;gap:12px}}
@media(prefers-reduced-motion:reduce){input,button{transition:none}form,form>*,form .err,.bg,.bg .spin{animation:none!important}.bg svg{transition:none}}`
// An empty required field stops the submit here (no request, no failed try counted against the address): the message
// names the field, the field is marked and focused. A password gets Show/Hide and, where a minimum applies, a running
// count. Without the script (blocked) the form still works and the server answers an empty one.
// The pointer moves the background's three layers by different amounts (parallax) and its glow; off with reduced motion.
const PAGE_SCRIPT = `const f=document.forms[0],e=f.querySelector(".err"),r=[...f.querySelectorAll("input[required]")],p=f.querySelector("input[type=password]"),t=f.querySelector("[data-toggle]"),h=f.querySelector("[data-count]");f.addEventListener("submit",v=>{const i=r.find(x=>!x.value.trim());r.forEach(x=>x.setAttribute("aria-invalid",String(!x.value.trim())));if(i){v.preventDefault();e.textContent=f.dataset.empty.replace("{field}",i.labels[0].textContent);i.focus()}});r.forEach(x=>x.addEventListener("input",()=>x.removeAttribute("aria-invalid")));if(t){t.hidden=false;t.addEventListener("click",()=>{const s=p.type==="password";p.type=s?"text":"password";t.textContent=s?t.dataset.hide:t.dataset.show;t.setAttribute("aria-pressed",String(s))})}if(h){const b=h.textContent;p.addEventListener("input",()=>{const n=p.value.length;h.textContent=!n?b:n<p.minLength?h.dataset.short.replace("{n}",n):h.dataset.ok})}if(!matchMedia("(prefers-reduced-motion:reduce)").matches){let q=0,e;const d=document.documentElement.style;addEventListener("pointermove",v=>{e=v;q||(q=requestAnimationFrame(()=>{q=0;d.setProperty("--mx",(e.clientX/innerWidth*2-1).toFixed(3));d.setProperty("--my",(e.clientY/innerHeight*2-1).toFixed(3));d.setProperty("--gx",e.clientX+"px");d.setProperty("--gy",e.clientY+"px")}))},{passive:true})}`
const PAGE_CSP = `default-src 'none'; script-src 'sha256-${createHash("sha256").update(PAGE_SCRIPT).digest("base64")}'; style-src 'sha256-${createHash("sha256").update(PAGE_CSS).digest("base64")}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`
type Kind = "login" | "join" | "reset"
// The brand mark (apps/web/src/shell/brand-mark.tsx): a Z of seven pointy-top honeycomb cells, the same drawing, in the dark theme's colours.
const MARK = (() => {
  const C = 15
  const W = C * Math.sqrt(3)
  const cells: Array<[number, number, string]> = [[-W, -1.5 * C, "#7aa9ff"], [0, -1.5 * C, "#7aa9ff"], [W, -1.5 * C, "#7aa9ff"], [W / 2, 0, "#fff"], [-W, 1.5 * C, "#0a84ff"], [0, 1.5 * C, "#0a84ff"], [W, 1.5 * C, "#0a84ff"]]
  const cell = ([x, y, fill]: [number, number, string]) => {
    const points = Array.from({ length: 6 }, (_, j) => {
      const a = ((-90 + 60 * j) * Math.PI) / 180
      return `${(50 + x + Math.cos(a) * (C * 0.9 - 0.9)).toFixed(1)},${(50 + y + Math.sin(a) * (C * 0.9 - 0.9)).toFixed(1)}`
    }).join(" ")
    return `<polygon points="${points}" fill="${fill}" stroke="${fill}" stroke-width="1.8" stroke-linejoin="round"/>`
  }
  return `<svg class="mark" viewBox="0 0 100 100" aria-hidden="true">${cells.map(cell).join("")}</svg>`
})()
type Field = { name: string; label: CopyKey; hint?: CopyKey; type?: string; auto?: string; required?: boolean; max: number }
const EMAIL: Field = { name: "email", label: "f.email", type: "email", auto: "username", required: true, max: 254 }
const NEW_PASSWORD: Field = { name: "password", label: "f.password", hint: "h.password", type: "password", auto: "new-password", required: true, max: MAX_PASSWORD }
const PAGES: Record<Kind, { fields: Field[]; links: Array<[string, CopyKey]> }> = {
  login: { fields: [EMAIL, { name: "password", label: "f.password", type: "password", auto: "current-password", required: true, max: MAX_PASSWORD }], links: [["/reset", "login.reset"]] },
  join: { fields: [{ name: "code", label: "f.invite", hint: "h.invite", required: true, max: 32 }, { name: "person", label: "f.name", auto: "name", required: true, max: 80 }, EMAIL, NEW_PASSWORD], links: [["/login", "join.login"]] },
  reset: { fields: [{ name: "code", label: "f.resetCode", hint: "h.resetCode", required: true, max: 32 }, { ...EMAIL, hint: "h.emailOptional", required: false }, NEW_PASSWORD], links: [["/login", "reset.login"]] }
}
// The field an error is about: it alone gets the focus and the red border.
const FIELD_OF: Partial<Record<MessageKey, string>> = { bad_login: "password", code_invalid: "code", code_used: "code", code_expired: "code", wrong_address: "email", bad_email: "email", email_unusable: "email", name_needed: "person", too_short: "password", too_long: "password", too_common: "password", too_simple: "password", has_email: "password" }
const page = (locale: Locale, kind: Kind, error?: MessageKey, keep: Record<string, string> = {}, prefill = "") => {
  const p = PAGES[kind]
  const vars = { min: MIN_PASSWORD, max: MAX_PASSWORD }
  const say = (key: CopyKey) => Bun.escapeHTML(t(locale, key, vars))
  const hintOf = (key: CopyKey) => say(key).replace(/`([^`]+)`/g, "<code>$1</code>") // `…` marks a command
  const field = (f: Field) => {
    const id = `f-${f.name}`
    const secret = f.type === "password"
    const bad = error !== undefined && FIELD_OF[error] === f.name
    const input = `<input id="${id}" name="${f.name}" type="${f.type ?? "text"}"${f.auto ? ` autocomplete="${f.auto}"` : ' autocomplete="off"'}${f.required ? " required" : ""} maxlength="${f.max}"${f.hint ? ` aria-describedby="${id}-h"` : ""}${bad ? ' autofocus aria-invalid="true"' : ""}${secret ? ` minlength="${kind === "login" ? 1 : MIN_PASSWORD}"` : ` value="${Bun.escapeHTML(f.name === "code" ? prefill : (keep[f.name] ?? ""))}"`} spellcheck="false">`
    const box = secret ? `<div class="pw">${input}<button type="button" hidden data-toggle data-show="${say("ui.show")}" data-hide="${say("ui.hide")}" aria-pressed="false">${say("ui.show")}</button></div>` : input
    const count = secret ? ` data-count data-short="${say("ui.short")}" data-ok="${say("ui.ok")}"` : ""
    return `<div class="f"><label for="${id}">${say(f.label)}</label>${box}${f.hint ? `<small id="${id}-h"${count}>${hintOf(f.hint)}</small>` : ""}</div>`
  }
  const title = say(`${kind}.title`)
  const heading = kind === "join" ? `<h1>${MARK}${title}</h1>` : `${MARK}<h1>${title}</h1>`
  return `<!doctype html><html lang="${locale}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Zorel</title><style>${PAGE_CSS}</style><body>${BG}<main${kind === "join" ? ' class="join"' : ""}><form method="post" action="/${kind}" novalidate data-empty="${say("ui.empty")}"${error ? ' class="again"' : ""}>${heading}<p class="lead">${say(`${kind}.lead`)}</p><p class="err" role="alert">${error ? say(`m.${error}`) : ""}</p>${p.fields.map(field).join("")}<button class="go" type="submit">${say(`${kind}.button`)}</button><nav>${p.links.map(([h, k]) => `<a href="${h}">${say(k)}</a>`).join("")}</nav></form></main><script>${PAGE_SCRIPT}</script></body></html>`
}

const BG = `<div class="bg" aria-hidden="true"><div class="glow"></div><svg class="l1" viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" fill="none" stroke="rgba(255,255,255,.05)"><circle cx="600" cy="360" r="180"/><circle cx="600" cy="360" r="300"/><circle cx="600" cy="360" r="430"/><circle cx="600" cy="360" r="580"/></svg><svg class="l2" viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" fill="none" stroke-linecap="round"><g class="spin"><path d="M340 210A300 300 0 0 1 750 100" stroke="rgba(10,132,255,.32)" stroke-width="2.5"/><path d="M444 450A180 180 0 0 1 538 191" stroke="rgba(255,255,255,.12)" stroke-width="2.5"/><path d="M1023 435A430 430 0 0 1 747 764" stroke="rgba(255,255,255,.1)" stroke-width="2.5"/><path d="M55 162A580 580 0 0 1 499 -211" stroke="rgba(10,132,255,.2)" stroke-width="2.5"/></g></svg><svg class="l3" viewBox="0 0 1200 720" preserveAspectRatio="xMidYMid slice" fill="rgba(255,255,255,.28)"><g class="spin"><circle cx="340" cy="210" r="4" fill="rgba(10,132,255,.7)"/><circle cx="750" cy="100" r="3"/><circle cx="444" cy="450" r="3"/><circle cx="538" cy="191" r="4"/><circle cx="1023" cy="435" r="3"/><circle cx="747" cy="764" r="4" fill="rgba(10,132,255,.55)"/><circle cx="55" cy="162" r="3"/><circle cx="780" cy="360" r="2.5"/><circle cx="170" cy="360" r="2.5"/><circle cx="600" cy="60" r="2.5"/></g></svg></div>`

const MAX_FORM = 4096
const hashOf = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 12)

// ---- routes -------------------------------------------------------------------------------------------------------

export function webRoutes(mode: ServerMode, a: ZorelAuth, live: LiveSessions) {
  const root = mode.webDir!
  const cookie = a.cookie!
  const secure = mode.publicUrl.protocol === "https:"
  const headers = securityHeaders(mode)
  const attrs = `Path=/; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`
  const requests = claimLimit(30) // requests to the sign-in pages a minute from one address…
  const overall = claimLimit(300) // …and all of them together
  const byEmail = throttle(5) // failed sign-ins: 5 free per e-mail as typed (real or not), then a growing lock; a success releases it
  const byPeer = throttle(20)
  const byPerson = throttle(5) // wrong "current password" on a signed-in person's own changes
  const json = (body: unknown, status = 200, extra: Record<string, string> = {}) => HttpServerResponse.jsonUnsafe(body, { status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra } })
  const html = (req: HttpServerRequest.HttpServerRequest, kind: Kind, error?: MessageKey, status = 200, keep?: Record<string, string>, prefill?: string) =>
    HttpServerResponse.text(page(localeOf(req.headers["accept-language"]), kind, error, keep, prefill), {
      status,
      contentType: "text/html; charset=utf-8",
      headers: { "content-security-policy": PAGE_CSP, "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-frame-options": "DENY" }
    })
  // Never a stack trace to the browser: the cause goes to the log, the person gets a plain 500.
  const safe = <E, R>(what: string, e: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
    e.pipe(Effect.catchCause((cause) => Effect.logError(`web ${what} failed`, cause).pipe(Effect.as(json({ error: "server_error" }, 500)))))
  const audit = (action: string, actorId: string, name: string, outcome: "success" | "failure" | "denied" = "success") => auditRaw(a.db, { action, actorId, target: { type: "account", id: actorId, name }, outcome })

  // A form's fields, size-limited; empty when the body is too big or not readable.
  const formOf = (req: HttpServerRequest.HttpServerRequest) =>
    Effect.gen(function* () {
      const text = Number(req.headers["content-length"] ?? 0) > MAX_FORM ? "" : yield* Effect.orElseSucceed(req.text, () => "")
      const f = new URLSearchParams(text.length > MAX_FORM ? "" : text)
      return (name: string, max: number) => (f.get(name) ?? "").slice(0, max)
    })
  const tooMany = (req: HttpServerRequest.HttpServerRequest) => !requests(peerOf(mode, req)) || !overall("*")
  // A session and its cookie, then back to the app.
  // Every connection is a device (spec 037): the browser gets a device row under the person (no key; its session is it),
  // named from its User-Agent, and the session names the device.
  const signedIn = (personId: string, req: HttpServerRequest.HttpServerRequest) =>
    Effect.gen(function* () {
      const ctx = yield* Effect.promise(() => a.auth.$context)
      const deviceId = crypto.randomUUID()
      const name = browserName(req.headers["user-agent"])
      const now = Date.now()
      a.db.query("INSERT INTO devices (id, person_id, name, kind, public_key, state, created_at, used_at) VALUES (?, ?, ?, 'browser', '', 'active', ?, ?)").run(deviceId, personId, name, now, now)
      auditRaw(a.db, { action: "device.created", actorId: personId, target: { type: "device", id: deviceId, name } })
      const session = yield* Effect.promise(() => ctx.internalAdapter.createSession(personId, false, { expiresAt: new Date(now + WEB_IDLE_MS), userAgent: `${WEB_AGENT}${deviceId}` }, true))
      return HttpServerResponse.empty({ status: 303, headers: { location: "/", "cache-control": "no-store", "set-cookie": `${cookie}=${session.token}; ${attrs}; Max-Age=${WEB_ABSOLUTE_MS / 1000}` } })
    })
  const endSessions = (personId: string, except?: string) => {
    for (const id of dropSessions(a, personId, except)) live.end({ sessionId: id }, ENDED.expired)
  }

  // A server with no owner yet has nobody to sign in: its sign-in page sends to the sign-up, where the first owner's code goes.
  const noOwner = () => (a.db.query("SELECT COUNT(*) AS n FROM auth_members WHERE role LIKE '%owner%'").get() as { n: number }).n === 0
  const LoginPage = HttpRouter.add("GET", "/login", (req) =>
    Effect.succeed(noOwner() ? HttpServerResponse.empty({ status: 303, headers: { location: "/join", "cache-control": "no-store" } }) : html(req, "login"))
  )
  const JoinPage = HttpRouter.add("GET", "/join", (req) => Effect.succeed(html(req, "join", undefined, 200, undefined, new URL(req.url, "http://x").searchParams.get("code")?.slice(0, 32) ?? "")))
  const ResetPage = HttpRouter.add("GET", "/reset", (req) => Effect.succeed(html(req, "reset")))

  // E-mail and password. A wrong password and an unknown e-mail answer and take the same; failures and locks are
  // audited (the e-mail only as a short hash); a lock is keyed on what was typed, so it says nothing about who exists.
  const Login = HttpRouter.add("POST", "/login", (req) =>
    safe(
      "login",
      Effect.gen(function* () {
        if (tooMany(req)) return html(req, "login", "locked", 429)
        const field = yield* formOf(req)
        const typed = field("email", 254).trim().toLowerCase()
        const email = normalizeEmail(typed)
        const password = field("password", MAX_PASSWORD + 1)
        const ek = `e:${typed}`
        const pk = `p:${peerOf(mode, req)}`
        if (byEmail.locked(ek) || byPeer.locked(pk)) return html(req, "login", "locked", 429, { email: typed })
        const id = password.length > MAX_PASSWORD ? undefined : yield* Effect.promise(() => checkPassword(a, email ?? "nobody@example.invalid", password))
        if (!id || !email || !roleOf(a, id)) {
          const l1 = byEmail.fail(ek)
          const l2 = byPeer.fail(pk)
          audit("web.sign_in_failed", "anonymous", hashOf(typed), "failure")
          if (l1.justLocked || l2.justLocked) audit("web.locked", "anonymous", hashOf(typed), "denied")
          return l1.locked || l2.locked ? html(req, "login", "locked", 429, { email: typed }) : html(req, "login", "bad_login", 401, { email: typed })
        }
        byEmail.release(ek) // a typo before this doesn't count against the real person
        return yield* signedIn(id, req)
      })
    )
  )

  // No open registration: only a role invitation (and the first owner's, from `zorel-server pair`) makes an account,
  // with the e-mail it is bound to when it was made for one address.
  const Join = HttpRouter.add("POST", "/join", (req) =>
    safe(
      "join",
      Effect.gen(function* () {
        if (tooMany(req)) return html(req, "join", "locked", 429)
        const field = yield* formOf(req)
        const keep = { person: field("person", 80), email: field("email", 254) }
        const code = clip(field("code", 32), 32)
        const name = clip(keep.person, 80)
        const email = normalizeEmail(keep.email)
        const password = field("password", MAX_PASSWORD + 1)
        const pk = `p:${peerOf(mode, req)}`
        const refuse = (key: MessageKey, status = 400) => html(req, "join", key, status, keep)
        if (byPeer.locked(pk)) return refuse("locked", 429)
        const peeked = code ? peekCode(a.db, code) : undefined
        if (!code || !peeked?.role) return (byPeer.fail(pk), refuse(code ? codeFailure(a.db, code) : "code_invalid", 401))
        if (!name) return refuse("name_needed")
        if (!email) return refuse("bad_email")
        if (peeked.email && peeked.email !== email) return refuse("wrong_address") // not spent
        const weak = passwordProblem(password, email)
        if (weak) return refuse(weak)
        if (yield* Effect.promise(() => emailTaken(a, email))) return refuse("email_unusable")
        const used = useCode(a.db, code)
        if (!used?.role) return refuse("code_invalid", 401)
        const personId = yield* Effect.promise(() => addPerson(a, name, used.role, { email, password }))
        auditRaw(a.db, { action: "team.joined", actorId: personId, target: { type: "person", id: personId, name: `${name} (${used.role})` } })
        return yield* signedIn(personId, req)
      })
    )
  )

  // Reset: a code an owner or admin made for this person (the existing member code, audited when made). It sets the
  // password, and the e-mail too for someone who only has a device's placeholder. Every session of the person ends.
  const Reset = HttpRouter.add("POST", "/reset", (req) =>
    safe(
      "reset",
      Effect.gen(function* () {
        if (tooMany(req)) return html(req, "reset", "locked", 429)
        const field = yield* formOf(req)
        const keep = { email: field("email", 254) }
        const code = clip(field("code", 32), 32)
        const password = field("password", MAX_PASSWORD + 1)
        const pk = `p:${peerOf(mode, req)}`
        const refuse = (key: MessageKey, status = 400) => html(req, "reset", key, status, keep)
        if (byPeer.locked(pk)) return refuse("locked", 429)
        const peeked = code ? peekCode(a.db, code) : undefined
        const personId = peeked?.personId
        if (!code || !personId || !roleOf(a, personId)) return (byPeer.fail(pk), refuse("code_invalid", 401))
        const placeholder = hasPlaceholderEmail(a, personId)
        const email = placeholder ? normalizeEmail(keep.email) : undefined
        if (placeholder && !email) return refuse("bad_email")
        const current = (a.db.query("SELECT email FROM auth_users WHERE id = ?").get(personId) as { email: string }).email
        const weak = passwordProblem(password, email ?? current)
        if (weak) return refuse(weak)
        if (email && (yield* Effect.promise(() => emailTaken(a, email)))) return refuse("email_unusable")
        if (!useCode(a.db, code)) return refuse("code_invalid", 401)
        yield* Effect.promise(() => setCredential(a, personId, password, email))
        endSessions(personId)
        live.end({ personId }, ENDED.expired)
        audit("web.password_reset", personId, "reset code")
        return HttpServerResponse.empty({ status: 303, headers: { location: "/login", "cache-control": "no-store" } })
      })
    )
  )

  const me = (req: HttpServerRequest.HttpServerRequest) => Effect.promise(() => personOf(a, new Headers(req.headers as Record<string, string>)))

  // Who the cookie is (the app asks it on load; a 401 means show /login). Signed in by the guard already.
  const Whoami = HttpRouter.add("GET", "/api/web/session", (req) =>
    safe(
      "session",
      Effect.gen(function* () {
        const p = yield* me(req)
        if (!p) return json({ error: "signed_out" }, 401)
        return json({ id: p.id, name: p.name, role: p.role, expiresAt: p.session?.expiresAt ?? null, via: p.deviceId ? "device" : "web" })
      })
    )
  )

  // Sign out: this browser's session, or every browser of the person (`all`). The sockets they opened close at once.
  const Logout = HttpRouter.add("POST", "/api/web/logout", (req) =>
    safe(
      "logout",
      Effect.gen(function* () {
        const p = yield* me(req)
        if (!p?.session) return json({ error: "signed_out" }, 401)
        const body = (yield* Effect.orElseSucceed(req.json, () => ({}))) as { all?: unknown }
        // This browser's device, or all of the person's browser devices; each one's session goes with it.
        const mine = (
          body.all === true
            ? a.db.query("SELECT id FROM devices WHERE person_id = ? AND kind = 'browser' AND state = 'active'").all(p.id)
            : a.db.query("SELECT id FROM devices WHERE id = ? AND person_id = ? AND kind = 'browser' AND state = 'active'").all(p.browserId ?? "", p.id)
        ) as Array<{ id: string }>
        if (!mine.length) return json({ error: "not_a_web_session" }, 400) // a key-bound device ends by revoking it
        for (const d of mine) {
          a.db.query("DELETE FROM auth_sessions WHERE userAgent = ?").run(`${WEB_AGENT}${d.id}`)
          endBrowser(a, d.id, p.id, "signed out")
          live.end({ deviceId: d.id }, ENDED.expired)
        }
        audit("web.signed_out", p.id, body.all === true ? "all browsers" : "this browser")
        return json({ ok: true }, 200, { "set-cookie": `${cookie}=; ${attrs}; Max-Age=0` })
      })
    )
  )

  // Own password and e-mail changes (Better Auth's own routes are off): the current password every time, limited, and
  // every other session of the person ends.
  const change = (what: "password" | "email") =>
    HttpRouter.add("POST", `/api/web/${what}`, (req) =>
      safe(
        what,
        Effect.gen(function* () {
          const p = yield* me(req)
          if (!p?.session) return json({ error: "signed_out" }, 401)
          const body = (yield* Effect.orElseSucceed(req.json, () => ({}))) as Record<string, unknown>
          const current = typeof body.current === "string" && body.current.length <= MAX_PASSWORD ? body.current : ""
          const row = a.db.query("SELECT email FROM auth_users WHERE id = ?").get(p.id) as { email: string }
          if (byPerson.locked(p.id)) return json({ error: "locked" }, 429)
          if (hasPlaceholderEmail(a, p.id)) return json({ error: "no_password" }, 400) // no credential yet: ask an admin for a reset code
          if ((yield* Effect.promise(() => checkPassword(a, row.email, current))) !== p.id) {
            const l = byPerson.fail(p.id)
            audit(`web.${what}_refused`, p.id, "wrong current password", "failure")
            if (l.justLocked) audit("web.locked", p.id, "own changes", "denied")
            return json({ error: "wrong_password" }, l.locked ? 429 : 403)
          }
          byPerson.release(p.id)
          if (what === "password") {
            const weak = passwordProblem(body.next, row.email)
            if (weak) return json({ error: weak }, 400)
            yield* Effect.promise(() => setCredential(a, p.id, body.next as string))
          } else {
            const email = normalizeEmail(body.email)
            if (!email) return json({ error: "bad_email" }, 400)
            if (email !== row.email && (yield* Effect.promise(() => emailTaken(a, email)))) return json({ error: "email_unusable" }, 400)
            yield* Effect.promise(() => setCredential(a, p.id, current, email))
          }
          endSessions(p.id, p.session.id)
          audit(`web.${what}_changed`, p.id, "own account")
          return json({ ok: true })
        })
      )
    )

  // Everything else a browser asks for (not the API): a file of the build, else the app's index.html so a route of the
  // app opens on reload. A missing file with an extension is a 404, never the page. Open: it's the app's shell, no data.
  const App = HttpRouter.add("GET", "/*", (req) =>
    safe(
      "static",
      Effect.promise(async () => {
        const path = new URL(req.url, "http://x").pathname
        if (path.startsWith("/api/") || path === "/rpc") return json({ error: "not_found" }, 404)
        const file = resolveStatic(root, path)
        const target = file ?? (extname(path) === "" ? resolveStatic(root, "/index.html") : undefined)
        if (!target) return json({ error: "not_found" }, 404)
        const index = !file || file.endsWith(`${sep}index.html`)
        const asset = Bun.file(target)
        return HttpServerResponse.uint8Array(new Uint8Array(await asset.arrayBuffer()), { contentType: asset.type, headers: { ...headers, "cache-control": index ? "no-cache" : cacheOf(path) } })
      })
    )
  )

  return Layer.mergeAll(LoginPage, JoinPage, ResetPage, Login, Join, Reset, Whoami, Logout, change("password"), change("email"), App)
}
