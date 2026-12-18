# Zorel security audit, 2026-12-07 (quick profile, partial coverage)

Method: `cloudflare/security-audit-skill` (cloned outside the repo, treated as data), one hunter pass per coarse unit, source-first.
Validators: `validate-findings.cjs` PASS (13 findings), `validate-coverage-ledger.cjs` PASS (14 units). Machine-readable results:
`findings.json`, `coverage-ledger.json`, `validator-output.txt`, `agents/hunter-guard/artifacts/` (probe scripts and output).
No product code was edited and no fix was applied. Local checks ran the real server-mode app under `sandbox-exec`, loopback only.

## Counts

| Severity | Count |
|---|---|
| Critical | 1 |
| High | 2 |
| Medium | 2 |
| Low | 3 |
| Needs validation | 1 |
| Rejected after tracing | 4 |

## Findings

1. **CRITICAL: server-mode guard bypass gives unauthenticated owner-level access** (`apps/server/src/server-routes.ts:21,70,75`; `access.ts:23`).
   `openPath` is a case-sensitive `startsWith("/api/")` on the raw URL pathname, while the router lowercases, collapses `//` and
   percent-decodes. `GET /API/chats`, `//api/chats` and `/%61pi/chats` skip auth and run as `LOCAL_ACTOR` (owner). Reproduced end to end:
   `/api/chats` is 401, the variants are 200; `/API/processes`, `/API/audit` return data; `/API/workspace/export` returns a gzip of the
   workspace; `/API/terminals?chat=...` reaches the terminal handler. Desktop/local mode is not affected (per-launch secret).
2. **HIGH: admin and visibility checks also run on the raw pathname** (`server-routes.ts:88,91`; `capabilities.ts:229-234`;
   `visibility.ts:66-84`). A signed-in member can use `/api//workspace/export` or `/api/%77orkspace/export` to reach admin handlers;
   `/api/chats/%41bc` is guarded as an unknown id but resolves to `Abc`, another person's chat. Verified with a router/guard harness, not
   with a real member session (medium confidence).
3. **HIGH: any member gets an unsandboxed host shell** (`terminals.ts:167,130-132`; `/api/terminals` is in no admin list in
   `capabilities.ts:229`). `GET /api/terminals` spawns `$SHELL -l` with the full `process.env`, no role check; from it a member can read
   the vault. Whether members should have shells is undocumented (medium confidence; no shell was opened).
4. **MEDIUM: public artifact link rate limits** (`artifacts/link-routes.ts:40-49`; `devices.ts:111`; `links.ts:33`). `perAddress` keys on
   the socket peer, not `peerOf`, so behind the documented reverse proxy one client can 429 every public link; `perLink` runs only after a
   successful open, so wrong passwords (min length 6) are not counted per link.
5. **MEDIUM: server-side Chromium SSRF** (`browser.ts:576,665`; `browser-tools.ts:208`). Only `https?://` is checked: a member or an
   injected agent can reach loopback, private ranges and cloud metadata from the server host.
6. **LOW:** live rooms have no limit on update size, rows or awareness ids (`live/rooms.ts:439,449`); Tauri `csp: null`
   (`tauri.conf.json:25`); the `open_attachment` extension denylist is incomplete (`.terminal`, `.hta`, `.webloc`, HTML still open via the
   system handler; `engine_bridge.rs:125-156`).
7. **NEEDS VALIDATION:** `safeHref` (`apps/web/src/artifacts/editors/doc/panels.tsx:25`, used at `doc-editor.tsx:208`) accepts
   `"\tjavascript:..."` as a relative link; "Open link" could navigate to it. Needs a real browser/webview check.
8. **Rejected after tracing:** SVG preview injection (text escaped, response sandboxed), raw artifact route IDOR (all go through
   `ArtifactReader/Writer`), public link token handling (256 bits, hashed, revocable), chat markdown XSS (allow-listed links, no raw HTML).

## Access-matrix coverage

`access-matrix.test.ts:50` enumerates only `HttpApi.reflect(Api)`. Raw routes are outside it, and nothing tests the guard against path
variants: artifact bytes/thumb/upload/preview/used-in/sheet/as-sheet/links/public/storage/live, file and attachment routes, terminals and
browser, workspace export/import, team, devices, web. The raw artifact routes are fine on their own (service-level checks, 404 when not
allowed); the gap that matters is findings 1-3. A test that walks every registered route (raw included) and replays case, `//`,
`%`-encoded and trailing-slash variants through the real guard would have caught findings 1 and 2.

## Suggested fixes (not applied)

- Findings 1-2: one canonical path (decode, collapse slashes, lowercase, reject on mismatch) used by `openPath`, the admin check,
  `namedIn`/`mayReach` and the capability rules; make `Actor` default to "no principal" so an unguarded route cannot act as the owner;
  add the route-walking variant test above.
- Finding 3: `/api/terminals` admin-only, or sandbox member shells and scrub the environment.
- Findings 4-5: key the limiter on `peerOf` and count failed attempts per link; destination filter (loopback, private, link-local,
  metadata) for the server browser.
- Low items: CSP, allowlist of passive types for `open_attachment`, cap live-room updates.

## Positives

Web session cookie HttpOnly, SameSite=Strict, `__Host-` and Secure on https, CSRF header on writes; throttled sign-in; pairing codes
60 bits, 10 minutes, single use; static serving checks real paths and dot segments and the served web build has a strict CSP; artifact
bytes served with `nosniff`, a sandbox CSP and attachment disposition for non-passive types; agents cannot widen sharing without approval;
xlsx 0.20.3 with zip-bomb caps; CI actions pinned by SHA with `--frozen-lockfile`, least-privilege tokens, gitleaks, no install scripts, no
tracked secret files. Minor: `mobile.yml` runs `npx --yes eas-cli@27.10.0` pinned by version without an integrity check.

## NOT covered

Mobile app, relay and phone pairing seal; `crates/`; `apps/site`; engine permission/sandbox enforcement (`engines/*`, `fs-scope.ts`,
`permissions.ts`); workspace import extraction (zip/tar slip); MCP connector URL/OAuth SSRF; `/api/hooks/*`, routines, memory, flows,
accounts, vault internals; device signature/replay beyond the claim route; the docs/sheets/boards/tables agent tools line by line;
Tauri `engine_request` path validation in `zorel-wire`; resource exhaustion at 5k+ board elements and import/export sizes; lockfile CVE
scanning; no live or deployed system was probed.

## Fixed (2026-12-07, not committed)

Checks: `bun check` clean for `apps/server`, `apps/web`, `packages/contracts`; server `bun test` 900 pass, contracts 116 pass, doc editor vitest 16 pass, desktop `cargo test engine_bridge` 9 pass.
New tests fail without the fixes (verified for the route walk).

1. **Guard bypass (critical).** One `canonicalPath(target)` in `packages/contracts/src/capabilities.ts` mirrors the router (absolute form, `?;#` cut, decodeURI, `//` collapse, trailing `/`; refuses bad escapes, control characters and `.`/`..` segments with 400 `bad_path`). `openPath`, `isReturnPath`, the Guard, `adminCheck`, `phoneCheck`, `ruleOf`, `namedIn`/`mayReach`, `LocalOnly`, `Changes` and the relay bridge (which had the same raw-path gap for phone requests) all use it; lists match case-insensitively, ids keep their case. `Actor` now defaults to no principal (`NO_ACTOR`); `LocalOnly` provides `LOCAL_ACTOR` per request, the server Guard provides the person; the routines turn tool provides the turn's person. Test: `apps/server/src/route-variants.e2e.test.ts` walks every route registered with the real router (typed and raw) with case, `//`, `%61pi`, `%`-first-letter, trailing-slash and `;x` variants, signed out, in server mode; plus unit tests for `canonicalPath`.
2. **Admin/visibility on the raw path (high).** Same canonical path; member checks added to `server-mode.e2e.test.ts` (`/api//workspace/export`, `%77orkspace`, upper case, trailing slash, `;x` all 403).
3. **Member shell (high).** `/api/terminals` added to the admin-only read list (no member policy exists); tested for member, admin and path variants.
4. **Public link limits (medium).** The per-address limit keys on `Peer` (the proxy-aware `peerOf`, provided by the Guard); wrong passwords are counted per link (10 a minute, checked before the password, 429, `failureCounter`). Tests in `links.e2e.test.ts`, `web-access.e2e.test.ts`, `rate-limit.test.ts`.
5. **Server browser SSRF (medium).** `apps/server/src/browser-guard.ts`, applied through `context.route` to every request (redirects and subresources) when `ZOREL_SERVER=1`: only http(s) to a public address; refuses loopback, private, CGNAT, link-local, metadata, local names, IPv6 forms (mapped, NAT64, 6to4) and names that resolve to them. Desktop keeps localhost. Ceiling: DNS rebinding between the check and Chromium's own lookup, and WebSockets are not routed (egress proxy would close both). Test: `browser-guard.test.ts`.
6. **Lows.** Live rooms: `LIVE_LIMITS` (8 MiB frame, 200 frames a second, 16 KiB awareness frame, 8 awareness ids; close 4413), tested. Tauri: real `csp` and `devCsp` (ipc only for connections, self scripts, inline styles, data/blob/asset images), not exercised in a running window. `open_attachment`: allowlist of passive types (`is_passive`), tested in Rust.
7. **`safeHref`.** Strips control and whitespace characters before the scheme test; unit test covers `"\tjavascript:"`, `"java\tscript:"`, control-prefixed `data:`.

Left: handlers that re-read the path with `new URL(req.url).pathname.split("/")` (team-routes, devices `lastPart`) still do, but only behind the guard and for ids the router already resolved; moving them to `pathParams` is a cleanup. Everything in "NOT covered" stays uncovered. The CSP needs a look in a real Tauri window (dev and release) before shipping.
