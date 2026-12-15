// Bun test setup (bunfig.toml preload). bunfig has no timeout key, so the default comes from here: 5 s is too short for a
// test that starts a server when the machine is loaded. A test that sets its own timeout keeps it.
import { setDefaultTimeout } from "bun:test"

setDefaultTimeout(30_000)
