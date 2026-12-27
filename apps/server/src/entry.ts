// The compiled server's entry (apps/server/scripts/server.ts): `zorel-server setup` is the server setup wizard, `pair`
// makes a pairing code for the desktop app, `signin` signs an agent CLI in (the wizard's optional step), `server-update`
// is the machine's own service (setup/auto.ts), `cli` is the `zorel` command of the server's terminal (setup/cli.ts). The wizard
// (setup/main.ts) runs from the bundle the bootstrap downloaded (curl -fsSL https://zorel.dev/server | sh); anything
// else is the server. Loaded lazily so the wizard doesn't load the server's modules, nor the server the wizard's.
// main.ts starts itself only as the entry module (import.meta.main), so here it is started explicitly.
// Passkeys (@simplewebauthn → @peculiar/x509 → tsyringe) need the Reflect metadata polyfill loaded before them; in the
// compiled binary their own import of it can run too late, so it goes first here.
import "reflect-metadata"

// `zorel-server pair [e-mail]`: a one-time code for the desktop app (setup/pair.ts).
const COMMANDS: Record<string, () => Promise<unknown>> = { setup: () => import("./setup/main"), pair: () => import("./setup/pair"), owner: () => import("./setup/owner"), signin: () => import("./setup/signin"), cli: async () => (await import("./setup/cli")).run(process.argv.slice(3)), "server-update": async () => (await import("./setup/auto")).run(process.argv.slice(3)) }
const command = COMMANDS[process.argv[2] ?? ""]
if (command) await command()
else await (await import("./main")).start()
