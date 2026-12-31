// A runtime with a scripted engine: what each agent says to the last message it reads. For tests of agents working together.
import { Effect, Layer, type Scope, Stream } from "effect"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "#server/accounts/accounts"
import { Audit } from "#server/access/audit"
import { BrowserService } from "#server/browser/browser"
import { DataDir } from "#server/storage/data-dir"
import { Connections } from "#server/connectors/connections"
import { type Repository, Store } from "../db"
import { type EngineEvent, Engines } from "../engines"
import { Pricing } from "#server/accounts/pricing"
import { Runtime } from "../runtime"
import { Secrets } from "../secrets"
import { Tools } from "#server/connectors/tools"
import type { WhatsApp } from "#server/whatsapp/numbers"
import { Workspace } from "#server/workspace/workspace"

type Call = (name: string, args: Record<string, unknown>) => Promise<string>
export type Turn = { readonly last: string; readonly system: string; readonly cwd: string; readonly call: Call }
export const scripted = (say: (t: Turn) => Promise<string> | string) =>
  Layer.succeed(Engines, {
    run: (t) =>
      Stream.unwrap(
        Effect.promise(async () => {
          if (!t.tools) return Stream.make<EngineEvent[]>({ type: "text", delta: "" }) // the router's call: the lead answers
          const call: Call = async (name, args) => {
            const r = await t.tools!.call(name, args)
            return `${r.isError ? "refused: " : ""}${r.content.map((c) => ("text" in c ? c.text : "")).join("")}`
          }
          const text = await say({ last: t.messages.at(-1)!.text, system: t.system, cwd: t.cwd, call })
          if (text === "FAIL") return Stream.make<EngineEvent[]>({ type: "error", message: "broke" })
          return Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })
        })
      )
  })
const layer = (dbPath: string, engines: Layer.Layer<Engines>) => {
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(engines, Tools.layer), Layer.provideMerge(Secrets.memory(), Store.layer(dbPath))), DataDir.layer(join(tmpdir(), "zorel-rt")))
  return Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), base))
}
export const runWith = <A, E>(engines: Layer.Layer<Engines>, f: Effect.Effect<A, E, Runtime | Store | Secrets | WhatsApp | Scope.Scope>, dbPath = ":memory:") =>
  Effect.runPromise(Effect.scoped(f).pipe(Effect.provide(layer(dbPath, engines))) as Effect.Effect<A>)

/** `tries`: 10 ms apart; more for what starts a real process. */
export const until = (ok: () => Effect.Effect<boolean, never, Store | Runtime>, tries = 400) =>
  Effect.gen(function* () {
    for (let i = 0; i < tries; i++) {
      if (yield* ok()) return
      yield* Effect.sleep("10 millis")
    }
    throw new Error("timed out")
  })
export const texts = (store: Repository, chatId: string) => Effect.map(store.messages(chatId), (ms) => ms.map((m) => m.text))
