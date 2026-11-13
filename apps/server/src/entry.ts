// The compiled server's entry (apps/desktop/scripts/server.ts): `zorel-server setup` is the server setup wizard
// (setup/main.ts), run from the bundle the bootstrap downloaded (curl -fsSL https://zorel.dev/server | sh); anything
// else is the server. Loaded lazily so the wizard doesn't load the server's modules, nor the server the wizard's.
// main.ts starts itself only as the entry module (import.meta.main), so here it is started explicitly.
// Passkeys (@simplewebauthn → @peculiar/x509 → tsyringe) need the Reflect metadata polyfill loaded before them; in the
// compiled binary their own import of it can run too late, so it goes first here.
import "reflect-metadata"

if (process.argv[2] === "setup") await import("./setup/main.ts")
else await (await import("./main.ts")).start()
