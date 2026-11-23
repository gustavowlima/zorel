// The team's devices as the server lists them: GET /api/devices answers { devices }. A plain read, so a phone's session may
// ask. Kept out of server.ts so the test reads the real server's answer without the app's native modules.
import { DeviceSummary } from "@zorel/contracts/routes"
import { Schema } from "effect"
import type { Fetch } from "./pairing.ts"

const DeviceList = Schema.Struct({ devices: Schema.Array(DeviceSummary) })

export async function readDevices(call: Fetch, server: string, token: string): Promise<ReadonlyArray<DeviceSummary>> {
  const res = await call(`${server}/api/devices`, { method: "GET", headers: { authorization: `Bearer ${token}` } })
  if (!res.ok) throw new Error(`GET /api/devices answered ${res.status}`)
  return Schema.decodeUnknownSync(DeviceList)(await res.json()).devices
}
