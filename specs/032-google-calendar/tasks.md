# Tasks: 032 Google Calendar

- [x] T1 `apps/server/src/google.ts`: client choice (Desktop/Web), PKCE + state, token exchange/refresh, per-person secrets, events list/insert/patch
- [x] T2 `agenda.ts`: `GoogleSource` preferred over connectors; `forget` drops a person's cache
- [x] T3 Contracts: `GoogleAccount`, `google`, `googleConnect`, `googleDisconnect`; capabilities (`work`); `bun run schema`
- [x] T4 `main.ts` GoogleCallback + open path (main.ts `open`, server-routes `openPath`); keychain preload of the local key; access-matrix SHARED
- [x] T5 Tests: `google.test.ts` (fake Google: PKCE/state, isolation, refresh, mapping, not configured), main.test e2e (not configured, forged callback)
- [x] T6 Desktop: Agenda connect modal → `Agenda::connect_google` (browser, poll, reload); Outlook "Em breve"; Settings › Conectores › Suas contas with Desconectar
- [x] T7 i18n `agenda.soon`, `connectors.yourAccounts` (en, pt-BR) + `bun run i18n:native`
- [x] T8 Owner change: the client is pasted in the app (secrets `google-client`), config endpoints (admins only on a server), setup dialog (`screens/agenda/google.rs`), guide `docs/guides/google-calendar.md`
