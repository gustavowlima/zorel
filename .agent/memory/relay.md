# relay
keywords: relay, apps/relay, reach the phone, outbound connection, /register, /s/, phone route, relay frames, server id, fingerprint, no env, tunnel, end to end, seal
status: active
updated: 2026-11-18

## current

- `apps/relay` (Bun, no dependencies) is step 1 of specs/021-mobile-app/relay.md: the relay itself, tested (`bun test apps/relay`, 11 tests). It is not deployed and nothing connects to it yet.
- A server keeps one outbound WebSocket at `/register`. It proves its identity by signing a nonce the relay sent (ECDSA P-256, SHA-256, the same key `serverIdentity` uses in apps/server/src/devices/devices.ts). Its id is the fingerprint the pairing invite already carries, so the phone checks the id the relay routes by.
- A phone sends `POST /s/<id>/msg` (one request, one answer) or opens `WS /s/<id>/ws` (a socket). The relay moves them to the server as binary frames: 16-byte id, 1-byte kind, payload (apps/relay/src/protocol.ts).
- Frame kinds: REQUEST, RESPONSE (server answers a request); OPEN, UP, DOWN, CLOSE (a phone socket). The relay never reads a payload; it logs ids and counts only.
- Limits (relay.ts LIMITS): 24 MB per request, 8 MB per socket message, 60 s per request (504), 64 pending per server (503), 600 requests per minute per address (429). A server offline gives 503; a second connection under the same key replaces the first (close 4000).
- Step 3 built (2026-11-18): end-to-end sealing in packages/contracts/src/seal.ts (`startHandshake` for the phone, `acceptHandshake` for the server; ChaCha20-Poly1305, HKDF, device-signed hello, identity-signed reply; `./seal` export). 8 tests in seal.test.ts.
- Step 2 core built (2026-11-18): apps/server/src/devices/relay-bridge.ts (`createBridge` answers hello and sealed requests; `connectRelay` keeps the outbound sign-in with the identity key and reconnects). The envelope is packages/contracts/src/relay-http.ts (`./relay-http`). 8 tests, one through the real relay in memory. Sockets (/rpc, terminal, browser) are not carried yet.
- Desktop device model (2026-11-18, owner decision 4 approved): apps/server/src/devices/relay-devices.ts stores phones as active devices of LOCAL_ACTOR (the existing devices table and pairing codes, migrations applied in tests). The pairing code travels only inside the sealed claim session (`startClaim`/`acceptClaim`, `POST /relay/claim`), never in the clear.
- Wired (2026-11-18): main.ts starts the bridge in desktop mode when RELAY_URL (apps/server/src/devices/relay-address.ts) is set. It is undefined in the repository; for a LAN test, set it locally and do not commit it. Checked end to end with a real relay and a desktop server (claim 201, GET /api/chats 200). Automated in relay-start.test.ts.
- Sockets carried (2026-11-18): the bridge opens each phone socket's path on the server's loopback with the session secret (`localBase`, `localHeaders` in relay-start.ts); messages are sealed both ways (`encodeSocket`/`decodeSocket`, contracts relay-http.ts). Tests in relay-socket.test.ts.
- Signed requests through the bridge: built (see below).
- Reply carries the identity key (2026-11-18): REPLY = 0x02 | server ephemeral (65) | identity point (65) | signature (64). The phone checks fingerprintOfPoint(identity) === serverId; no server key is stored on the phone (same check as the server-mode claim).
- Phone step 4 (2026-11-18): apps/mobile/src/relay.ts has relayBaseOf, relayCall, claimThroughRelay and relaySocket (a DOM-shaped socket: on-properties, send, close, readyState; binary arrives as ArrayBuffer). Wired: server.ts (fetchFor; no bearer for relay devices), live.ts (socketLayerFor), browser.ts (openBrowser takes the device; its headers go in the sealed OPEN and the bridge forwards them, with the server's own session secret set last), pair.tsx (claim through the relay; serverOrigin keeps /s/<id>, http only in a dev build). Dev invite: apps/server/scripts/relay-invite.ts (needs RELAY_URL set locally and ZOREL_HOME).
- Signatures in the bridge (2026-11-18): the same rules as server-routes.ts. A sealed request is checked with requestSignatures (devices.ts, through BridgeKeys.signature): "invalid" → 403 bad_signature; a request whose capabilityOf is in SIGNED_CAPABILITIES without a valid signature → 403 signature_required. A socket is checked at its OPEN as a GET of its path: invalid → closed; a browser socket not opened signed watches (the phone's frames are dropped); an unsigned socket that calls the RPC `decide` is closed (SIGNED_RPC in relay-bridge.ts). Tests: relay-bridge.test.ts "the signature of a phone's request", relay-socket.test.ts "signatures on sockets".
- The browser's state messages to an unsigned phone socket say mayControl: false (withoutControl in relay-bridge.ts; the desktop answers its own owner, so it says true). Tested in relay-socket.test.ts.
- Phone link on the network (2026-11-18, specs/021-mobile-app/relay.md, "Phone link on the network"): the desktop serves the sealed endpoints on PHONE_PORT (4318) of its network (startPhoneLink, relay-start.ts), and prints a zorel://pair invite at start-up (waits for the database migrations; the first real run failed before that fix, not re-run). The phone accepts http only to a private address for a /s/<id> address. Relay stays for a phone away from home (RELAY_URL, empty).
- Pictures of a relay device (2026-11-18): pictureSource fetches the picture through the relay and returns a data URI (relayPicture in relay.ts, tested). Status: the relay path is complete in code and tests. The iPhone test is still to do by the owner. Keep RELAY_URL empty outside development.
- Not built yet: the phone's use of the relay (step 4), and the sockets in the bridge.
- The relay must not carry real content until the bridge is wired and also carries the sockets sealed.
- Same network (LAN) for development: specs/021-mobile-app/relay.md, section "Same network". Mac address was 192.168.0.3 on 2026-11-18 (it changes).

## avoid

- Do not deploy the relay with real traffic before end-to-end sealing exists: it would carry plaintext chats and approvals.
- Do not give the relay a database or a secret. It keeps registrations only.
- Do not log payloads; the test "the relay logs no payload" guards this.
