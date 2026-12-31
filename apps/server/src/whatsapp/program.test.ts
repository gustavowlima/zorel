// The real program over the real protocol, as far as it goes without a phone: it never connects. Runs where it was built
// (bun apps/server/scripts/whatsapp.ts).
import { BunServices } from "@effect/platform-bun"
import { expect, test } from "bun:test"
import { Effect, Option } from "effect"
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { openLink, WhatsAppProgram } from "./program"

const command = Effect.runSync(WhatsAppProgram)()

test.skipIf(!command)("the program answers as the server expects, and keeps its session to itself", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-whatsapp-"))
  const file = join(dir, "n.db")
  const heard: unknown[] = []
  try {
    await Effect.runPromise(
      Effect.gen(function* () {
        const link = yield* openLink(command!, file, (e) => Effect.sync(() => void heard.push(e)))
        const code = (ask: Effect.Effect<unknown, { code: string }>) => Effect.match(ask, { onFailure: (e) => e.code, onSuccess: () => "ok" })
        expect(yield* code(link.connect(false))).toBe("not_linked")
        expect(yield* code(link.send("5511@s.whatsapp.net", "3EB0", "hi"))).toBe("not_connected")
        expect(yield* code(link.send("1-2@g.us", "3EB0", "hi"))).toBe("bad_request")
        expect(yield* code(link.typing("5511@s.whatsapp.net", true))).toBe("not_connected")
        expect(yield* link.contacts).toEqual([])
        expect(yield* link.logout).toBe(false)
        expect(Option.isNone(yield* Effect.timeoutOption(link.ended, "50 millis"))).toBe(true)
      }).pipe(Effect.scoped, Effect.provide(BunServices.layer))
    )
    expect(heard).toEqual([{ method: "ready", params: { protocol: 1 } }])
    if (process.platform !== "win32") expect(statSync(file).mode & 0o077).toBe(0)
    expect(existsSync(file)).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
