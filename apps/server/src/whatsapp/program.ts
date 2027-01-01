// One number's connection to WhatsApp, held by a program of its own (native/whatsapp). This file is the only one that knows
// there is a program: the rest works with a Link, which another way into WhatsApp could be as well.
import { Context, Data, Effect, Option, Schema } from "effect"
import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { openRpc, type RpcError } from "#server/engines/rpc"
import { CODES, type Code, Contacts, LinkEvent } from "./protocol"

/** A fixed word and nothing more: a program's or a library's own text can carry a phone number. */
export class LinkFailed extends Data.TaggedError("LinkFailed")<{ readonly code: Code }> {}

const BINARY = process.platform === "win32" ? "zorel-whatsapp.exe" : "zorel-whatsapp"
/** How to start the program; undefined when it isn't on this computer. Packaged, ZOREL_WHATSAPP says where it is; from the source, scripts/whatsapp.ts puts it in dist. */
export const WhatsAppProgram = Context.Reference<() => ReadonlyArray<string> | undefined>("WhatsAppProgram", {
  defaultValue: () => () => {
    const path = process.env.ZOREL_WHATSAPP ?? join(import.meta.dir, "../../dist/whatsapp", BINARY)
    return existsSync(path) ? [path] : undefined
  }
})

// It needs the network and nothing of ours: no key in the server's environment reaches it.
const ENV = ["SystemRoot", "TEMP", "TMP", "TMPDIR", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "SSL_CERT_FILE", "SSL_CERT_DIR"]
const env = () => Object.fromEntries(ENV.flatMap((name) => (process.env[name] ? [[name, process.env[name]]] : [])))

const REQUEST_MS = 20_000
const SEND_MS = 75_000 // the program gives up after 60 s and says so
const codeOf = (e: RpcError): Code => (e.gone ? "gone" : (CODES.find((c) => c === e.message) ?? "unconfirmed"))
const decode = Schema.decodeUnknownOption(LinkEvent)

/** Starts the program over a session file, in the caller's scope. Events come one at a time, in order. */
export const openLink = Effect.fnUntraced(function* (command: ReadonlyArray<string>, file: string, onEvent: (e: LinkEvent) => Effect.Effect<void>) {
  const rpc = yield* openRpc([...command, "-db", file], {
    cwd: dirname(file),
    env: env(),
    name: "zorel-whatsapp",
    timeoutMs: REQUEST_MS,
    onNotification: (method, params) => Option.match(decode({ method, params }), { onNone: () => Effect.logWarning("whatsapp: an event it doesn't know"), onSome: onEvent })
  }).pipe(Effect.mapError(() => new LinkFailed({ code: "gone" })))
  const ask = (method: string, params: unknown, timeoutMs?: number) => Effect.mapError(rpc.request(method, params, timeoutMs), (e) => new LinkFailed({ code: codeOf(e) }))
  const answered = <A>(shape: Schema.Codec<A, unknown>, answer: unknown) => Effect.mapError(Schema.decodeUnknownEffect(shape)(answer), () => new LinkFailed({ code: "failed" }))
  return {
    /** `link`: with no phone linked, start linking one; else that fails with not_linked. The outcome comes as events. */
    connect: (link: boolean) => Effect.asVoid(ask("connect", { link })),
    /** Unlinks and erases the session; whether WhatsApp was told. */
    logout: Effect.flatMap(ask("logout", {}), (r) => Effect.map(answered(Schema.Struct({ told: Schema.Boolean }), r), (a) => a.told)),
    send: (chat: string, id: string, text: string) => Effect.asVoid(ask("send", { chat, id, text }, SEND_MS)),
    typing: (chat: string, on: boolean) => Effect.asVoid(ask("typing", { chat, on })),
    /** The recording of a voice message that came since the program started. */
    audio: (chat: string, id: string) => Effect.flatMap(ask("audio", { chat, id }, SEND_MS), (r) => Effect.map(answered(Schema.Struct({ data: Schema.String }), r), (a) => Buffer.from(a.data, "base64"))),
    contacts: Effect.flatMap(ask("contacts", {}), (r) => answered(Contacts, r)),
    ended: Effect.asVoid(rpc.ended)
  }
})
export type Link = Effect.Success<ReturnType<typeof openLink>>
