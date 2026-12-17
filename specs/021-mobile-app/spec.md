# Feature Specification: The Zorel Phone App

**Feature Branch**: `feat/mobile-app` (from `019-native-desktop`; first written as `018-mobile-app` in a worktree, renumbered because 018 is `018-design-refresh`) | **Created**: 2026-11-11 | **Status**: Draft; M1 built

**Input**: "move the native mobile app (Expo) forward, validating the latest Expo features before deciding anything"
(2026-11-11). The user's earlier decisions (2026-11-10, `docs/research/server-mobile.md`): a native Expo app first,
not a PWA; a direct connection first (HTTPS or a private network) with a swappable transport; push through a thin
relay of ours that carries no content; passkeys first. Spec 014 already built the server's half (device pairing,
device sessions, device-signed approvals). Research for this spec: [research.md](research.md).

## Baseline (2026-11-11, pairing rows updated 2026-11-14)

On 2026-11-13 the server moved to code-only sign-in (ca0fefc) and a device link for the desktop app (2775960). The
rows below describe the server as of `019-native-desktop` (f082e98).

| What | Today |
|---|---|
| Phone | M1 built (this spec): pair and list chats |
| Codes (server) | One-time, typed by hand: `XXXX-XXXX-XXXX`, Crockford base32 (60 bits), stored hashed, single use. Made by an admin as an invite (`POST /api/team/invitations`, a role, one day) or for someone's lost device (`POST /api/team/members/:userId/code`, 10 min), by `zorel-server pair` on the server (the first owner's invite), or by an active device signing `"<id>.pair.<timestamp>.<nonce>"` (`POST /api/devices/:id/pair`, 10 min, also answers a QR `{v:1, url, code, fp}`) |
| Pairing (server) | `GET /api/server` (open: `{mode: "server", needsOwner}`); `POST /api/devices/claim` (open; device's P-256 public key and name, plus `person` for an invite, else `400 name_needed` with the code unspent; answer signed by the server identity; the device is **active at once**); `DELETE /api/devices/:id` (the person or an admin); `/:id/session` (signed → 1 h bearer; `403 device_not_active` once removed); `/:id/approve` (signed approval). No confirm step anymore |
| Clients | No web app in server mode: the desktop app (spec 019, `apps/native/src/net/link.rs`) types the address and a code; Settings › Team shows codes as text (no QR yet) |
| Device sessions | A bearer token reaches every `/api` route and `/rpc` as the person, with `Actor.device = true`; `decide` over the socket is refused for devices (approvals go through the signed route). The `changes` stream (605d03c) says which list changed |
| Contracts | `packages/contracts`: HttpApi groups (`chats.list`, `chats.messages`…) and `ZorelRpc` (`subscribeChat`, `subscribeStatus`, `approvals`, `send`, `interrupt`, `decide`…), all Effect Schema |
| Push | None. Desktop notifications only (spec 012 `notices`) |
| Expo | SDK 58 (RN 0.88, New Architecture only, Expo Router 58, `@expo/ui`); see research.md |

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Pair the phone with a server (Priority: P1)

The person has a code: an invite from an admin, or one made on their computer in Settings › Team › Connect another
computer. On the phone, the Zorel app opens on "Pair with Zorel": they type the server's address and the code (an
invite also asks for their name), name the phone, and pair. The phone is in at once and opens the chats. A QR with
the same code (when a computer shows one) can be scanned instead.

**Why this priority**: Nothing else works without it, and it is where a mistake would let a stranger in.

**Independent Test**: With a server in server mode, type its address and a code from `zorel-server pair` in the
simulator, and see the chats.

**Acceptance Scenarios**:

1. **Given** a fresh code, **When** the person types it with the address, **Then** the phone pairs and shows the
   chats within a few seconds, with no step on the computer.
2. **Given** an invite, **Then** the phone asks for the person's name before spending the code, and the team sees
   them by that name.
3. **Given** an address with no Zorel server, **Then** the phone says so before any code is spent.
4. **Given** a QR whose fingerprint doesn't match the key that answered (something in between), **When** the phone
   claims, **Then** it refuses with "The server couldn't prove it's the one in the code" and stores nothing.
5. **Given** a used or expired code, **Then** the phone says so and asks for a new one.
6. **Given** a plain-HTTP address that isn't this machine, **Then** the phone refuses it before any request.

---

### User Story 2 - See the chats and what is happening (Priority: P1)

The app's home is the person's chats on that server, most recent first, each with its title, last line and age, and
a live state: "Working", "Waiting for you", "Failed". Pull to refresh.

**Why this priority**: It is the first thing a person wants from the phone: "is my agent done?".

**Independent Test**: With two chats on the server, the app lists both; starting a turn on the computer shows
"Working" on the phone without a refresh.

**Acceptance Scenarios**:

1. **Given** a paired phone, **When** the app opens, **Then** it lists exactly the chats the person sees on
   the web (team visibility rules from spec 014 apply).
2. **Given** an agent starts working in a chat, **Then** its row shows "Working" within a second.
3. **Given** the device session expired (1 h), **When** the person pulls to refresh, **Then** the app signs a new
   session with its key without asking anything.

---

### User Story 3 - A chat, live, with a composer (Priority: P1)

Tapping a chat opens it: the messages, the agent's reply streaming as it is written, its steps collapsed, and a
composer to send a message, with Stop while an agent works.

**Why this priority**: Reading answers and nudging an agent is the core of using Zorel away from the computer.

**Acceptance Scenarios**:

1. **Given** an open chat, **When** an agent replies, **Then** the text streams in as on the web.
2. **Given** the person sends a message, **Then** it appears at once and the lead agent (or the mentioned one) starts.
3. **Given** the app goes to the background and returns, **Then** the chat shows the current state (snapshot), with
   nothing lost or duplicated.

---

### User Story 4 - Pending: approve or decline from the phone (Priority: P1)

A "Pending" tab lists what waits for the person across chats: approvals with the whole action (tool, command or
change, which agent, which chat). Approve or Decline asks for Face ID / fingerprint, then sends an approval signed by
the phone's key.

**Why this priority**: An agent blocked on an OK is the main reason to reach for the phone.

**Acceptance Scenarios**:

1. **Given** an open approval, **When** the person approves with biometrics, **Then** the agent continues and the item
   leaves Pending on every device.
2. **Given** the approval was already decided or expired elsewhere, **Then** the phone says so and refreshes.
3. **Given** the phone was removed on the computer, **Then** an approval from it is refused.

---

### User Story 5 - Push for approvals (Priority: P2)

When something needs the person and the app isn't open, the phone gets a notification that says only that something
in Zorel needs them. Tapping it opens that item in Pending. The notification carries no content: not the command,
not the chat, not the agent.

**Why this priority**: Without it the person must keep checking; but it needs our relay and store builds.

**Acceptance Scenarios**:

1. **Given** an approval opens, **When** the app is closed, **Then** a notification arrives within seconds.
2. **Given** the relay, Expo or Apple/Google logs are read, **Then** nothing in them tells what the approval was.
3. **Given** the phone is removed, **Then** the server stops sending to it at once.

---

### Edge Cases

- The server changes address: pairing was for the old origin; the app shows the server unreachable and offers
  "Pair again".
- The phone was removed on the computer: its next session answers `device_not_active` (no device waits for
  confirmation anymore, so it can only mean removed); the app says "This phone was removed" and offers "Pair again".
- A QR whose fingerprint doesn't match: the server has already spent the code and made a device whose key the phone
  then throws away. Nobody can sign as it; it shows in the person's devices until removed.
- Two servers: out of scope for the first version (one server per app install); the transport and storage keep a
  list in mind (`Device` is per server).
- Clock off on the phone: signed requests carry the phone's time; the server allows ±2 min. Beyond that, sessions
  fail with "refused"; the app should say to check the phone's clock (M2).
- The app is killed while a reply streams: reopening subscribes again; the server's snapshot replaces the state.
- A self-signed or private CA certificate: iOS and Android refuse it unless the person installs the CA; the docs'
  recipes (spec 017) give a publicly trusted name (Tailscale, Caddy with DNS validation).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The app MUST accept only an HTTPS address (or plain HTTP on loopback, for a simulator) and a 12-character
  code in the server's alphabet (typed, or from a QR with `v: 1` and a SHA-256 fingerprint), and MUST refuse anything
  else before any request. It MUST check `GET /api/server` before claiming.
- **FR-002**: The app MUST create its own P-256 key, send only the public half, and MUST check that the claim's
  answer is signed by the server's identity key before storing anything; from a QR, that key's SPKI SHA-256 MUST
  equal the QR's fingerprint. The fingerprint is kept with the pairing.
- **FR-003**: The device key and pairing MUST be stored only in the OS's secure storage, readable only while the
  phone is unlocked and never copied to backups or other devices. From M5 the key MUST live in the Secure Enclave /
  Android Keystore and never be extractable.
- **FR-004**: Sessions MUST be obtained by signing with the device key; the bearer token MUST stay in memory only.
- **FR-005**: Every request MUST go only to the paired origin; the app MUST NOT follow a redirect to another origin.
- **FR-006**: All UI text MUST come from `packages/i18n` (en and pt-BR); the app follows the phone's language.
- **FR-007**: The app MUST use `packages/contracts` for every request and event (no hand-written types for the API).
- **FR-008**: Approvals from the phone MUST go through `POST /api/devices/:id/approve` signed by the device key, after
  a local biometric check (M3), and MUST show the whole action before the person decides.
- **FR-009**: Push MUST carry no content (only an opaque event id and the server origin); the app fetches the item
  itself after signing in.
- **FR-010**: Errors MUST be shown as plain sentences; server and network failures MUST be logged on the device
  (never silenced), and no stack trace is shown to the person.

### Key Entities

- **Device (on the phone)**: server origin, device id, name, server fingerprint, secret key (until M5; then a key
  reference).
- **Session**: a bearer token and its expiry (1 h), in memory.
- **Pending item**: an open approval of a chat the person sees (`Approval` in contracts).
- **Push registration (M4)**: device id, Expo push token, language, at the relay; the server knows the device id only.

## Success Criteria *(mandatory)*

- **SC-001**: From typing the code to seeing the chats takes under 30 s.
- **SC-002**: A row's live state changes on the phone within 1 s of the change on the server, on Wi-Fi.
- **SC-003**: No request from the app carries a cookie, and no secret leaves the phone except signatures.
- **SC-004**: A cold start to the chats list takes under 2 s on a mid-range phone (production bundle with tree
  shaking, research.md).
- **SC-005**: A push for an approval arrives within 10 s of it opening, with nothing about the approval in it.

## Decisions (2026-11-11, from the research)

1. **Expo SDK 58** (RN 0.88, New Architecture, Expo Router 58), versions at least two weeks old (research.md).
2. **Effect end to end on the phone too**: the same contracts, `HttpApiClient` for requests and `effect/rpc` over one
   WebSocket for events, with a React Native WebSocket constructor that sends the bearer on the handshake. The
   transport is one Layer, so a relay can replace it.
3. **M1 device key in software** (`@noble/curves` P-256 in `expo-secure-store`), so the app runs in Expo Go; a native
   Secure Enclave / Keystore module of ours in M5, when development builds start anyway for push.
4. **Plain React Native views + Expo Router stacks** in M1; `@expo/ui` (native SwiftUI / Compose) considered for the
   approval sheet and settings once we need a development build.
5. **Passkeys in the system browser** (not native passkey APIs), confirmed: native APIs need each server's domain in
   the app's entitlements.
6. **One server per install** in the first version.

## Decisions to confirm (the user)

1. **Software key in M1–M4**: accept the software key (OS-encrypted, not exportable to backups) until M5, or move the
   Secure Enclave module before the first TestFlight build?
2. **Push text**: a fixed, content-free sentence in the person's language ("Something in Zorel needs you"), or also
   a count ("2 things need you")? Both reveal no content; the count reveals activity.
3. ~~Server change for "removed"~~: settled by ca0fefc (no waiting state, so `device_not_active` means removed).
4. **A QR on the desktop**: Settings › Team › Connect another computer shows the code as text; the server already
   answers the QR next to it. Showing it lets a phone pin the server key's fingerprint instead of trusting the first
   answer (desktop change, spec 019). Replaces the old "copyable pairing text on the web" (no web app in server mode).
5. **Store identity**: bundle id `dev.zorel.mobile`, app name "Zorel", and the Expo/EAS account that owns the project
   and the push access token.
