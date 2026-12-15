import { expect, test } from "bun:test"
import { join } from "node:path"
import { confinement, reachOf, ruleFor, SECRET_PATHS, TOOL_PATHS, within } from "./fs-scope.ts"

const home = "/Users/someone"
const data = join(home, "Library/Application Support/Zorel")
const reach = reachOf(data, "chat1", "agent1")
const box = (cwd: string, access: "workspace" | "ask" = "workspace") => confinement({ cwd, reach, access, home })
const mode = (b: ReturnType<typeof box>, path: string) => ruleFor(b.rules, path)?.mode

// Credentials a toolchain list must never open (each checked against every TOOL_PATHS entry and its parents).
const CREDENTIALS = [".ssh/id_rsa", ".aws/credentials", ".gnupg/private-keys-v1.d", ".config/gh/hosts.yml", ".config/gcloud/credentials.db", ".docker/config.json", ".netrc", ".npmrc", ".pypirc", ".kube/config", ".git-credentials", "Library/Keychains/login.keychain-db", ".claude/.credentials.json", "Library/Application Support/Google/Chrome/Default/Cookies"]

test("an agent's own folder lives under the data folder, one per agent; a chat with no agent has its own", () => {
  expect(reach.workDir).toBe(join(data, "agent-work/agent1"))
  expect(reach.filesDir).toBe(join(data, "attachments/chat1"))
  expect(reachOf("/d", "c9", undefined).workDir).toBe("/d/agent-work/chat-c9")
})

test("a normal project: the home, Zorel's data and the credentials are closed; the project, the agent's folder, attachments and tools are open", () => {
  const b = box(join(home, "dev/app"))
  expect(b.read.deny).toEqual(expect.arrayContaining([home, data, join(home, ".ssh")]))
  expect(b.read.allow).toEqual(expect.arrayContaining([join(home, "dev/app"), reach.workDir, reach.filesDir, ...TOOL_PATHS.map((p) => join(home, p))]))
  expect(b.write).toEqual(expect.arrayContaining([join(home, "dev/app"), reach.workDir]))
  expect(mode(b, join(home, "dev/app/src/a.ts"))).toBe("write")
  expect(mode(b, join(home, "dev/other/secret"))).toBe("hide") // another project in the home
  expect(mode(b, join(data, "zorel.db"))).toBe("hide")
  expect(mode(b, join(reach.workDir, "note"))).toBe("write") // narrower than the data folder that holds it
  expect(mode(b, join(reach.filesDir, "a.png"))).toBe("read")
  expect(mode(b, join(home, ".config/git/config"))).toBe("read") // git's part of ~/.config only
  expect(mode(b, join(home, ".config/gh/hosts.yml"))).toBe("hide")
  expect(mode(b, "/etc/hosts")).toBeUndefined() // outside the home: open to read (fs-scope.ts says so)
})

test("at ask the project reads but doesn't write; the agent's own folder writes at both", () => {
  const b = box(join(home, "dev/app"), "ask")
  expect(mode(b, join(home, "dev/app/a"))).toBe("read")
  expect(mode(b, join(reach.workDir, "a"))).toBe("write")
})

// The reviewer's case: Seatbelt applies the last rule, so `allow ~` after `deny ~/.ssh` re-opened it.
test("a project that holds the home (~, /Users) keeps Zorel's data and the credentials closed", () => {
  for (const cwd of [home, "/Users"]) {
    const b = box(cwd)
    expect(b.read.deny).not.toContain(home) // closing the home would close the project itself
    expect(mode(b, join(home, "notes.txt"))).toBe("write")
    for (const c of CREDENTIALS) expect([cwd, c, mode(b, join(home, c))]).toEqual([cwd, c, "hide"])
    expect(mode(b, join(data, "zorel.db"))).toBe("hide")
    expect(mode(b, join(reach.workDir, "x"))).toBe("write")
  }
})

test("a folder comes before what lies inside it, so applying the rules in order lets the narrowest win", () => {
  const rules = box(home).rules
  for (const [i, r] of rules.entries()) {
    for (const later of rules.slice(i + 1)) expect(within(later.path, r.path) && later.path !== r.path).toBe(false)
  }
  expect(new Set(rules.map((r) => r.path)).size).toBe(rules.length) // one rule per path
})

test("the same path open and closed stays closed (a project opened at Zorel's data folder)", () => {
  expect(mode(box(data), join(data, "zorel.db"))).toBe("hide")
})

test("no toolchain path opens a credential, and every credential folder is in SECRET_PATHS' reach", () => {
  for (const t of TOOL_PATHS) for (const c of CREDENTIALS) expect([t, c, within(join(home, t), join(home, c))]).toEqual([t, c, false])
  for (const c of CREDENTIALS) expect([c, SECRET_PATHS.some((s) => within(join(home, s), join(home, c)))]).toEqual([c, true])
  expect(TOOL_PATHS).not.toContain(".cache") // each tool's cache by name, never every app's
  expect(TOOL_PATHS).not.toContain("Library/Caches")
})
