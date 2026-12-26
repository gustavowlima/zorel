# 037 Web access (server mode)

Status: implementing, 2026-11-30. Owner approved reversing spec 022 D11 for SERVER MODE ONLY (ZOREL_SERVER=1) so the React UI
(`apps/desktop-tauri` at the time, now `apps/web`; platform-agnostic, spec 036 D10) also runs in a browser. Desktop mode is unchanged byte for byte: header
secret `x-zorel-token`, loopback only, Origin must match, no UI, no cookie, no e-mail login.

## Decisions

- **D1 Opt in by folder.** `ZOREL_WEB_DIR` (the web build) switches everything here on. Absent = as before: no UI, the one-page
  answer to browsers, no cookie read, no `/login`. Set but without `index.html` = the server refuses to start.
- **D2 E-mail and password is the browser's default sign-in (owner, 2026-11-30)**, with Better Auth's `emailAndPassword` (scrypt
  hasher, credential accounts, its `minPasswordLength`/`maxPasswordLength`), not a hand-made scheme. This replaces the earlier idea of
  a browser holding a WebCrypto device key and exchanging a pairing code for a cookie. Better Auth's HTTP routes stay unmounted
  (`/api/auth/*` is not served): our own routes call its adapter and hasher behind our guard, so only the needed doors exist.
- **D3 No open registration.** An account is made only by redeeming an invite code (pairing.ts, role invite) on `/join` with a name,
  an e-mail and a password. The very first owner is the same: `zorel-server pair` prints the owner invite; redeeming it on `/join`
  (or in the app, with a device) makes the owner and the team. Organization creation stays off.
- **D4 Device sessions stay exactly as they are.** The desktop app and the phone sign in by signing a challenge with their P-256 key
  (spec 014) and get a bearer. Both ways resolve to the same Person and Actor (`personOf`). A browser session is a person's session
  with no device (`userAgent` `web:<id>`): it can decide approvals (a device may not, unless it signs), exactly like the old browser
  login. A person made by a device invite has only a placeholder e-mail (Better Auth's schema needs one); a reset code (D8) lets them
  set a real e-mail and a password and use the web. TODO when the Rust client sends an e-mail on claim: drop the placeholder.
- **D5 Cookie.** The cookie holds a Better Auth session token: `HttpOnly`, `SameSite=Strict`, `Path=/`, no `Domain`, `Secure` and the
  `__Host-` prefix on https (plain `zorel_session` on http for localhost only). Page scripts never see it. A cookie never reaches
  Better Auth as a cookie: `personOf` turns the server's own cookie into the bearer and drops every other cookie.
- **D6 Lifetimes.** Idle 12 h (a use pushes it, at most once a minute) and absolute 7 days from sign-in; the cookie's Max-Age is the
  absolute one. Logout ends this browser; "sign out everywhere" ends all of the person's browsers; both close the sockets they opened
  (4401). Removing a person deletes their sessions (spec 014); a password change or reset deletes every session of the person except
  the one changing it, and ends their sockets. A device re-signs by itself.
- **D7 CSRF and Origin.** A request that carries the cookie (no bearer) must come from this site (`Sec-Fetch-Site` same-origin, or
  `none` on a plain GET), a change must carry `x-zorel-csrf: 1` (a form on another site cannot set a custom header) and have an
  Origin, and a socket upgrade must have an Origin. Origin must be the public URL or one of `ZOREL_ALLOWED_ORIGINS` (exact origins,
  https or localhost, `*` refuses to start). A named origin may open sockets (`same-site` accepted on an upgrade only); it cannot
  change things with the cookie. No CORS headers are sent, so another origin cannot read responses.
- **D8 Passwords.** At least 12 and at most 128 characters; refused when in a small built-in list of common passwords, when it contains
  the e-mail's name part, or has fewer than 5 distinct characters. Constant-time compare (Better Auth's scrypt `verify`); an unknown
  e-mail verifies against a dummy hash so the answer and the time match a wrong password. Limits: sign-in per e-mail (5 failures in 15
  minutes lock it, doubling from 1 minute to 30; the lock is keyed on the typed e-mail whether or not it exists, so it reveals
  nothing) and per peer address (`ZOREL_TRUSTED_PROXIES` respected; 20 failures lock it likewise), plus a per-minute request ceiling.
  Failures and lockouts write audit rows (`web.sign_in_failed`, `web.locked`; the e-mail only as a short hash). Passwords never
  appear in logs, audit or pages.
- **D9 Reset without e-mail (no SMTP).** An owner or admin issues a one-time code for a member (the existing
  `POST /api/team/members/:id/code`, 10 min, audited; an owner's only by an owner). The person redeems it on `/reset` with a new
  password (and an e-mail if they have no real one yet). This is account recovery as strong as the admin who issues it. E-mail
  verification is off; `makeAuth({ mailer })` is the hook: with a mailer Better Auth requires verification and sends through it.
  Nothing builds SMTP.
- **D10 Static serving.** `GET` of the build with correct content types; `index.html` and unhashed files `no-cache`, files under
  `/assets/` with a hash in the name `public, max-age=31536000, immutable`; SPA fallback to `index.html` only for a path with no
  extension (a missing `.js` is a 404, never the page); never `/api/*` or `/rpc`. One decode of the path; NUL, backslash, any dot
  segment (so `..`, `.env`, `.git`) and any link whose real path leaves the folder are refused. Every page carries a CSP
  (`default-src 'self'`, `script-src 'self' 'wasm-unsafe-eval'` (WebAssembly only, for the code editor's colours), `connect-src 'self'` plus the public origin and its `ws(s)` twin, `frame-ancestors 'none'`,
  `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`; styles may be inline), `nosniff`, `Referrer-Policy: no-referrer`,
  `X-Frame-Options: DENY`, COOP same-origin. The engine's own forms use `default-src 'none'` with the style hashed.
- **D12 Every connection is a device (owner, 2026-11-30).** A browser sign-in also inserts a `devices` row under the person: kind
  `browser` (no key; `public_key` empty, so it can never sign a device session), named from the User-Agent ("Chrome on macOS",
  renamable with `PATCH /api/devices/:id`), `created_at`, `used_at` (pushed with the idle lifetime), and its session is
  `userAgent` `web:<deviceId>`. `GET /api/devices` lists desktop, phone and browser together (a member their own, an admin
  everyone's); `DELETE /api/devices/:id` revokes any of them and deletes its session and closes its sockets at once. Logout marks
  this browser's device revoked; "sign out everywhere" revokes all the person's browser devices (key-bound ones stay); a password
  change or reset revokes the browsers whose sessions it ends; removing the member revokes everything (spec 014). A revoked row also
  invalidates a session that survived (checked on every request). Audit: `device.created`, `device.revoked`, `device.renamed`. A
  person with no devices is not locked out: they sign in again. A browser device is not a key-bound device for the approval rule
  (`Actor.device` false): it may decide approvals, like the old browser login (see owner decisions).
- **D13 Practices taken from agentes.chat's Better Auth setup.** `revokeSessionsOnPasswordReset`; `resetPasswordTokenExpiresIn` 1 h
  (ours are 10 min codes); `session.cookieCache` off (every request reads the database); `disabledPaths` for `/verify-password`,
  `/change-password`, `/change-email`, `/sign-up/email` (they would be a limitless guessing oracle for a stolen session; password and
  e-mail changes are `POST /api/web/password` and `/api/web/email`, which need the current password, are limited per person and
  end the other sessions); sign-up closed; an invitation may be bound to an e-mail (`POST /api/team/invitations {role, email}`;
  column `pairing_codes.email`; "This invitation is for another address", not spent); the throttle is released on a successful
  sign-in (for the e-mail key; the address key is not, so one account of the attacker's cannot reset it); trusted origins are the
  public URL plus `ZOREL_ALLOWED_ORIGINS`; the session secret is the vault's `auth-secret` (already derived from nothing else: one
  operator-held file, `vault.key`). Not done: multiSession and the "this wasn't me" undo.
- **D11 Extension point.** Better Auth `twoFactor` and `passkey` slot into `makeAuth`'s plugin list (auth.ts) and into the
  sign-in route's second step. Not enabled.

## Routes (server mode with ZOREL_WEB_DIR)

Open (no session; guard still checks Origin and refuses a change without one): `GET/POST /login`, `GET/POST /join`,
`GET/POST /reset`, static `GET /*`. Signed in: `GET /api/web/session`, `POST /api/web/logout {all?}`,
`POST /api/web/password {current, next}`, `POST /api/web/email {current, email}`, `PATCH /api/devices/:id {name}`. Changes need the current
password. Contracts: `DeviceKind` gained `browser` (the Rust client reads unknown kinds as a computer).

## Authorization

Every API route still passes the guard: signed in, `adminCheck`, `mayReach`. A cookie session is a Person with a role like any other;
removing the person, a revoked session or an expired one answers 401 at once (the session row is the truth, read every request).

## Not done / owner may decide

Whether a browser session may decide approvals without a signature (today yes, like the old web login; a device must sign); the
placeholder e-mail of people a device invited (Better Auth needs one: the Rust claim could send a real one); lifetimes (12 h idle, 7 d);
Second factor and passkeys (D11); SMTP; per-browser session list; the web transport in the React app (spec 036 phase 5: `fetch`
with `x-zorel-csrf`, WebSocket to `/rpc`, 401 means go to `/login`); localized engine pages (English only).

## Tests

`web-access.e2e.test.ts` (real server on a free port, no engine): static types/cache/headers, SPA fallback, traversal (encoded, raw
dot segments, NUL, symlink, hidden), `/join` invite-bound sign-up (name needed, one use, no open registration, weak password), cookie
flags, `/login` right and wrong password (same answer for unknown e-mail), lockout and its audit rows, reset code, CSRF and Origin on
HTTP and on `/rpc`, browser and terminal socket upgrades, logout, sign out everywhere, expiry, removal and reset kill sessions.
`web.test.ts`: password policy, throttle, path resolution. `server-mode.test.ts`-style parse of the new variables. The existing suite
must pass unchanged (desktop mode, device flows).
