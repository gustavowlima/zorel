import { expect, test } from "bun:test"
import { Effect, Fiber, Layer } from "effect"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { signInLink, Accounts, answerable, antigravityFileStatus } from "./accounts"
import { DataDir } from "#server/storage/data-dir"
import { Store } from "#server/db"
import { antigravityLoginFile } from "#server/engines"

test("An extra Antigravity account is signed in when its folder holds agy's login file, named by its e-mail", () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-agy-account-"))
  expect(antigravityFileStatus(dir)).toEqual({ loggedIn: false, identity: null })
  const file = antigravityLoginFile(dir)
  mkdirSync(join(file, ".."), { recursive: true })
  writeFileSync(file, JSON.stringify({ auth_method: "oauth-personal", id_token_email: "someone@example.com", token: "secret" }))
  expect(antigravityFileStatus(dir)).toEqual({ loggedIn: true, identity: "someone@example.com" })
  writeFileSync(file, "not json")
  expect(antigravityFileStatus(dir)).toEqual({ loggedIn: false, identity: null })
})

test("the sign-in link is read without the terminal codes around it, and only once it is whole", () => {
  expect(signInLink("Open this link\r\n   \x1b[94mhttps://auth.example/device\x1b[0m\r\n")).toBe("https://auth.example/device") // Codex: colored
  for (const end of ["\x07", "\x1b\\"]) expect(signInLink(`visit:\r\n\x1b]8;;https://a.example/x?z-1${end}https://a.example/x?z-1\x1b]8;;${end}\r\nPaste code`)).toBe("https://a.example/x?z-1") // Claude Code: a hyperlink
  expect(signInLink("visit https://a.exam")).toBeNull()
  expect(signInLink("visit https://a.example/x", true)).toBe("https://a.example/x")
})

// Stand-ins for the CLIs, first on the PATH: each signs in when told to, and says so when asked.
const withClis = async <A, E>(test: (o: { dir: string; accounts: Accounts["Service"] }) => Effect.Effect<A, E>) => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-accounts-"))
  const bin = join(dir, "bin")
  mkdirSync(bin)
  const program = (name: string, body: string) => {
    writeFileSync(join(bin, name), `#!/bin/sh\ncd "${dir}"\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  program("claude", `case "$*" in
"auth status --json") echo asked >> asked; if [ -f claude-mute ]; then echo "keychain timed out" >&2; exit 1; elif [ -f claude-in ]; then echo '{"loggedIn":true,"email":"ana@example.com","subscriptionType":"max"}'; else echo '{"loggedIn":false}'; fi ;;
"auth login --claudeai") echo "Open https://claude.example/sign-in"; echo $$ > claude-pid; while [ ! -f claude-go ]; do sleep 0.05; done; touch claude-in ;;
esac`)
  program("agy", `case "$1" in
models) if [ -f agy-in ]; then printf 'gemini-x\tGemini X\n'; else echo "signed out"; exit 1; fi ;;
acp) printf 'Go to \\033]8;;https://google.example/code\\007\\033[94mhttps://google.example/code\\033[0m\\033]8;;\\007\\n'; read -r code; echo "$code" > agy-code; touch agy-in ;;
*) printf 'Gemini models\\tWeekly Limit Remaining\\t75%%\\t2027-01-01T00:00:00Z\\n' ;;
esac`)
  const path = process.env.PATH
  process.env.PATH = [bin, path].join(delimiter)
  try {
    const services = Layer.provide(Accounts.layer, Layer.mergeAll(Store.layer(join(dir, "zorel.db")), DataDir.layer(dir)))
    return await Effect.runPromise(Effect.flatMap(Accounts, (accounts) => test({ dir, accounts })).pipe(Effect.provide(services), Effect.scoped))
  } finally {
    process.env.PATH = path
  }
}
const until = (ready: () => boolean) => Effect.gen(function* () {
  for (let i = 0; !ready() && i < 200; i++) yield* Effect.sleep("25 millis")
})
const named = (accounts: Accounts["Service"], id: string) => Effect.map(accounts.list, (all) => all.find((a) => a.id === id)!)
const gone = (pid: number) => {
  try {
    process.kill(pid, 0)
    return false
  } catch {
    return true
  }
}

test.skipIf(process.platform === "win32")("a sign-in gives its link at once, goes on when the screen closes, and then says who it is", () =>
  withClis(({ dir, accounts }) =>
    Effect.gen(function* () {
      expect(yield* named(accounts, "claude-default")).toMatchObject({ loggedIn: false, identity: null, loggingIn: false })
      const screen = yield* Effect.forkChild(accounts.login("claude-default"))
      expect(yield* Fiber.join(screen)).toEqual({ url: "https://claude.example/sign-in" })
      expect(yield* accounts.login("claude-default")).toBe("busy")
      expect((yield* named(accounts, "claude-default")).loggingIn).toBe(true)
      writeFileSync(join(dir, "claude-go"), "")
      yield* until(() => existsSync(join(dir, "claude-in")))
      for (let i = 0; (yield* named(accounts, "claude-default")).loggingIn && i < 200; i++) yield* Effect.sleep("25 millis")
      expect(yield* named(accounts, "claude-default")).toMatchObject({ loggedIn: true, identity: "ana@example.com · max" })
      const asked = () => Bun.file(join(dir, "asked")).text()
      const before = yield* Effect.promise(asked)
      yield* accounts.list
      expect(yield* Effect.promise(asked)).toBe(before) // remembered: the CLI isn't asked on every look
    })
  )
)

test.skipIf(process.platform === "win32")("a sign-in that waits for a pasted code shows again, and takes the code", () =>
  withClis(({ dir, accounts }) =>
    Effect.gen(function* () {
      const first = yield* accounts.login("antigravity-default")
      expect(first).toMatchObject({ url: "https://google.example/code" })
      expect(yield* accounts.login("antigravity-default")).toMatchObject({ url: "https://google.example/code", output: expect.stringContaining("Go to") })
      expect(yield* accounts.answer("antigravity-default", " 4/abc ")).toBe(true)
      yield* until(() => existsSync(join(dir, "agy-in")))
      for (let i = 0; (yield* named(accounts, "antigravity-default")).loggingIn && i < 200; i++) yield* Effect.sleep("25 millis")
      expect((yield* Effect.promise(() => Bun.file(join(dir, "agy-code")).text())).trim()).toBe("4/abc")
      expect((yield* named(accounts, "antigravity-default")).loggedIn).toBe(true)
      expect(yield* accounts.answer("antigravity-default", "late")).toBe(false)
    })
  )
)

test.skipIf(process.platform === "win32")("closing Zorel ends a sign-in left open", async () => {
  const pid = await withClis(({ dir, accounts }) =>
    Effect.gen(function* () {
      yield* accounts.login("claude-default")
      yield* until(() => existsSync(join(dir, "claude-pid")))
      return Number(yield* Effect.promise(() => Bun.file(join(dir, "claude-pid")).text()))
    })
  )
  for (let i = 0; !gone(pid) && i < 100; i++) await Bun.sleep(20)
  expect(gone(pid)).toBe(true)
})

test.skipIf(process.platform === "win32")("a turn's notice of one window doesn't pass for a reading of them all", () =>
  withClis(({ accounts }) =>
    Effect.gen(function* () {
      const id = "antigravity-default"
      yield* accounts.observe(id, [{ id: "seven_day", usedPercent: 95, resetsAt: null }])
      const windows = (a: { usage: { windows: ReadonlyArray<{ id: string }> } | null } | undefined) => a?.usage?.windows.map((w) => w.id)
      expect(windows(yield* accounts.refreshLimits(id))).toEqual(["10080m:Gemini"])
      // Read in full a moment ago: the next look keeps it, with what a turn said since.
      yield* accounts.observe(id, [{ id: "seven_day", usedPercent: 96, resetsAt: null }])
      expect(windows(yield* accounts.refreshLimits(id))).toEqual(["10080m:Gemini", "seven_day"])
    })
  )
)

test.skipIf(process.platform === "win32")("a status check with no answer is not a sign-out: only the CLI saying so is", () =>
  withClis(({ dir, accounts }) =>
    Effect.gen(function* () {
      expect(yield* accounts.signedOut("claude-default")).toBe(true) // it says so
      writeFileSync(join(dir, "claude-go"), "")
      yield* accounts.login("claude-default")
      for (let i = 0; !(yield* named(accounts, "claude-default")).identity && i < 200; i++) yield* Effect.sleep("25 millis")
      expect(accounts.signedInAt("claude-default")).toBeGreaterThan(0)
      writeFileSync(join(dir, "claude-mute"), "")
      expect(yield* accounts.signedOut("claude-default")).toBe(false)
      expect((yield* named(accounts, "claude-default")).loggedIn).toBe(true) // the list neither
    })
  )
)

test("a subscription's models are available only while one of its accounts is signed in", () => {
  const model = (id: string, available = true) => ({ id, provider: id.split("/")[0]!, kind: "subscription" as const, available, hint: "" })
  const models = [model("claude-cli/opus"), model("codex-cli/default"), model("antigravity/x", false), model("ollama/llama")]
  const got = answerable(models, [{ provider: "claude", loggedIn: false }, { provider: "codex", loggedIn: false }, { provider: "codex", loggedIn: true }, { provider: "antigravity", loggedIn: true }])
  expect(got.map((m) => m.available)).toEqual([false, true, false, true])
})
