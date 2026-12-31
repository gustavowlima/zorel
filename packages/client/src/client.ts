// The engine client core (spec 036 D5, D9): the transport contract and the schema-decoding calls. Effect stays in here.
import { Schema } from "effect"

export type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE"

/** The RPC tags of `ZorelRpc` (packages/contracts/src/events.ts); a test keeps this list equal to that file. */
export const RPC_TAGS = [
  "send",
  "steer",
  "interrupt",
  "retry",
  "decide",
  "subscribeChat",
  "subscribeStatus",
  "notices",
  "changes",
  "approvals",
  "expiredApprovals"
] as const
export type RpcTag = (typeof RPC_TAGS)[number]

export interface Transport {
  request(method: Method, path: string, body?: unknown): Promise<unknown>
  rpc(tag: RpcTag, payload?: unknown): Promise<unknown>
  /** Items arrive until the returned function is called. */
  stream(tag: RpcTag, payload: unknown, onItem: (item: unknown) => void): () => void
}

/** The engine refused or failed: `body` is what it said, when it said JSON. */
export class EngineError extends Error {
  constructor(
    message: string,
    readonly body: unknown
  ) {
    super(message)
    this.name = "EngineError"
  }
}

const parse = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

// The Rust side answers a failure with the engine's JSON body as text, or its own message.
const failure = (error: unknown): EngineError => {
  const text = error instanceof Error ? error.message : String(error)
  return new EngineError(text, parse(text))
}

const guarded = async <T>(run: () => Promise<T>): Promise<T> => {
  try {
    return await run()
  } catch (error) {
    throw failure(error)
  }
}

/** What a screen reads: each answer is decoded with the contract's schema through its JSON codec (the engine's JSON is Effect's: an absent optional field arrives as null), so a changed engine fails here, loudly. */
export function createClient(transport: Transport) {
  const read = <S extends Schema.Top>(schema: S, value: unknown): S["Type"] =>
    Schema.decodeUnknownSync(Schema.toCodecJson(schema as never))(value) as S["Type"]
  return {
    get: <S extends Schema.Top>(path: string, schema: S) =>
      guarded(async () => read(schema, await transport.request("GET", path))),
    post: <S extends Schema.Top>(path: string, body: unknown, schema: S) =>
      guarded(async () => read(schema, await transport.request("POST", path, body))),
    patch: <S extends Schema.Top>(path: string, body: unknown, schema: S) =>
      guarded(async () => read(schema, await transport.request("PATCH", path, body))),
    put: <S extends Schema.Top>(path: string, body: unknown, schema: S) =>
      guarded(async () => read(schema, await transport.request("PUT", path, body))),
    /** A removal that answers something. */
    delete: <S extends Schema.Top>(path: string, schema: S) =>
      guarded(async () => read(schema, await transport.request("DELETE", path))),
    remove: (path: string) => guarded(async () => void (await transport.request("DELETE", path))),
    rpc: <S extends Schema.Top>(tag: RpcTag, payload: unknown, schema: S) =>
      guarded(async () => read(schema, await transport.rpc(tag, payload))),
    /** A stream of decoded items; an item that does not decode goes to `onError` and the stream goes on. */
    stream: <S extends Schema.Top>(
      tag: RpcTag,
      payload: unknown,
      schema: S,
      onItem: (item: S["Type"]) => void,
      onError: (error: EngineError) => void = () => {}
    ) =>
      transport.stream(tag, payload, (raw) => {
        try {
          onItem(read(schema, raw))
        } catch (error) {
          onError(failure(error))
        }
      })
  }
}

export type Client = ReturnType<typeof createClient>

/** The zone this device's clock is in ("America/Sao_Paulo"): what makes "every day at 7" the person's 7. */
export const ownZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone
