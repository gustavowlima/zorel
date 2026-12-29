// Native engine sessions (ARCHITECTURE §6, D6), their gateways, and the running turn's ways in (a correction
// mid-reply, a native call's approval).
import type { Access, Effort } from "@zorel/contracts"
import { Effect, Stream } from "effect"
import { memoryNote } from "#server/memory/context"
import type { AccountRow, TurnRow } from "../db"
import { commandOf } from "../engines/claude-sdk"
import type { Approver, EngineSession } from "../engines/session"
import { type EngineEvent, isImage, splitModel, transcript, type Turn as EngineTurn } from "../engines"
import { type GatewayHandle, NO_TOOLS } from "#server/connectors/tools"
import type { RuntimeBase } from "./core"
import { MAX_SESSIONS, MEMORY_NOTE_MAX, parseSessionMaxContext, SESSION_IDLE_MS, SESSION_MAX_CONTEXT_KEY } from "./policy"

// One per (chat, agent). `seen` is the watermark: the `at` of the last message the session has.
interface Live {
  readonly session: EngineSession
  readonly provider: string
  readonly stable: string
  readonly memories: ReadonlyMap<string, string> // id → text of the memories it opened with
  seen: number
  used: number
  context: number // input tokens of its last turn: how big it has grown
}

export const makeSessions = ({ store, engines, gateway, dataDir }: RuntimeBase) =>
  Effect.gen(function* () {
    const sessions = new Map<string, Live>()
    // ponytail: one gateway URL per (chat, agent), closed only when the server stops; drop on chat delete if it grows.
    const gateways = new Map<string, GatewayHandle>()
    // Per provider too: switching Claude → Codex → Claude keeps the Claude session, which on return only
    // gets what it hasn't seen. The LRU cap bounds the processes.
    const sessionKey = (row: TurnRow) => `${row.chatId}:${row.agentId ?? "-"}:${splitModel(row.model).provider}`
    const gatewayOf = (key: string) => {
      let g = gateways.get(key)
      if (!g) {
        g = gateway.open(NO_TOOLS)
        gateways.set(key, g)
      }
      return g
    }
    const closeSession = (key: string) =>
      Effect.suspend(() => {
        const live = sessions.get(key)
        sessions.delete(key)
        return live ? live.session.close : Effect.void
      })
    yield* Effect.addFinalizer(() =>
      Effect.forEach([...sessions.keys()], closeSession, { discard: true, concurrency: "unbounded" }).pipe(Effect.andThen(
          Effect.sync(() => {
            for (const g of gateways.values()) g.close()
          })
        ))
    )

    // Picks the engine for this turn. With a native session, only the dynamic context and the messages
    // after the watermark are sent; a new session gets the whole checkpoint (summary + recent messages).
    // Running turns whose session can take a correction mid-turn (only while the turn streams).
    // The running turn's way to take a message mid-reply, and whose turn it is (a message goes in only for its own agent).
    // Keyed by chat and agent (several agents may be at work in one chat).
    const steering = new Map<string, { agentId: string | null; steer: NonNullable<EngineSession["steer"]> }>()
    const steerKey = (chatId: string, agentId: string | null) => `${chatId}:${agentId ?? "-"}`

    // The approver of the turn each session is running now (a session outlives turns; approvals go to the current one).
    const approvers = new Map<string, Approver>()
    const engineStream = (row: TurnRow, turnIn: EngineTurn, account: AccountRow | undefined, effort: Effort | null, access: Access, web: boolean, nativeSkills: boolean, hosts: ReadonlyArray<string>, onSeen: (set: (at: number) => void) => void, continuation?: string, resume?: string) =>
      Effect.gen(function* () {
        // A turn resumed after a restart (spec 047) ends with what it was told to do next, never with the request as a new message.
        const turn: EngineTurn = resume === undefined ? turnIn : { ...turnIn, messages: [...turnIn.messages, { role: "user", text: resume, at: Date.now() }] }
        const key = sessionKey(row)
        const provider = splitModel(row.model).provider
        // Tool names are part of the stable context: a session lists tools once, so a new set means a new session.
        // The account too: switching accounts opens a new session with the checkpoint (§6.1, no shared native session).
        // So are the folder, the access level and the sites: the engine's sandbox is set when the session opens. The
        // agent's own folder (turn.reach) needs no entry: it follows from the chat and the agent, already in the key.
        // The memories aren't part of it (turn.frame): they reach a live session as a note (memoryNote).
        const stable = `${turn.frame ?? turn.stable ?? turn.system}\n#tools:${(turn.tools?.defs ?? []).map((d) => d.name).sort().join(",")}\n#account:${account?.id ?? "-"}\n#cwd:${turn.cwd}\n#access:${access}\n#web:${web}\n#skills:${nativeSkills}\n#hosts:${hosts.join(",")}`
        let live = sessions.get(key)
        const note = live && turn.memories ? memoryNote(live.memories, turn.memories, turn.activeMemoryIds ?? []) : undefined
        // The preference is read here, once per turn, so a change applies from the next turn on.
        const maxContext = yield* store.preference(SESSION_MAX_CONTEXT_KEY).pipe(Effect.flatMap(parseSessionMaxContext))
        // Starting over beats going on when: the prompt cache expired (idle past SESSION_IDLE: resuming costs what a
        // fresh start does), it grew past the session's max context (tool outputs pile up in it; a fresh start carries the
        // summary and the history within HISTORY_CHARS), or the memory changes outgrew a note.
        const stale = live && (Date.now() - live.used > SESSION_IDLE_MS || live.context > maxContext || (note?.length ?? 0) > MEMORY_NOTE_MAX)
        // A continuation (spec 046) goes on in the session that dropped: it never closes or reopens one (a new one would start
        // from the checkpoint, not from where the reply stopped), and sends only `continuation`, not the transcript.
        if (continuation !== undefined) {
          if (!live?.session.alive()) return Stream.make<EngineEvent[]>({ type: "error", message: "The session closed; the reply cannot continue." })
          live.used = Date.now()
          return live.session.turn({ model: row.model, prompt: continuation, tools: turn.tools, effort, images: [], command: undefined })
        }
        if (live && (!live.session.alive() || live.stable !== stable || stale)) {
          yield* closeSession(key)
          live = undefined
        }
        if (!live) {
          const approve: Approver = (req) => approvers.get(key)?.(req) ?? Effect.succeed(false)
          const opening = engines.open?.({
            model: row.model, system: turn.stable ?? turn.system, cwd: turn.cwd, reach: turn.reach, gatewayUrl: gatewayOf(key).url, dataDir, account: account && { id: account.id, home: account.home },
            access, web, nativeSkills, hosts: [...hosts], approve
          }) ?? Effect.succeed(undefined)
          // Opened and kept in one go: a Stop in between would leave a process nobody closes.
          const opened = yield* Effect.uninterruptible(Effect.tap(opening, (session) => Effect.sync(() => {
            if (typeof session === "object") sessions.set(key, { session, provider, stable, memories: new Map((turn.memories ?? []).map((m) => [m.id, m.text])), seen: 0, used: Date.now(), context: 0 })
          })))
          if (opened === undefined) return engines.run({ ...turn, access, web, account: account && { id: account.id, home: account.home }, approve })
          if (typeof opened === "string") return Stream.make<EngineEvent[]>({ type: "error", message: opened })
          if (sessions.size > MAX_SESSIONS) {
            const oldest = [...sessions.entries()].sort((a, b) => a[1].used - b[1].used)[0]
            if (oldest) yield* closeSession(oldest[0])
          }
          live = sessions.get(key)!
        }
        const current = live
        current.used = Date.now()
        const fresh = turn.messages.filter((m) => (m.at ?? 0) > current.seen)
        // A new message that opens with one of Claude Code's slash commands goes on its own, last, for the CLI to
        // expand; the context and the earlier new messages go before it.
        const last = fresh.at(-1)
        const command =
          provider === "claude-cli" && last?.role === "user" && last.text.trimStart().startsWith("/") && commandOf(last.text, yield* engines.commands?.(account?.home ?? undefined, turn.cwd) ?? Effect.succeed([]))
            ? last.text.trim()
            : undefined
        const told = command ? fresh.slice(0, -1) : fresh
        // A session opened just now has the memories in its system prompt; one going on gets what changed since.
        const changes = current.seen > 0 ? note : undefined
        const context = [changes, turn.dynamic].filter(Boolean).join("\n\n")
        const prompt = [context && `<context>\n${context}\n</context>`, told.length ? transcript(told) : command ? "" : "Continue."].filter(Boolean).join("\n\n")
        onSeen((at) => {
          current.seen = at
        })
        const steer = current.session.steer
        const images = fresh.flatMap((m) => (m.files ?? []).filter(isImage))
        return current.session.turn({ model: row.model, prompt, tools: turn.tools, effort, images, command }).pipe(
          Stream.tap((e) =>
            Effect.sync(() => {
              if (e.type === "done") current.context = e.usage.inputTokens
            })
          ),
          Stream.onStart(Effect.sync(() => steer && steering.set(steerKey(row.chatId, row.agentId), { agentId: row.agentId, steer }))),
          Stream.ensuring(Effect.sync(() => steering.delete(steerKey(row.chatId, row.agentId))))
        )
      })
    return { sessions, sessionKey, gatewayOf, closeSession, steering, steerKey, approvers, engineStream }
  })
export type Sessions = Effect.Success<ReturnType<typeof makeSessions>>
