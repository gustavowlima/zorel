import { Effect, Schedule } from "effect"
import type { CloudBroker } from "./cloud"
import type { ServerIdentity } from "#server/devices/devices"
import type { GoogleCalendar } from "./google"
import { RELAY_URL } from "#server/devices/relay-address"
import { scopedFork } from "#server/lib/scoped-run"

type Google = Pick<typeof GoogleCalendar.Service, "status" | "watch" | "stopWatch">
type Channel = Omit<Effect.Success<ReturnType<Google["watch"]>>, "stop">
type Subscription = {
  connectionId: string | undefined
  channels: Map<string, Channel>
  checkAfter: number
  pending: boolean
}

const RETRY_MS = 5 * 60_000
const RENEW_BEFORE_MS = 2 * 60 * 60_000
const NOTICE_FRAME = 6
const FRAME_HEADER = 17

/** The relay sends opaque channel IDs. Account and calendar IDs stay on this server. */
export const liveAgenda = (google: Google, cloud: typeof CloudBroker.Service, refresh: (personId: string) => Effect.Effect<void>) =>
  Effect.gen(function* () {
    const fork = yield* scopedFork
    const subscriptions = new Map<string, Subscription>()
    const byChannel = new Map<string, string>()
    const queued = new Set<string>()
    const disconnecting = new Map<string, number>()
    let listening = false

    const notify = (personId: string) => Effect.suspend(() => {
      if (!cloud.enabled() || queued.has(personId)) return Effect.void
      queued.add(personId)
      return Effect.sleep(500).pipe(
        Effect.andThen(Effect.suspend(() => {
          queued.delete(personId)
          return subscriptions.has(personId) ? refresh(personId) : Effect.void
        }))
      )
    })

    const connection = (url: string, identity: ServerIdentity) => Effect.callback<void>((resume) => {
      const socket = new WebSocket(`${url}/register/${identity.fingerprint}?notices=1`)
      socket.binaryType = "arraybuffer"
      let ready = false
      socket.addEventListener("message", ({ data }) => {
        if (typeof data === "string") {
          try {
            const message = JSON.parse(data) as { t?: string; nonce?: string; id?: string }
            if (message.t === "hello" && typeof message.nonce === "string") {
              const nonce = message.nonce
              fork(Effect.map(identity.sign(nonce), (sig) => {
                if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ t: "auth", jwk: identity.publicJwk, sig }))
              }))
            } else if (message.t === "ok" && message.id === identity.fingerprint) {
              ready = true
              for (const [personId, sub] of subscriptions) if (sub.channels.size) fork(notify(personId))
            }
          } catch {
            socket.close(4400, "invalid response")
          }
          return
        }
        if (!ready || !(data instanceof ArrayBuffer) || data.byteLength <= FRAME_HEADER || data.byteLength > 256) return
        const bytes = new Uint8Array(data)
        if (bytes[16] !== NOTICE_FRAME) return
        try {
          const message = JSON.parse(new TextDecoder().decode(bytes.subarray(FRAME_HEADER))) as { kind?: string; ref?: string }
          const personId = message.kind === "calendar" && typeof message.ref === "string" ? byChannel.get(message.ref) : undefined
          if (personId) fork(notify(personId))
        } catch {
          // A malformed frame has no account to refresh.
        }
      })
      socket.addEventListener("close", () => resume(Effect.void))
      socket.addEventListener("error", () => resume(Effect.void))
      return Effect.sync(() => socket.close())
    })

    const watch = (personId: string, paths: readonly string[]) => Effect.sync(() => {
      const { connected, connectionId } = google.status(personId)
      if (disconnecting.has(personId) || !connected || !cloud.enabled() || !RELAY_URL) return
      if (!listening) {
        listening = true
        const url = RELAY_URL
        fork(Effect.flatMap(cloud.identity, (identity) => Effect.repeat(Effect.suspend(() => connection(url, identity)), Schedule.spaced("5 seconds"))))
      }

      let sub = subscriptions.get(personId)
      if (!sub || sub.connectionId !== connectionId) {
        for (const channel of sub?.channels.values() ?? []) byChannel.delete(channel.id)
        sub = { connectionId, channels: new Map(), checkAfter: 0, pending: false }
        subscriptions.set(personId, sub)
      }
      const current = sub
      const now = Date.now()
      const wanted = new Set(paths)
      if (current.pending || current.checkAfter > now) return
      current.pending = true
      current.checkAfter = now + RETRY_MS
      fork(Effect.gen(function* () {
        for (const [path, channel] of current.channels) {
          if (wanted.has(path)) continue
          current.channels.delete(path)
          byChannel.delete(channel.id)
          yield* Effect.ignore(google.stopWatch(personId, channel))
        }
        yield* Effect.forEach(wanted, (path) => Effect.gen(function* () {
          const previous = current.channels.get(path)
          if (previous && previous.expires - RENEW_BEFORE_MS > now) return
          const issued = yield* cloud.issueCalendarChannel()
          const { stop, ...channel } = yield* google.watch(personId, path, issued)
          if (subscriptions.get(personId) !== current || google.status(personId).connectionId !== current.connectionId) {
            yield* stop
            return
          }
          current.channels.set(path, channel)
          byChannel.set(channel.id, personId)
          if (previous) {
            byChannel.delete(previous.id)
            yield* Effect.ignore(google.stopWatch(personId, previous))
          }
        }).pipe(Effect.ignore), { concurrency: 4, discard: true })
      }).pipe(Effect.ensuring(Effect.sync(() => { current.pending = false }))))
    })

    const detach = (personId: string) => Effect.sync(() => {
      disconnecting.set(personId, (disconnecting.get(personId) ?? 0) + 1)
      const sub = subscriptions.get(personId)
      subscriptions.delete(personId)
      const channels = [...(sub?.channels.values() ?? [])]
      for (const channel of channels) byChannel.delete(channel.id)
      return channels
    })

    const resume = (personId: string) => Effect.sync(() => {
      const remaining = (disconnecting.get(personId) ?? 1) - 1
      if (remaining > 0) disconnecting.set(personId, remaining)
      else disconnecting.delete(personId)
    })

    return { watch, detach, resume }
  })
