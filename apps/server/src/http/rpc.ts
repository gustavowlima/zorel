import { ApprovalNotFound, ChatNotFound, ZorelRpc } from "@zorel/contracts/events"
import { changes } from "../changes.ts"
import { Effect, Layer, Stream } from "effect"
import { RpcSerialization, RpcServer } from "effect/rpc"
import { Store } from "../db.ts"
import { channelPolicy } from "../visibility.ts"
import { Actor } from "../access.ts"
import { Runtime } from "../runtime.ts"
import { notices } from "../routines.ts"
import { noteActivity } from "../time-profile.ts"
import { seen } from "../route-helpers.ts"

export const EXPIRED_SHOWN_MS = 24 * 60 * 60 * 1000 // an unanswered card stays in the Pendências this long, marked expired

// Turns: effect/rpc over WebSocket at /rpc (ARCHITECTURE §4). The global LocalOnly also covers the upgrade.
export const RpcHandlers = ZorelRpc.toLayer(
  Effect.gen(function* () {
    const runtime = yield* Runtime
    const store = yield* Store
    // Each call names a chat: one the person can't see answers as missing (spec 014; locally the owner sees all).
    const reach = (chatId: string) =>
      Effect.gen(function* () {
        const v = yield* seen
        const c = yield* store.chatAccess(chatId)
        if (!c || !v.chat(c)) return yield* new ChatNotFound({ chatId })
        return (yield* Actor).id
      })
    const visibleIds = Effect.gen(function* () {
      const v = yield* seen
      return new Set((yield* store.chatAccessAll()).filter((c) => v.chat(c)).map((c) => c.id))
    })
    // Whether the person sees a chat, for live streams: the ids seen at subscribe time, plus a chat made later that
    // the viewer can reach (checked once, then remembered). A Set taken once would hide every new chat's events.
    const sees = Effect.gen(function* () {
      const v = yield* seen
      const known = yield* visibleIds
      return (chatId: string) =>
        known.has(chatId)
          ? Effect.succeed(true)
          : Effect.map(store.chatAccess(chatId), (c) => {
              const ok = !!c && v.chat(c)
              if (ok) known.add(chatId)
              return ok
            })
    })
    return {
      send: (p) => reach(p.chatId).pipe(Effect.tap(() => noteActivity(store)), Effect.flatMap((personId) => runtime.send(p, { personId }))), // the person is here (spec 012)
      steer: (p) => reach(p.chatId).pipe(Effect.flatMap((personId) => runtime.steer(p.chatId, p.text, p.attachmentIds, personId))),
      interrupt: (p) => reach(p.chatId).pipe(Effect.andThen(runtime.interrupt(p.chatId, p.turnId)), Effect.ignore({ log: "Warn" })),
      retry: (p) => reach(p.chatId).pipe(Effect.andThen(runtime.retry(p.chatId, p.messageId))),
      decide: (p) =>
        Effect.gen(function* () {
          const a = (yield* store.openApprovals()).find((x) => x.id === p.approvalId)
          if (a && !(yield* visibleIds).has(a.chatId)) return yield* new ApprovalNotFound({ approvalId: p.approvalId })
          const actor = yield* Actor
          if (actor.device) return yield* new ApprovalNotFound({ approvalId: p.approvalId }) // a device approves only signed (spec 014 FR-014)
          // Spec 030: in a shared channel only the person who started the turn decides; a routine's, the channel's owners.
          const access = a && (yield* store.chatAccess(a.chatId))
          if (access && !channelPolicy(access, actor.id).mayDecide(a.personId)) return yield* new ApprovalNotFound({ approvalId: p.approvalId })
          yield* runtime.decide(p.approvalId, p.outcome, p.reason, p.overrides, p.actionHash)
          yield* store.setApprovalDecider(p.approvalId, actor.id)
        }),
      subscribeChat: (p) => Stream.unwrap(reach(p.chatId).pipe(Effect.as(runtime.subscribeChat(p.chatId)))),
      subscribeStatus: () => Stream.unwrap(Effect.map(sees, (can) => runtime.subscribeStatus.pipe(Stream.filterEffect((s) => can(s.chatId))))),
      // A routine's notice names its chat: only those who see that chat hear it (on a team server, not everyone).
      notices: () => Stream.unwrap(Effect.map(sees, (can) => Stream.fromPubSub(notices).pipe(Stream.filterEffect((n) => can(n.chatId))))),
      changes: () => Stream.fromPubSub(changes),
      approvals: () => Effect.flatMap(visibleIds, (ids) => Effect.map(store.openApprovals(), (all) => all.filter((a) => ids.has(a.chatId)))),
      // The ones that ended unanswered in the last day (the Pendências say "Expired at 14:05, nothing was done").
      expiredApprovals: () => Effect.flatMap(visibleIds, (ids) => Effect.map(store.expiredApprovals(Date.now() - EXPIRED_SHOWN_MS), (all) => all.filter((a) => ids.has(a.chatId))))
    }
  })
)

export const RpcRoute = RpcServer.layerHttp({ group: ZorelRpc, path: "/rpc", protocol: "websocket" }).pipe(Layer.provide([RpcHandlers, RpcSerialization.layerJson]))
