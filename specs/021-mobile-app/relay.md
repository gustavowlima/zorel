# Phone connection through a relay

Date: 2026-11-18. Status: decided direction (option A), not built. The open points at the end need the owner before code.

## Why

- The desktop server listens on `127.0.0.1` only, and its `LocalOnly` guard (`apps/server/src/main.ts`) refuses any
  request whose `Host` is not local, and any request without the app's session secret. A phone can't reach it, even
  through a tunnel.
- The phone app accepts only `https://`, or plain `http://` on this very machine (`apps/mobile/src/pairing.ts`).
- Server mode needs `ZOREL_PUBLIC_URL` and `ZOREL_LISTEN`. A person who runs the desktop should not have to set either.

Goal: the person pairs the phone from the desktop's Phone screen, with no environment variable, no open port, and no
address typed, the way Tucano's phone link works (it reaches out from the computer, it is not reached into).

## Shape

1. On start, the desktop server opens an outbound WebSocket to the relay. The relay URL is built into the app, not read
   from the environment. The server registers with the public half of its identity key (`serverIdentity`,
   `apps/server/src/devices.ts`). Its server id is the fingerprint of that key.
2. The pairing offer already carries `url` and `fp` (`pairingOffer`, `apps/server/src/pairing.ts`). `url` becomes
   `https://<relay>/s/<serverId>`. `fp` stays the identity check the phone already makes.
3. The phone talks HTTP and WebSocket to that URL. The relay forwards each request or socket over the server's
   connection.
4. The server bridges each stream into its own app. HTTP, `/rpc`, the terminal socket and the browser socket are the
   same routes the local listener serves; nothing in the app changes shape.

## The relay (`apps/relay`, Bun)

- Keeps registrations only: server id → open connection. No database, no secrets. The server key is never sent to it.
- Routes: `WS /register` (from servers), `ANY /s/:id/*` (from phones).
- Limits: one live connection per server id; frame size cap; per-address rate limit on `/s/*`; idle timeout. Values are
  set when built and tested.
- What the relay can see, whatever the encryption: server id, the phone's address, timing and sizes.

## Encryption (decided 2026-11-18; built in packages/contracts/src/seal.ts)

Built as specified below, with these details: the signed texts are `zorel-hello|<serverId>|<deviceId>|<phone ephemeral>`
and `zorel-reply|<serverId>|<phone ephemeral>|<server ephemeral>` (hex points); the keys come from HKDF-SHA256 over the
shared x-coordinate, salted with SHA-256 of the whole handshake (hello then reply), so the session id is bound to both.
A sealed frame is `0x03 | session id (16) | counter (8, big-endian) | ChaCha20-Poly1305 ciphertext and tag`, with the
header as associated data. Each side refuses a counter that is not above the last one it accepted.
The server's reply carries its identity key as well (2026-11-18): the phone takes it only when its fingerprint is the one
it was given, which is how the server-mode claim already checks a server. So the phone keeps no server key of its own.

- At the start of each socket the phone and the server run an ECDH handshake on P-256 (the curve the phone's device key
  already uses, `apps/mobile/src/pairing.ts`). The server proves itself with its identity key, which the phone checks
  against `fp` from the invite. The phone is the device the server already knows (`devices.ts`).
- Every frame after the handshake is sealed with ChaCha20-Poly1305 under the session key (`seal.ts`). The relay forwards ciphertext.
- Without this the relay reads every API body (chats, approvals). `spec.md` says the relay carries no content; this is
  what keeps that true for live traffic.

## Authentication on the server side

- Relay-forwarded requests do not pass `LocalOnly`. The bridge authenticates the phone the way server mode already does:
  the device's bearer session and the capabilities in `serverRoutes` (`apps/server/src/server-routes.ts`).
- The bridge calls the local app with the server's own session secret, so the local routes run unchanged. The phone
  never receives that secret.
- Verified 2026-11-18: desktop mode has no device model. The server identity, the devices table and the pairing routes
  (`/api/devices/claim`, `/api/devices/:id/session`) exist only in server mode (`serverSetup` in main.ts, `deviceRoutes`
  in devices.ts). The bridge takes the device lookup as an input, so it can be wired into the desktop only after the
  desktop device model is decided (owner decision 4).

## Phone changes

- The origin rule in `sameOriginFetch` (`apps/mobile/src/pairing.ts`) now means the relay origin. Redirects to another
  origin stay refused, as FR-005 requires.
- Live sockets (`/rpc`, terminal, browser) connect as `wss://<relay>/s/<id>/…`.
- No screen changes.

## Owner decisions before code

1. **End-to-end encryption**: on (recommended) or off. Off means the relay reads API content.
2. **Who runs the relay and its domain**. The code can be built with a constant URL. Deploying it is outward-facing and
   is not done by this work.
3. **Desktop mode and paired devices**: answered 2026-11-18: it has none (see above).
4. **The desktop device model**: how a phone is paired on the desktop (a paired-phones table and a claim flow that reuses
   the server's pairing code); what a paired phone may call (everything the owner can do at the computer, or the
   server-mode capabilities read, work, decide); and whether the signed requests (the proof that the lock was passed)
   still have to come through the bridge. Recommended: yes for the signatures, reusing `requestSignatures` in devices.ts.
   **Approved 2026-11-18**, with one change: the pairing code never travels in the clear, so the relay can't see it.
   A new phone opens a claim hello signed with its new key (proof of possession, `startClaim`/`acceptClaim` in
   `packages/contracts/src/seal.ts`). The one request in that session is `POST /relay/claim` with the code, sealed.
   The desktop stores the key as an active device of the local owner (`apps/server/src/relay-devices.ts`; the code
   is the existing pairing code, `issuePhoneCode` reuses `issueCode`). Revoking removes the key from the bridge at
   once. Signed requests through the bridge are built too (2026-11-18), with the same rules as the server's guard.

## Build order and status (2026-11-18)

1. Done: `apps/relay` with tests (registration, forwarding, limits, no content in logs).
2. Done: the server bridge (`apps/server/src/relay-bridge.ts`): outbound connection, hello and sealed requests, the three
   socket kinds' channels, the sealed claim, the device store (`relay-devices.ts`), the signature rules of the server's
   guard, and the start-up in desktop mode (`main.ts`, when `RELAY_URL` is set). Tested through the real relay and with
   the real migrations.
   Checked end to end with a real relay and a desktop server (claim 201, `GET /api/chats` 200; the relay logs no payload).
3. Done: handshake and sealing on both sides (`packages/contracts/src/seal.ts`, `seal.test.ts`).
4. Done: the phone uses the relay. `apps/mobile/src/relay.ts` (sealed requests and sessions, the claim, sockets, pictures),
   wired into `server.ts` (HTTP and attachments), `live.ts` (`/rpc`), `browser.ts` (the browser socket, with its signed
   headers in the open message) and `app/pair.tsx` (the claim, and an invite whose address keeps `/s/<id>`). The invite
   for a test comes from `apps/server/scripts/relay-invite.ts`, which needs `RELAY_URL` set in the development build.
5. Not done here: the test on the physical iPhone. It needs `RELAY_URL` set to the Mac's address in a development build
   (never committed), the relay running on the Mac, and a development build for approvals (Face ID does not run in Expo
   Go). The desktop's own Phone screen (the native app) does not show the relay invite yet; the script does.

## Same network (LAN), for development

Today a phone on the same Wi-Fi as the Mac can't reach the desktop server, for three reasons in the code: the server
listens on `127.0.0.1` and its `LocalOnly` guard refuses other hosts; the phone accepts only `https://` or loopback
`http://` (`pairing.ts`); and iOS blocks plain `http://` to a network address unless `Info.plist` has an exception,
which `app.json` doesn't have.

The path that reuses the relay: run it on the Mac (`bun apps/relay/src/main.ts`, port 8787). The server connects to
`ws://<Mac address>:8787` and the phone uses `http://<Mac address>:8787/s/<id>`. Without the relay, the phone and the
server would need the direct path (the server listening on the network, the guard changed to device sessions).

Decided 2026-11-18 (approved by the owner):
1. A development-only relay address, set at build time. Production never reads an environment variable.
2. Plain `http://` to the relay, allowed only in development builds. This is safe for content because the sealing
   above protects it, and the phone checks the server key against the invite; the same rule would not hold without it.

## Phone link on the network (built 2026-11-18; supersedes the development-only path above)

- The desktop serves the sealed endpoints itself, on `PHONE_PORT` (4318) of this computer's network, with the same
  bridge as the relay (`startPhoneLink` in `apps/server/src/relay-start.ts`). Only `/s/<server id>/msg` and
  `/s/<server id>/ws` are served on that port; anything else is 404. No relay process is needed for this.
- The invite is made by the desktop: `zorel://pair?url=http://<this computer's address>:4318/s/<fingerprint>&code=<one-time
  code>&fp=<fingerprint>`. It is printed at start-up (the code works once, for 10 minutes). The phone opens it, or pastes it
  where the pairing screen takes a link. The desktop's own Phone screen does not show it yet.
- The phone accepts plain http only to an address on its own network (a private address) for a desktop or relay address
  (`serverOrigin` in `pairing.ts`). iOS needs `NSAllowsLocalNetworking` and the local network usage text, both in
  `app.json`; they take effect in a native build, not in Expo Go. Android is not configured for cleartext yet.
- A remote phone still needs the relay (`RELAY_URL`, empty until deployed).
- Tests: `relay-start.test.ts` (the invite's code pairs over the network, a revoked phone is refused, a socket on the
  network reaches the desktop's app sealed, other paths are 404).
- Not verified yet: a real desktop process with a fresh data folder printed the invite only after a fix that waits for the
  database's migrations (the first run failed with "no such table: pairing_codes"); the fixed run was not repeated.

## Acceptance

- No environment variable is needed on the desktop or the phone.
- A phone on another network reaches the desktop server with the invite alone.
- A test sends a known string as a request body and checks it never appears in plain text in anything the relay
  receives or logs.
