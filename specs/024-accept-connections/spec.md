# Feature Specification: Accept connections (any Zorel install can be reached by another)

**Feature Branch**: `024-accept-connections`

**Created**: 2026-11-17

**Status**: Proposal, awaiting owner approval. Not implemented.

**Input**: Owner (2026-11-17): "ajuste para aceitar o servidor, é para VPS, as instalações Zorel devem permitir se
conectar também, exemplo: se eu tiver outro PC". Follow-up: "o objetivo é ter isso mesmo de revogação etc.".

## Context

Server mode (spec 014) is built for a VPS: it starts from environment variables only, refuses to start misconfigured,
and needs an HTTPS address people reach it by. The desktop app cannot turn it on, so the owner's other computer cannot
reach this one, and this computer cannot reach that one. Today a workspace on another machine is only possible on a
server someone set up by hand (spec 023, stage 3).

What already exists and is reused, unchanged:
- **Pairing codes** (spec 014 M4, `pairing.ts`): one-time, 10 minutes, shown as `XXXX-XXXX-XXXX`, only their hash kept.
- **Devices** (`devices.ts`): each device holds its own P-256 key; the server keeps the public half; sessions last one
  hour and are signed. A revoked device never signs in again (`DELETE /api/devices/:id`, which also drops its sessions).
- **Audit** (`device.revoked`, pairing and device actions): every grant and revocation is recorded.
- **Phone pairing UI** (`screens/settings/phone.rs`): QR, typed code, device list, disconnect with confirmation.
- **Connect to a server** (workspace switcher, "Conectar a um servidor…", address and code).

What is new: the switch in the app, the owner device on its own server, and the list of computers that can reach it.

## Decision proposed

1. **"Aceitar conexões" in Settings › Celular** (the same screen the phone uses, renamed by its content, see below). A
   switch turns this install into a server for the owner's other devices. Off by default. Turning it on asks for an
   **HTTPS address** (the owner's Tailscale or Cloudflare address, see Requirements) and a port.
2. **The computer becomes its own server's owner.** When the switch is turned on for the first time, the app creates
   this computer's device key and the first owner's record, the same way `zorel-server pair` does on a server. Nothing
   else is asked of the owner: the device is named after the computer.
3. **Pairing another computer.** The owner makes a pairing code here (the existing phone flow). The other Zorel opens
   "Conectar a um servidor…", types the address and the code, and the computer is in the list as a workspace.
4. **Devices list and revocation.** The same list shows phones and computers that can reach this install, with the
   name, the kind (phone or computer), the address they last came from, and "Desconectar" with confirmation (the
   existing `DELETE /api/devices/:id`). A revoked computer loses its workspace on the next request.
5. **Turning it off** stops accepting connections and keeps the local workspace. Connected computers lose access at
   once; their data stays on this computer, as it does today.

## Requirements

- **R1 (HTTPS only)**: connections are accepted only at an HTTPS address, as the server mode already requires. Plain
  HTTP stays refused except on `localhost`. Changing this is a separate decision (see Open questions).
- **R2 (off by default)**: a fresh install accepts no outside connection. Nothing opens until the owner turns the
  switch on.
- **R3 (pairing only)**: a computer or phone gets in only with a pairing code made by an owner device, or by the owner
  on this computer. No open enrolment, no shared password.
- **R4 (revocation)**: revoking a device ends its sessions at once. Revoked devices are kept in the list as revoked, so
  the audit stays readable.
- **R5 (audit)**: enabling and disabling the switch, creating a pairing code, pairing a device and revoking a device are
  all recorded (the audit already has most of these actions; add the switch).
- **R6 (listen address)**: the engine listens on the address the owner chooses (default `127.0.0.1`, the local
  behaviour). "All interfaces" is offered only when the switch is on, with a note that the address must be HTTPS.
- **R7 (restart)**: turning the switch on or off restarts this computer's engine. The app says so before it does, and
  the local workspace comes back after the restart.
- **R8 (no secrets across workspaces)**: a computer that connects gets the workspaces its device may open, never the
  other workspaces' memory or secrets (spec 023 rules).

## User Scenarios & Testing

1. **Owner turns it on.** Settings › Celular › "Aceitar conexões" → the owner types `https://maquina.tailnet.ts.net` and
   port `4317` → the app says the engine will restart → it restarts → the switch shows "Aceitando conexões em …".
   *Test:* the engine answers at the HTTPS address with server mode; `GET /api/server` shows the fingerprint.
2. **Second computer joins.** Owner creates a pairing code here → on the other PC, "Conectar a um servidor…" → address
   and code → the computer appears in the workspace switcher as a server workspace.
   *Test:* pairing with the code works once; a second use of the same code is refused; the code expires after 10 min.
3. **Revocation.** Owner revokes the other computer in the list → the next request from it is refused → it shows as
   revoked in the list and in the audit.
   *Test:* revoked device gets 401 on its next call, its sessions are gone.
4. **Turn it off.** The owner turns the switch off → the engine restarts local-only → the other computer gets no
   answer and the switcher marks it offline; its data here stays.
   *Test:* the engine no longer listens on the outside address.
5. **Phone unaffected.** The phone pairs and works exactly as today, through the same list.

## Open questions

1. **Wi-Fi on the same network.** The HTTPS requirement means a home network needs either a certificate the devices
   trust (a local CA installed on each device, the iPhone and Android caveats in the earlier discussion) or a domain
   with a DNS-issued certificate. **Not decided.** This spec does not depend on it: the first version uses Tailscale or
   Cloudflare addresses only.
2. **Who creates the HTTPS address.** Version 1: the owner sets it up (Tailscale serve or a Cloudflare tunnel) and types
   the address; the app shows the steps. Automatic install of `tailscale` or `cloudflared` by the app is a later spec.
3. **Non-owner members on a personal computer.** Out of scope for version 1: only the owner's devices pair.

## Phases

- **Phase 1 (this spec's first delivery):** the switch, the HTTPS address and port, restart with a warning, the owner
  device on first use, pairing a computer with a code, the list with revocation, audit of the switch. Tailscale or
  Cloudflare addresses only, typed by the owner.
- **Phase 2:** guided setup for Tailscale and Cloudflare from the app (checks that the address answers, shows the steps
  when it does not).
- **Phase 3:** the local-network (Wi-Fi) option, once Open question 1 is decided.

## Out of scope

- Public sign-up; team roles beyond the owner; billing; a relay service run by Zorel.
- Changing spec 014's pairing and device rules. This spec only adds the app as an entry point to them.

## Risks

- A computer left with the switch on is reachable by anyone who holds a valid pairing code or device key. Mitigation:
  off by default, codes expire in 10 minutes, the list shows the last address of each device.
- Restarting the engine interrupts running chats on this computer. Mitigation: R7, the warning before the restart, and
  no restart while a turn is running (the app waits or asks).
