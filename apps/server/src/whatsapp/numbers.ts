// The linked numbers: one program each, started, watched and started again. What a number is doing now (its state, its QR
// code) lives here in memory; the session's keys are the program's file, in <data>/whatsapp.
import { BunServices } from "@effect/platform-bun"
import type { WhatsAppNumber, WhatsAppProblem } from "@zorel/contracts"
import { Context, Deferred, Effect, FiberMap, Layer, PubSub } from "effect"
import { mkdirSync } from "node:fs"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { People } from "#server/access/access"
import { Actions, Audit } from "#server/access/audit"
import { Store } from "#server/db"
import { whatsappChanged } from "#server/lib/changes"
import { speechModelsRoot } from "#server/speech/model"
import { DataDir } from "#server/storage/data-dir"
import { type Arrival, receive } from "./incoming"
import { makeOutgoing } from "./outgoing"
import { type Link, LinkFailed, openLink, WhatsAppProgram } from "./program"
import { type LinkEvent, PROTOCOL } from "./protocol"
import type { WhatsAppConversationRow, WhatsAppNumberRow } from "../repo/whatsapp"
import { PACE } from "./rules"
import { makeVoice, soundOf, type Voice } from "./voice"

type Now = Pick<WhatsAppNumber, "state" | "problem" | "qr">
const STOPPED: Now = { state: "stopped", problem: null, qr: null }

const makeWhatsApp = Effect.gen(function* () {
  const store = yield* Store
  const audit = yield* Audit
  const people = yield* People
  const program = yield* WhatsAppProgram
  const dataDir = yield* DataDir
  const folder = join(dataDir, "whatsapp")
  const running = yield* FiberMap.make<string>()
  const arrivals = yield* PubSub.unbounded<Arrival>()
  const states = new Map<string, Now>()
  const links = new Map<string, Link>()
  const linkOf = (id: string) => Effect.suspend(() => Effect.fromNullishOr(links.get(id)).pipe(Effect.mapError(() => new LinkFailed({ code: "gone" }))))
  const telling = yield* FiberMap.make<string>()
  /** Something of the number changed: its owner's screens read it again. Many at once (a phone's list arriving) are told as one. */
  const moved = (id: string) =>
    Effect.asVoid(FiberMap.run(telling, id, Effect.sleep(PACE.tellMs).pipe(Effect.andThen(store.whatsappNumber(id)), Effect.flatMap((n) => (n ? whatsappChanged(n.ownerId) : Effect.void))), { onlyIfMissing: true }))
  const voice = yield* makeVoice(store, speechModelsRoot(dataDir), moved)
  const set = (id: string, now: Partial<Now>) => Effect.andThen(Effect.sync(() => void states.set(id, { ...STOPPED, ...now })), moved(id))
  /** Only an owner or admin has numbers that work: someone who no longer is one stops being answered for. */
  const runs = (personId: string) => ["owner", "admin"].includes(people.role?.(personId) ?? "member")

  // The phone that scanned: the same one again, a new one (what was here is another person's), or one already linked here,
  // which would answer everyone twice.
  const paired = (id: string, phone: string) =>
    Effect.gen(function* () {
      const number = yield* store.whatsappNumber(id)
      if (!number || (yield* store.whatsappTwin(id, phone))) return false
      if (number.phone !== phone) {
        if (number.phone) yield* store.forgetWhatsappConversations(id)
        yield* store.updateWhatsappNumber(id, { phone })
        yield* audit.record(Actions.whatsappLinked, { target: number, actor: { type: "user", id: number.ownerId } })
      }
      return true
    })

  // One life of the program: until it stops for a reason a person must see, or it dies.
  const live = (id: string, command: ReadonlyArray<string>, linking: boolean) =>
    Effect.gen(function* () {
      const over = yield* Deferred.make<WhatsAppProblem | "died">()
      const stop = (why: WhatsAppProblem) => Effect.asVoid(Deferred.succeed(over, why))
      let connected = false
      const on = (e: LinkEvent): Effect.Effect<void> => {
        switch (e.method) {
          case "ready":
            return e.params.protocol === PROTOCOL ? Effect.void : stop("client_outdated")
          case "qr":
            return set(id, { state: "linking", qr: { code: e.params.code, expiresAt: e.params.expires } })
          case "connected":
            return Effect.flatMap(paired(id, e.params.phone), (ours) => {
              connected ||= ours
              return ours ? set(id, { state: "connected" }) : stop("taken")
            })
          case "disconnected":
            return e.params.reason === "network" || e.params.retrying ? set(id, { state: "connecting" }) : stop(e.params.reason)
          default:
            return Effect.gen(function* () {
              const arrived = yield* receive(store, id, e)
              const link = links.get(id)
              // Before the agent hears of it: it waits for the words.
              if (arrived && link && e.method === "message" && e.params.audio) yield* voice.hear(link, { numberId: id, conversationId: arrived.conversationId, id: e.params.id, ref: e.params.audio.ref })
              yield* moved(id)
              if (arrived) yield* PubSub.publish(arrivals, arrived)
            })
        }
      }
      // A cause here can hold what a contact wrote (a database error names its values): never logged.
      const link = yield* openLink(command, join(folder, `${id}.db`), (e) => Effect.catchCause(on(e), () => Effect.logWarning(`whatsapp: a ${e.method} event was lost`)))
      yield* Effect.acquireRelease(Effect.sync(() => links.set(id, link)), () => Effect.sync(() => links.delete(id)))
      yield* link.connect(linking).pipe(Effect.catch((e) => (e.code === "gone" ? Deferred.succeed(over, "died") : stop(e.code === "not_linked" ? "logged_out" : "connect_failed"))))
      const why = yield* Effect.raceFirst(Deferred.await(over), Effect.as(link.ended, "died" as const))
      if (why === "taken") yield* Effect.ignore(link.logout)
      return { why, connected }
    }).pipe(Effect.scoped, Effect.catchTag("LinkFailed", () => Effect.succeed({ why: "died" as const, connected: false })), Effect.provide(BunServices.layer))

  const keep = (id: string, command: ReadonlyArray<string>, linking: boolean) =>
    Effect.gen(function* () {
      let wait = PACE.restartMs
      for (let first = true; ; first = false) {
        yield* set(id, { state: first && linking ? "linking" : "connecting" })
        const { why, connected } = yield* live(id, command, first && linking)
        const linked = (yield* store.whatsappNumber(id))?.phone
        if (why !== "died" || !linked) return yield* set(id, { state: "stopped", problem: why === "died" ? "crashed" : why })
        yield* set(id, { state: "connecting" })
        yield* Effect.logWarning("whatsapp: the program ended; starting it again")
        if (connected) wait = PACE.restartMs
        yield* Effect.sleep(wait)
        wait = Math.min(wait * 2, PACE.restartMaxMs)
      }
    })

  const start = (id: string, linking: boolean) =>
    Effect.gen(function* () {
      const command = program()
      if (!command) return yield* new LinkFailed({ code: "gone" })
      yield* Effect.sync(() => mkdirSync(folder, { recursive: true, mode: 0o700 }))
      yield* set(id, { state: linking ? "linking" : "connecting" })
      yield* FiberMap.run(running, id, keep(id, command, linking))
    })

  /** Unlinks a number and erases everything of it here. False: WhatsApp wasn't told, so the phone still lists the device. */
  const remove = (id: string) =>
    Effect.gen(function* () {
      const linked = (yield* store.whatsappNumber(id))?.phone
      const link = links.get(id)
      const told = link ? yield* Effect.orElseSucceed(link.logout, () => false) : false
      yield* FiberMap.remove(running, id)
      states.delete(id)
      yield* store.removeWhatsappNumber(id)
      yield* Effect.promise(() => Promise.all(["", "-wal", "-shm", "-journal"].map((end) => rm(join(folder, `${id}.db${end}`), { force: true }))))
      return told || !linked
    })

  yield* store.unconfirmWhatsapp
  if (program()) yield* Effect.forEach((yield* store.whatsappNumbers()).filter((n) => n.phone && runs(n.ownerId)), (n) => Effect.ignore(start(n.id, false)), { discard: true })

  return {
    available: () => program() !== undefined,
    now: (id: string): Now => states.get(id) ?? STOPPED,
    runs,
    link: (id: string) => start(id, true),
    contacts: (id: string) => Effect.flatMap(linkOf(id), (link) => link.contacts),
    remove,
    arrivals,
    moved,
    hearing: voice.hearing,
    voiceOf: voice.stateOf,
    /** A voice message that wasn't heard as it came, asked for by the person. False: there is no speech model. */
    hear: (v: Voice) => Effect.flatMap(linkOf(v.numberId), (link) => Effect.tap(voice.hear(link, v), () => moved(v.numberId))),
    /** Its sound, to play. */
    listen: (numberId: string, ref: string) => Effect.flatMap(linkOf(numberId), (link) => soundOf(link, ref)),
    /** The person answers in it from now on: the agent stops, until the pause ends or they give it back. */
    pause: (c: WhatsAppConversationRow, number: WhatsAppNumberRow) =>
      Effect.tap(store.updateWhatsappConversation(c.id, { pausedUntil: Math.max(c.pausedUntil ?? 0, Date.now() + number.pauseMinutes * 60_000) }), () =>
        Effect.andThen(PubSub.publish(arrivals, { conversationId: c.id, from: "person" } satisfies Arrival), moved(c.numberId))),
    /** The person is done answering in it: the agent goes on. */
    resume: (conversationId: string) =>
      Effect.tap(store.updateWhatsappConversation(conversationId, { pausedUntil: null }), (c) => Effect.andThen(PubSub.publish(arrivals, { conversationId, from: "resumed" } satisfies Arrival), c ? moved(c.numberId) : Effect.void)),
    ...makeOutgoing(store, runs, (id) => (states.get(id)?.state === "connected" ? links.get(id) : undefined), moved)
  }
})

export class WhatsApp extends Context.Service<WhatsApp, Effect.Success<typeof makeWhatsApp>>()("WhatsApp") {
  static readonly layer = Layer.effect(WhatsApp, makeWhatsApp)
}
