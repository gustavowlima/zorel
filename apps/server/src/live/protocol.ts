// The messages of a live room: plain `y-protocols` (sync and awareness) behind one leading varuint, plus `access`, a
// message of our own that tells a client whether it may write. The client has the same three numbers (packages/client
// live.ts); the room test runs the real client against this file, so a drift fails there.
import * as decoding from "lib0/decoding"
import * as encoding from "lib0/encoding"
import * as syncProtocol from "y-protocols/sync"
import type * as Y from "yjs"

export const MSG_SYNC = 0
export const MSG_AWARENESS = 1
export const MSG_ACCESS = 2

const framed = (type: number, write: (e: encoding.Encoder) => void): Uint8Array => {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, type)
  write(e)
  return encoding.toUint8Array(e)
}

export const syncStep1 = (doc: Y.Doc) => framed(MSG_SYNC, (e) => syncProtocol.writeSyncStep1(e, doc))
export const syncUpdate = (update: Uint8Array) => framed(MSG_SYNC, (e) => syncProtocol.writeUpdate(e, update))
export const awarenessFrame = (update: Uint8Array) => framed(MSG_AWARENESS, (e) => encoding.writeVarUint8Array(e, update))
export const accessFrame = (writable: boolean) => framed(MSG_ACCESS, (e) => encoding.writeVarUint(e, writable ? 1 : 0))

/** What one frame from a socket asks of the room. Anything malformed is `bad` (the socket is closed, never trusted). */
export type Incoming =
  | { readonly t: "step1"; readonly reply: Uint8Array }
  | { readonly t: "write"; readonly update: Uint8Array } // sync step 2 or an update: both carry a Yjs update
  | { readonly t: "awareness"; readonly update: Uint8Array }
  | { readonly t: "bad" }

// ponytail: step 2 and update are told apart by one varuint; a table would say no more than these two names.
const SYNC_STEP1 = 0
const SYNC_STEP2 = 1
const SYNC_UPDATE = 2

export function parse(frame: Uint8Array, doc: Y.Doc): Incoming {
  try {
    const d = decoding.createDecoder(frame)
    const type = decoding.readVarUint(d)
    if (type === MSG_AWARENESS) return { t: "awareness", update: decoding.readVarUint8Array(d) }
    if (type !== MSG_SYNC) return { t: "bad" }
    const sync = decoding.readVarUint(d)
    if (sync === SYNC_STEP1) {
      const reply = encoding.createEncoder()
      encoding.writeVarUint(reply, MSG_SYNC)
      syncProtocol.readSyncStep1(d, reply, doc)
      return { t: "step1", reply: encoding.toUint8Array(reply) }
    }
    if (sync === SYNC_STEP2 || sync === SYNC_UPDATE) return { t: "write", update: decoding.readVarUint8Array(d) }
    return { t: "bad" }
  } catch {
    return { t: "bad" }
  }
}

/** The ids and states in an awareness update. */
export function readAwareness(update: Uint8Array): Array<{ clientId: number; clock: number; state: unknown }> {
  const d = decoding.createDecoder(update)
  const out: Array<{ clientId: number; clock: number; state: unknown }> = []
  const n = decoding.readVarUint(d)
  for (let i = 0; i < n; i++) out.push({ clientId: decoding.readVarUint(d), clock: decoding.readVarUint(d), state: JSON.parse(decoding.readVarString(d)) })
  return out
}

export function writeAwareness(entries: ReadonlyArray<{ clientId: number; clock: number; state: unknown }>): Uint8Array {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, entries.length)
  for (const x of entries) {
    encoding.writeVarUint(e, x.clientId)
    encoding.writeVarUint(e, x.clock)
    encoding.writeVarString(e, JSON.stringify(x.state))
  }
  return encoding.toUint8Array(e)
}
