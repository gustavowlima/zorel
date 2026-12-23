// Spec 049, T102: the sessions of the meeting bot. One `Scope` per call: closing it stops listening and leaves the call,
// and every way a call ends goes through that close. The call itself (driver, tap, transcriber) is a `Body` that later
// phases plug in; this file owns what is common to every call: how many at once (M10), who holds them, how a call is
// stopped, the hard limits (4 h, 60 s alone, 15 min of silence) and the state written down at each step.
//
// The limit is a count the admin can change while calls run, so it is a plain counter over the sessions in `live`
// rather than a fixed-size semaphore: a lowered limit lets running calls finish and refuses new ones.
import { MEETING_LIMITS, type MeetingEnding, type MeetingFailure, type MeetingState } from "@zorel/contracts"
import { Clock, Context, Data, Deferred, Effect, Exit, Fiber, Layer, Scope } from "effect"

export class CallFailed extends Data.TaggedError("CallFailed")<{ readonly reason: MeetingFailure }> {}
export class LimitReached extends Data.TaggedError("LimitReached")<{ readonly limit: number; readonly holders: ReadonlyArray<string> }> {}
export class AlreadyLive extends Data.TaggedError("AlreadyLive")<{ readonly meetingId: string }> {}

// What a body reports to its session.
export interface Control {
  readonly setState: (state: MeetingState) => Effect.Effect<void>
  readonly people: (others: number) => Effect.Effect<void> // people in the call besides the bot
  readonly heard: Effect.Effect<void> // someone spoke just now
}

// The call: runs while it lasts, in the session's scope. Returning means the call ended by itself.
export type Body = (ctl: Control) => Effect.Effect<void, CallFailed, Scope.Scope>

export type Outcome =
  | { readonly state: "ended"; readonly ending: MeetingEnding }
  | { readonly state: "failed"; readonly failure: MeetingFailure }

// Where states are written (the store, in the server); a failure to write never ends a call.
export interface Sink {
  readonly state: (meetingId: string, state: MeetingState, extra?: { failure?: MeetingFailure; ending?: MeetingEnding; startedAt?: number; endedAt?: number }) => Effect.Effect<void>
}

export interface BotOptions {
  readonly sink: Sink
  readonly limit?: number // sessions at once; 1 on a desktop
  readonly limits?: { readonly maxCallMs: number; readonly aloneMs: number; readonly silentMs: number }
  readonly tickMs?: number
}

interface Live {
  readonly meetingId: string
  readonly personId: string
  readonly stop: Deferred.Deferred<void>
  readonly done: Deferred.Deferred<Outcome>
}

export const makeMeetingBot = (opts: BotOptions) =>
  Effect.gen(function* () {
    const live = new Map<string, Live>()
    let limit = opts.limit ?? 1
    const limits = opts.limits ?? MEETING_LIMITS
    const tick = opts.tickMs ?? 1000
    const write = (id: string, state: MeetingState, extra?: Parameters<Sink["state"]>[2]) => Effect.ignore(opts.sink.state(id, state, extra))

    const run = (session: Live, body: Body) =>
      Effect.gen(function* () {
        const scope = yield* Scope.make()
        const begin = yield* Clock.currentTimeMillis
        let others = 0
        let aloneSince: number | undefined = begin
        let lastVoice = begin
        let inCall = false
        const ctl: Control = {
          setState: (state) =>
            Effect.gen(function* () {
              if (state === "in_call" && !inCall) {
                inCall = true
                const startedAt = yield* Clock.currentTimeMillis
                aloneSince = others === 0 ? startedAt : undefined
                lastVoice = startedAt
                yield* write(session.meetingId, state, { startedAt })
              } else yield* write(session.meetingId, state)
            }),
          people: (n) =>
            Effect.map(Clock.currentTimeMillis, (t) => {
              others = n
              aloneSince = n === 0 ? (aloneSince ?? t) : undefined
            }),
          heard: Effect.map(Clock.currentTimeMillis, (t) => { lastVoice = t })
        }
        const watchdog = Effect.gen(function* () {
          while (true) {
            yield* Effect.sleep(tick)
            const t = yield* Clock.currentTimeMillis
            if (t - begin >= limits.maxCallMs) return { state: "ended", ending: "time_limit" } as const
            if (inCall && others === 0 && aloneSince !== undefined && t - aloneSince >= limits.aloneMs) return { state: "ended", ending: "alone" } as const
            if (inCall && t - lastVoice >= limits.silentMs) return { state: "ended", ending: "silence" } as const
          }
        })
        const callBody = body(ctl).pipe(
          Effect.provideService(Scope.Scope, scope),
          Effect.as({ state: "ended", ending: "call_ended" } as Outcome),
          Effect.catchTag("CallFailed", (e) => Effect.succeed({ state: "failed", failure: e.reason } as Outcome)),
          Effect.catchCause(() => Effect.succeed({ state: "failed", failure: "worker_lost" } as Outcome))
        )
        const asked = Deferred.await(session.stop).pipe(Effect.as({ state: "ended", ending: "asked" } as Outcome))
        const outcome = yield* Effect.raceAll([callBody, watchdog, asked])
        // Leaving: closing the scope releases everything the body opened (the page, the tap, the engine's queue).
        if (outcome.state === "ended") yield* write(session.meetingId, "leaving")
        yield* Scope.close(scope, Exit.void)
        const endedAt = yield* Clock.currentTimeMillis
        yield* write(session.meetingId, outcome.state, outcome.state === "ended" ? { ending: outcome.ending, endedAt } : { failure: outcome.failure, endedAt })
        return outcome
      }).pipe(
        Effect.ensuring(Effect.sync(() => void live.delete(session.meetingId))),
        Effect.tap((outcome) => Deferred.succeed(session.done, outcome))
      )

    return {
      // Starts a call. Fails when the limit is reached (naming who holds the calls) or the meeting is already live.
      start: (input: { meetingId: string; personId: string; body: Body }) =>
        Effect.gen(function* () {
          if (live.has(input.meetingId)) return yield* new AlreadyLive({ meetingId: input.meetingId })
          if (live.size >= limit) return yield* new LimitReached({ limit, holders: [...live.values()].map((s) => s.personId) })
          const session: Live = { meetingId: input.meetingId, personId: input.personId, stop: yield* Deferred.make<void>(), done: yield* Deferred.make<Outcome>() }
          live.set(input.meetingId, session)
          yield* write(input.meetingId, "joining")
          const fiber = yield* Effect.forkDetach(run(session, input.body))
          return { done: Deferred.await(session.done), cancel: Fiber.interrupt(fiber) }
        }),
      // Asks a call to leave; true when there was one. The call ends with `asked` after leaving.
      stop: (meetingId: string) =>
        Effect.gen(function* () {
          const session = live.get(meetingId)
          if (!session) return false
          yield* Deferred.succeed(session.stop, void 0)
          yield* Deferred.await(session.done)
          return true
        }),
      // Waits for a call that is running (restarts and updates wait for live calls, spec 014).
      idle: Effect.suspend(() => Effect.forEach([...live.values()], (s) => Deferred.await(s.done), { discard: true })),
      live: () => [...live.values()].map((s) => ({ meetingId: s.meetingId, personId: s.personId })),
      setLimit: (n: number) => Effect.sync(() => { limit = Math.max(1, Math.floor(n)) })
    }
  })

export class MeetingBot extends Context.Service<MeetingBot, Effect.Success<ReturnType<typeof makeMeetingBot>>>()("MeetingBot") {
  // At boot every call not in a final state was cut short: `interrupt` writes them as `interrupted` (the store's
  // `interruptLiveMeetings`), once, before the first call can start. The bot does not rejoin on its own.
  static layer = (opts: BotOptions & { readonly interrupt: Effect.Effect<ReadonlyArray<string>> }) =>
    Layer.effect(MeetingBot, Effect.andThen(opts.interrupt, makeMeetingBot(opts)))
}
