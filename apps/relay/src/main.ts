// The relay's entry point: `bun src/main.ts`. PORT is the operator's setting for where the relay listens. The desktop
// and the phone never set anything (specs/021-mobile-app/relay.md).
import { createRelay } from "./relay.ts"

const port = Number(process.env.PORT ?? 8787)
const relay = createRelay()
Bun.serve({ port, fetch: relay.fetch, websocket: relay.websocket })
console.log(`zorel relay listening on :${port}`)
