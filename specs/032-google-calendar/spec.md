# Feature Specification: Google Calendar (Zorel's own Google sign-in)

**Feature Branch**: `030-mobile-pairing` | **Created**: 2026-11-25 | **Status**: Implemented

**Input**: the owner's decision of 2026-11-25: the Agenda (spec 031) reads Google Calendar through Zorel's **own**
Google OAuth app (Google Cloud project `zorel-app-8821`, Calendar API enabled). No Composio, no MCP connector needed.

## Decisions

| # | Decision |
|---|---|
| G1 | Zorel's own Google OAuth client, authorization code + PKCE (S256) + a one-use `state` (10 min). Scopes: `openid email https://www.googleapis.com/auth/calendar.events`; `access_type=offline`, `prompt=consent` (a refresh_token). |
| G2 | Locally (a loopback origin) the **Desktop** client: `ZOREL_GOOGLE_CLIENT_ID` (+ optional `ZOREL_GOOGLE_CLIENT_SECRET`, not confidential for desktop clients). Redirect: the engine's own loopback `http://127.0.0.1:<port>/api/oauth/google/callback` (Google accepts any loopback port). |
| G3 | A team server (public `ZOREL_ORIGIN`) uses the **Web** client: `ZOREL_GOOGLE_WEB_CLIENT_ID` / `ZOREL_GOOGLE_WEB_CLIENT_SECRET`, redirect `<server origin>/api/oauth/google/callback`. |
| G4 | Per person: tokens in the secrets (keychain / file vault) under `google-calendar:<personId>`, never in the database; e-mail from the id_token; refreshed a minute before expiry with the stored refresh_token. |
| G5 | When connected, Google is the agenda's source (Calendar API v3 on `primary`); MCP calendar connectors stay the fallback. Same 5-min per-person cache. |
| G6 | Outlook stays "Em breve". |
| G7 | (Owner, later 2026-11-25) No .env needed: each person (locally) or a team server's admin brings their **own** Google OAuth client, pasted in the app (Client ID + masked secret) and kept in the secrets under `google-client`. The env vars of G2/G3 are only a dev fallback. The secret is never returned. Guide: `docs/guides/google-calendar.md`. |
| G8 | (Owner, 2026-12-16) The desktop app comes with Zorel's own Desktop client, written in when it is built; the person may paste theirs instead. Whoever hosts a server brings their own client. No service of Zorel's in between. |

## User stories

- **US1 (P1)** Agenda › "Conecte sua agenda" › Google › Conectar opens Google in the browser; after allowing, the tab says
  "you can close this tab" and the Agenda reads the week from Google.
- **US2 (P1)** Settings › Conectores › Suas contas shows "Google Agenda · email" with Desconectar.
- **US3 (P2)** Nova reunião / Editar write through `events.insert` / `events.patch`.
- **US4 (P1)** Without a client id, Conectar answers a clear "not configured" error.

## Requirements

- **FR-001** `GET /api/agenda/google` → `{ configured, connected, email }` (the caller's own).
- **FR-002** `POST /api/agenda/google/connect` → `{ authorizeUrl }`; `AgendaFailed` (400) when not configured. Capability `work`.
- **FR-003** `GET /api/oauth/google/callback` is open (state-bound, like the MCP one); finishes the exchange for the person who started it.
- **FR-004** `DELETE /api/agenda/google` forgets the person's tokens. Capability `work`.
- **FR-005** Reads: `events.list` (timeMin, timeMax, singleEvents, orderBy=startTime, timeZone); the Meet link from `hangoutLink` / `conferenceData`.
- **FR-006** No real Google calls in tests: `googleCalendar(secrets, { fetch })` takes the client.

- **FR-007** `GET /api/agenda/google/client` → `{ configured, clientId, redirectUri, fromEnv }`; `PUT` `{ clientId, clientSecret? }`, `DELETE` (admins only on a team server: `ADMIN_WRITE`, capability `global`). Connect uses the stored client first.
- **FR-008** Desktop: Conectar with no client opens the setup dialog (Client ID, secret, redirect URI + Copy, "Como criar (guia)", Salvar → sign in); Settings › Suas contas has Cliente Google to change/remove it.

## Out of scope

Outlook; other calendars than `primary`; creating Meet links on insert (`conferenceData.createRequest`).
