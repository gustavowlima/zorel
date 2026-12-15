// The client side of a live room (spec 045): one binary socket per artifact speaking plain `y-protocols` (sync and
// awareness) plus the server's `access` message. How the bytes travel is a `LiveBridge`: a browser WebSocket on the web
// (`webLiveBridge`), the Rust shell's socket commands in the desktop app (the page cannot hold the engine's secret; the
// shell's bridge in apps/web adapts `engine_socket_open` / `engine_socket_send_binary` to this interface).
// Message numbers are the server's (apps/server/src/live/protocol.ts); the room test runs this file against it.
import { Awareness, livePath } from "@zorel/contracts/live"
import { Schema } from "effect"
import * as decoding from "lib0/decoding"
import * as encoding from "lib0/encoding"
import * as awarenessProtocol from "y-protocols/awareness"
import * as syncProtocol from "y-protocols/sync"
import * as Y from "yjs"

const MSG_SYNC = 0
const MSG_AWARENESS = 1
const MSG_ACCESS = 2

/** What a bridge reports about its socket. A binary frame is always a `Uint8Array`. */
export type LiveEvent = { kind: "open" } | { kind: "binary"; bytes: Uint8Array } | { kind: "close"; code: number | null }
export interface LiveSocket {
  send(frame: Uint8Array): void
  close(): void
}
export interface LiveBridge {
  open(path: string, onEvent: (event: LiveEvent) => void): LiveSocket
}

export type LiveStatus = "connecting" | "open" | "closed"

const isAwareness = Schema.is(Awareness)

export interface LiveAwareness {
  setLocal(state: Awareness | null): void
  states(): ReadonlyMap<number, Awareness>
  onChange(listener: () => void): () => void
}

export interface JoinedRoom {
  readonly doc: Y.Doc
  readonly awareness: LiveAwareness
  /** Whether the server lets this socket write (it says so on connect and whenever access changes). */
  writable(): boolean
  status(): LiveStatus
  /** Status or `writable` changed. */
  onStatus(listener: () => void): () => void
  destroy(): void
}

export interface JoinOptions {
  backoff?: { first: number; max: number }
  doc?: Y.Doc
}

/** Codes after which the room is not asked for again: not found / no access, a frame the server refused, the session ended. */
const FINAL = new Set([4400, 4401, 4404])
const REMOTE = "remote"

const frame = (type: number, write: (e: encoding.Encoder) => void) => {
  const e = encoding.createEncoder()
  encoding.writeVarUint(e, type)
  write(e)
  return encoding.toUint8Array(e)
}

export function joinRoom(artifactId: string, bridge: LiveBridge, options: JoinOptions = {}): JoinedRoom {
  const doc = options.doc ?? new Y.Doc()
  const awareness = new awarenessProtocol.Awareness(doc)
  const { first, max } = options.backoff ?? { first: 500, max: 10_000 }
  const listeners = new Set<() => void>()
  let socket: LiveSocket | undefined
  let status: LiveStatus = "connecting"
  let canWrite = false
  let delay = first
  let retry: ReturnType<typeof setTimeout> | undefined
  let destroyed = false
  const notify = () => {
    for (const l of listeners) l()
  }
  const setStatus = (next: LiveStatus) => {
    if (status === next) return
    status = next
    notify()
  }
  const send = (bytes: Uint8Array) => {
    if (status === "open") socket?.send(bytes)
  }

  const onDoc = (update: Uint8Array, origin: unknown) => {
    if (origin !== REMOTE) send(frame(MSG_SYNC, (e) => syncProtocol.writeUpdate(e, update)))
  }
  const onAwareness = ({ added, updated, removed }: { added: number[]; updated: number[]; removed: number[] }, origin: unknown) => {
    if (origin === REMOTE) return
    const changed = [...added, ...updated, ...removed].filter((id) => id === doc.clientID)
    if (changed.length) send(frame(MSG_AWARENESS, (e) => encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(awareness, changed))))
  }
  doc.on("update", onDoc)
  awareness.on("update", onAwareness)

  const receive = (bytes: Uint8Array) => {
    const d = decoding.createDecoder(bytes)
    const type = decoding.readVarUint(d)
    if (type === MSG_SYNC) {
      const reply = encoding.createEncoder()
      encoding.writeVarUint(reply, MSG_SYNC)
      syncProtocol.readSyncMessage(d, reply, doc, REMOTE)
      if (encoding.length(reply) > 1) send(encoding.toUint8Array(reply))
    } else if (type === MSG_AWARENESS) {
      awarenessProtocol.applyAwarenessUpdate(awareness, decoding.readVarUint8Array(d), REMOTE)
    } else if (type === MSG_ACCESS) {
      const next = decoding.readVarUint(d) === 1
      if (next !== canWrite) {
        canWrite = next
        notify()
      }
    }
  }

  const connect = () => {
    setStatus("connecting")
    socket = bridge.open(livePath(artifactId), (event) => {
      if (destroyed) return
      if (event.kind === "open") {
        delay = first
        setStatus("open")
        send(frame(MSG_SYNC, (e) => syncProtocol.writeSyncStep1(e, doc)))
        if (awareness.getLocalState()) send(frame(MSG_AWARENESS, (e) => encoding.writeVarUint8Array(e, awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]))))
      } else if (event.kind === "binary") {
        try {
          receive(event.bytes)
        } catch (error) {
          console.warn("live: a frame the room could not read", error)
        }
      } else {
        // The others in the room are not known any more; the server tells us again when we are back.
        awarenessProtocol.removeAwarenessStates(awareness, [...awareness.getStates().keys()].filter((id) => id !== doc.clientID), REMOTE)
        canWrite = false
        if (event.code !== null && FINAL.has(event.code)) return setStatus("closed")
        setStatus("connecting")
        retry = setTimeout(connect, delay)
        delay = Math.min(delay * 2, max)
      }
    })
  }
  connect()

  return {
    doc,
    awareness: {
      setLocal: (state) => awareness.setLocalState(state),
      states: () => new Map([...awareness.getStates()].filter((entry): entry is [number, Awareness] => isAwareness(entry[1]))), // a state another client sent that is not one is left out
      onChange: (listener) => {
        awareness.on("change", listener)
        return () => awareness.off("change", listener)
      }
    },
    writable: () => canWrite,
    status: () => status,
    onStatus: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    destroy: () => {
      if (destroyed) return
      awareness.setLocalState(null) // tells the others while the socket is still open
      destroyed = true
      clearTimeout(retry)
      doc.off("update", onDoc)
      awareness.destroy()
      socket?.close()
      setStatus("closed")
    }
  }
}

/** The browser's bridge: a WebSocket on the engine's origin, binary frames as ArrayBuffers (`socketUrl` is the web transport's). */
export function webLiveBridge(socketUrl: (path: string) => string, make: (url: string) => WebSocket = (url) => new WebSocket(url)): LiveBridge {
  return {
    open(path, onEvent) {
      const ws = make(socketUrl(path))
      ws.binaryType = "arraybuffer"
      ws.onopen = () => onEvent({ kind: "open" })
      ws.onmessage = ({ data }) => {
        if (data instanceof ArrayBuffer) onEvent({ kind: "binary", bytes: new Uint8Array(data) })
      }
      ws.onclose = (e) => onEvent({ kind: "close", code: e.code })
      return { send: (bytes) => ws.send(bytes as Uint8Array<ArrayBuffer>), close: () => ws.close() }
    }
  }
}
