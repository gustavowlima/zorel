// A pretend WhatsApp program for tests: a real process speaking the real lines (native/whatsapp/PROTOCOL.md), whose other end is
// the test. No number, no network.
import { Layer } from "effect"
import { basename, join } from "node:path"
import { WhatsAppProgram } from "#server/whatsapp/program"

type Params = Record<string, unknown>
interface Request { readonly method: string; readonly params: Params }
/** What a request gets back: a result, a code to fail with, or nothing at all. */
type Reply = { readonly result: unknown } | { readonly code: string } | "silence"

/** One number's program, from start to end. */
export class Program {
  readonly asked: Request[] = []
  alive = true
  constructor(readonly number: string, private readonly write: (line: string) => void, readonly die: () => void) {}
  say(method: string, params: Params) {
    this.write(`${JSON.stringify({ method, params })}\n`)
  }
  /** The contact writes, or with `fromMe` the person does on their phone. */
  hears(chat: string, text: string, more: Params = {}) {
    this.say("message", { id: crypto.randomUUID(), chat, fromMe: false, at: Date.now(), kind: "text", text, ...more })
  }
  sent() {
    return this.asked.filter((r) => r.method === "send").map((r) => r.params as { chat: string; id: string; text: string })
  }
}

export function fakeWhatsapp() {
  const programs: Program[] = []
  /** Changes what a request gets back; undefined: the usual. */
  const on: { reply: (r: Request, p: Program) => Reply | undefined } = { reply: () => undefined }
  const usual = (method: string): Reply => ({ result: method === "contacts" ? [] : method === "logout" ? { told: true } : {} })
  const server = Bun.listen<{ left: string; program?: Program }>({
    hostname: "127.0.0.1",
    port: 0,
    socket: {
      open: (s) => {
        s.data = { left: "" }
      },
      close: (s) => {
        if (s.data.program) s.data.program.alive = false
      },
      data: (s, bytes) => {
        const lines = (s.data.left + bytes.toString()).split("\n")
        s.data.left = lines.pop()!
        for (const line of lines) {
          const m = JSON.parse(line)
          if (m.db) {
            const p = new Program(basename(m.db, ".db"), (out) => void s.write(out), () => void s.end())
            s.data.program = p
            programs.push(p)
            p.say("ready", { protocol: 1, version: "test", linked: false })
            continue
          }
          const p = s.data.program!
          const request = { method: m.method, params: m.params }
          p.asked.push(request)
          const reply = on.reply(request, p) ?? usual(m.method)
          if (reply !== "silence") s.write(`${JSON.stringify("code" in reply ? { id: m.id, error: { message: reply.code } } : { id: m.id, result: reply.result })}\n`)
        }
      }
    }
  })
  return {
    layer: Layer.succeed(WhatsAppProgram, () => [process.execPath, join(import.meta.dir, "whatsapp-relay.ts"), String(server.port)]),
    programs,
    /** The program running for a number now. */
    of: (number: string) => programs.findLast((p) => p.number === number && p.alive),
    on,
    stop: () => server.stop(true)
  }
}
