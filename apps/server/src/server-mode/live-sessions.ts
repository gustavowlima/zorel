// The sockets open on a team server, by session, person and device (security review S3). The session is checked once,
// at the handshake (server-routes.ts), so a socket would outlive what let it in: a removed device, a removed person, a
// role or a project they no longer have, a session past its hour. Each one registers here for its lifetime and ends
// when any of those happens, with a code the client reads:
//   4401 session_ended  — the session's hour is up: sign a new one and reconnect;
//   4403 device_removed — this device, or its person, is out: pair again;
//   4409 access_changed — role or projects changed: reconnect to see what they see now.
// In memory: one server process holds every socket it serves.

import { Context, Effect } from "effect"
import { Socket } from "effect/socket"

export type EndReason ={ readonly code: 4401 | 4403 | 4409; readonly reason: "session_ended" | "device_removed" | "access_changed" }
export const ENDED = {
  expired: { code: 4401, reason: "session_ended" },
  removed: { code: 4403, reason: "device_removed" },
  changed: { code: 4409, reason: "access_changed" }
} as const satisfies Record<string, EndReason>

export type Who = { readonly personId: string; readonly sessionId: string; readonly deviceId?: string | undefined; readonly expiresAt: number }
export type Match = { readonly deviceId: string } | { readonly personId: string } | { readonly sessionId: string }
export type Held = { readonly ended: Promise<EndReason>; readonly release: () => void }

type Live = Who & { readonly end: (reason: EndReason) => void }
const MAX_TIMER_MS = 2 ** 31 - 1 // setTimeout's limit; a session is an hour, but a clock jump shouldn't overflow it

export class LiveSessions {
  private readonly live = new Set<Live>()

  // A connection for its lifetime: `ended` resolves once it must close (and at most once); `release` when it closed.
  hold(who: Who, now = Date.now()): Held {
    let settle!: (reason: EndReason) => void
    const ended = new Promise<EndReason>((resolve) => (settle = resolve))
    let timer: ReturnType<typeof setTimeout> | undefined
    const entry: Live = {
      ...who,
      end: (reason) => {
        if (!this.live.delete(entry)) return
        clearTimeout(timer)
        settle(reason)
      }
    }
    this.live.add(entry)
    timer = setTimeout(() => entry.end(ENDED.expired), Math.min(Math.max(0, who.expiresAt - now), MAX_TIMER_MS))
    timer.unref?.()
    return {
      ended,
      release: () => {
        this.live.delete(entry)
        clearTimeout(timer)
      }
    }
  }

  // Ends every connection that matches; how many it ended.
  end(match: Match, reason: EndReason): number {
    const hit = [...this.live].filter((l) =>
      "deviceId" in match ? l.deviceId === match.deviceId : "personId" in match ? l.personId === match.personId : l.sessionId === match.sessionId
    )
    for (const l of hit) l.end(reason)
    return hit.length
  }

  get size() {
    return this.live.size
  }
}

// The team's open sockets, for a handler that changes what someone sees. Undefined: a local server, no sessions.
export const OpenSockets = Context.Reference<LiveSessions | undefined>("OpenSockets", { defaultValue: () => undefined })

// The socket handler's own end (the browser's and the terminals' sockets close with the code; the guard also cuts the
// request after CLOSE_GRACE_MS for any handler that doesn't, like the RPC's). Undefined: a local server, no sessions.
export const SocketEnd = Context.Reference<Promise<EndReason> | undefined>("SocketEnd", { defaultValue: () => undefined })
export const CLOSE_GRACE_MS = 250

// For a socket's read loop to race: once the connection must end, the close frame with its code; never on a local
// server. `write` is the socket's writer.
export const closeWhenEnded = (write: (frame: Socket.CloseEvent) => Effect.Effect<void, unknown>) =>
  Effect.gen(function* () {
    const end = yield* SocketEnd
    if (!end) return yield* Effect.never
    const why = yield* Effect.promise(() => end)
    yield* Effect.ignore(write(new Socket.CloseEvent(why.code, why.reason)))
  })
