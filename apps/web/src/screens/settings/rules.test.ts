import { expect, test } from "vitest"
import { fieldName, groupByDay, look, pager, sentence, span } from "./audit-rules"
import { checkAccent, applyAccent } from "./accent"
import { lineOf } from "./cli-rules"
import { canErase, canRestart, canStart, isChanging, ownWarns, picker, setLevel, toggleApp, withLent, withoutLent, MAX_LENT } from "./computer-rules"
import { paceOf, toneOf, windowLabel } from "./labels"
import { deviceCode, providerPage } from "./provider-data"
import { fold, find, rank, snippet, step } from "./search"
import type { AuditEntry } from "./types"

const entry = (over: Partial<AuditEntry>): AuditEntry => ({
  id: "1", at: 0, action: "agent.created", actor: { type: "user", id: "u" }, target: { type: "agent", id: "a", name: "Duda" }, outcome: "success", reason: null, changes: [], ...over
})

// ---- search (zorel-model search.rs tests)
test("folding drops case and accents", () => {
  expect(fold("São Paulo")).toBe("sao paulo")
  expect(fold("ÇÉÏÕ")).toBe("ceio")
})

test("a title ranks above a description and a word start above its middle", () => {
  const found = rank("Manter este computador ativo", "Enquanto estiver na tomada, ele não entra em repouso", "TOMADA")!
  expect(found.rank).toBe(2)
  expect(found.inTitle).toBeNull()
  expect(found.inHint).not.toBeNull()
  expect(rank("Notificações", "", "notifica")?.rank).toBe(4)
  expect(rank("Desktop notifications", "", "otif")?.rank).toBe(3)
  expect(rank("Language", "Pick one", "ick")?.rank).toBe(1)
  expect(rank("Language", "", "zzz")).toBeNull()
  expect(rank("Language", "", "  ")).toBeNull()
})

test("a word start is marked before an earlier match inside a word", () => {
  const hint = "atom, tomada"
  expect(rank("", hint, "tom")?.inHint).toEqual({ start: 6, end: 9 })
  const title = "Ação rápida"
  const found = rank(title, "", "rapida")!.inTitle!
  expect(title.slice(found.start, found.end)).toBe("rápida")
})

test("a snippet starts near a late match and the arrows wrap", () => {
  const text = "Enquanto estiver ligado na energia, ele não entra em repouso quando ocioso"
  const at = text.indexOf("repouso")
  const s = snippet(text, { start: at, end: at + 7 }, 24)
  expect(s.text.startsWith("…")).toBe(true)
  expect(s.text.slice(s.range.start, s.range.end)).toBe("repouso")
  expect(step(null, 3, true)).toBe(0)
  expect(step(null, 3, false)).toBe(2)
  expect(step(2, 3, true)).toBe(0)
  expect(step(0, 3, false)).toBe(2)
  expect(step(0, 0, true)).toBeNull()
})

test("the search finds sections, settings and providers, and hides Team off a team server", () => {
  const sections = [{ id: "general", name: "General" }, { id: "team", name: "Team" }, { id: "providers", name: "Providers" }]
  const open = find("team", { sections, team: false })
  expect(open.some((f) => f.section === "team")).toBe(false)
  const team = find("team", { sections, team: true })
  expect(team[0]?.section).toBe("team")
  const providers = find("claude", { sections, team: false })
  expect(providers.some((f) => f.provider === "claude" && f.section === "providers")).toBe(true)
  expect(find("", { sections, team: false })).toEqual([])
})

test("search offers the password change under Profile when the section is available", () => {
  const sections = [{ id: "profile", name: "Profile" }]
  expect(find("change password", { sections, team: true })[0]).toMatchObject({ section: "profile", anchor: "Sign-in password" })
  expect(find("change password", { sections: [], team: true })).toEqual([])
})

// ---- accent (zorel-model prefs.rs tests)
test("an accent is lower-case hex and white text must read on it", () => {
  expect(checkAccent("")).toEqual({ ok: true, hex: "" })
  expect(checkAccent("7C3AED")).toEqual({ ok: true, hex: "#7c3aed" })
  expect(checkAccent("#ffffff")).toEqual({ ok: false, refusal: "contrast" })
  expect(checkAccent("#nothex")).toEqual({ ok: false, refusal: "format" })
  expect(checkAccent("#12345")).toEqual({ ok: false, refusal: "format" })
})

test("an accent sets every accent token and the default puts them back", () => {
  const root = document.createElement("div")
  applyAccent("#7c3aed", root)
  expect(root.style.getPropertyValue("--color-accent")).toBe("#7c3aed")
  expect(root.style.getPropertyValue("--color-accent-hover")).toContain("86%")
  applyAccent("", root)
  expect(root.style.getPropertyValue("--color-accent")).toBe("")
})

// ---- providers and CLIs
test("a device code is found among the words the CLI prints", () => {
  expect(deviceCode("Open the page and enter ABCD-1234 there.")).toBe("ABCD-1234")
  expect(deviceCode("code: K7Q4-M2XB7")).toBe("K7Q4-M2XB7")
  expect(deviceCode("https://example.com/login?code=1")).toBeNull()
  expect(deviceCode("abcd-1234 is lower case")).toBeNull()
})

test("a provider's page is found by its id, its sign-in or its harness", () => {
  expect(providerPage("codex")).toBe("chatgpt")
  expect(providerPage("claude-cli")).toBe("claude")
  expect(providerPage("nope")).toBeNull()
})

test("a CLI says what the move is by its keeper and version", () => {
  const cli = (version: string | null, latest: string | null, keeper: "self" | "zorel" | "you", update: boolean, behind: boolean) => lineOf({ version, latest, keeper, update, behind })
  expect(lineOf({ version: null, latest: "1.0", keeper: "zorel", update: false, behind: false })).toBe("notInstalled")
  expect(cli("1.0", "1.0", "self", false, false)).toBe("selfUpdates")
  expect(cli("1.0", "1.1", "zorel", true, false)).toBe("updateAvailable")
  expect(cli("1.0", "1.1", "you", false, true)).toBe("yoursBehind")
  expect(cli("1.1", "1.1", "you", false, false)).toBe("yours")
  expect(cli("1.1", "1.1", "zorel", false, false)).toBe("upToDate")
  expect(cli("1.1", null, "zorel", false, false)).toBe("latestUnknown")
})

test("a limit window reads by its id, and a burn that empties it early is a warning", () => {
  expect(windowLabel("five_hour")).toBe("5-hour")
  expect(windowLabel("2880m")).toBe("2-day")
  expect(windowLabel("model:Opus")).toBe("Opus")
  const now = 1_000_000_000_000
  const resets = now + 150 * 60_000 // half of the 5-hour window is gone
  expect(toneOf(paceOf("five_hour", 65, resets, now))).toBe("warning")
  expect(toneOf(paceOf("five_hour", 80, resets, now))).toBe("critical")
  expect(toneOf(paceOf("five_hour", 20, resets, now))).toBe("ok")
  expect(toneOf(paceOf("five_hour", 96, resets, now))).toBe("critical")
})

// ---- computer (zorel-model computer.rs tests)
test("a host or a container without an engine is warned about", () => {
  expect(ownWarns("host", null)).toBe(true)
  expect(ownWarns("container", null)).toBe(false)
  expect(ownWarns("container", { engine: "podman", problem: null })).toBe(false)
  expect(ownWarns("container", { engine: null, problem: "x" })).toBe(true)
  expect(ownWarns("none", { engine: null, problem: null })).toBe(false)
})

test("each state offers only what it can do", () => {
  expect(canStart("off") && canStart("stopped") && !canStart("running")).toBe(true)
  expect(canRestart("running") && canRestart("stopped") && !canRestart("off")).toBe(true)
  expect(!canErase("off") && canErase("unavailable") && canErase("pulling")).toBe(true)
  expect(isChanging("pulling") && isChanging("starting") && !isChanging("running") && !isChanging("off")).toBe(true)
})

test("folders are added once, trimmed and up to the limit", () => {
  const lent = ["/Users/me/site"]
  expect(withLent(lent, "  /Users/me/notes ")).toEqual(["/Users/me/site", "/Users/me/notes"])
  expect(withLent(lent, "/Users/me/site")).toBeNull()
  expect(withLent(lent, "   ")).toBeNull()
  expect(withLent(Array.from({ length: MAX_LENT }, (_, i) => `/p/${i}`), "/p/new")).toBeNull()
  expect(withoutLent(lent, "/Users/me/site")).toEqual([])
})

test("an app is toggled read only by name without case, and a level changes only the app named", () => {
  const apps = [{ name: "Notes", level: "use" as const }]
  expect(toggleApp(apps, "calendar")).toEqual([{ name: "Notes", level: "use" }, { name: "calendar", level: "read" }])
  expect(toggleApp(apps, " notes ")).toEqual([])
  expect(toggleApp(apps, "x".repeat(101))).toBeNull()
  expect(toggleApp(apps, "  ")).toBeNull()
  const two = [{ name: "Notes", level: "read" as const }, { name: "Mail", level: "read" as const }]
  expect(setLevel(two, "MAIL", "use")).toEqual([{ name: "Notes", level: "read" }, { name: "Mail", level: "use" }])
})

test("the picker lists open apps first, once, and offers an unlisted name", () => {
  const running = ["Spotify", "notes"]
  const installed = ["Notes", "Calendar", "Spotify"]
  const chosen = [{ name: "calendar", level: "read" as const }]
  const all = picker(running, installed, chosen, "")
  expect(all.rows.map((r) => r.name)).toEqual(["Notes", "Spotify", "Calendar"])
  expect(all.rows.map((r) => r.open)).toEqual([true, true, false])
  expect(all.rows[2]?.chosen).toBe(true)
  expect(all.typed).toBeNull()
  const searched = picker(running, installed, chosen, "  CAL ")
  expect(searched.rows).toHaveLength(1)
  expect(searched.typed).toBe("CAL")
  expect(picker(running, installed, chosen, "calendar").typed).toBeNull()
  expect(picker(running, installed, chosen, "Figma")).toEqual({ rows: [], typed: "Figma" })
})

// ---- audit
test("an action has a sentence in the catalog or shows as recorded", () => {
  expect(sentence(entry({}))).toBe("Created the agent Duda")
  expect(sentence(entry({ action: "thing.happened" }))).toBe("thing.happened")
  expect(fieldName("accountId")).toBe("Account")
  expect(fieldName("zzz")).toBe("zzz")
})

test("a span of days runs from the start of the first to the end of the last", () => {
  expect(span(null)).toEqual({})
  const one = span({ first: "2026-03-10", last: "2026-03-10" })
  expect(new Date(one.from!).getHours()).toBe(0)
  expect(new Date(one.to!).getDate()).toBe(11)
  const two = span({ first: "2026-03-10", last: "2026-03-12" })
  expect(new Date(two.to!).getDate()).toBe(13)
})

test("entries group by day: today, yesterday, then dates", () => {
  const now = new Date(2026, 2, 12, 15).getTime()
  const at = (d: number, h: number) => new Date(2026, 2, d, h).getTime()
  const groups = groupByDay([entry({ id: "1", at: at(12, 14) }), entry({ id: "2", at: at(12, 9) }), entry({ id: "3", at: at(11, 20) }), entry({ id: "4", at: at(2, 8) })], now)
  expect(groups.map((g) => [g.day, g.entries.length])).toEqual([["Today", 2], ["Yesterday", 1], [expect.stringContaining("2026"), 1]])
})

test("a failed or destructive entry is danger, a creation success, and the icon is the resource's", () => {
  expect(look(entry({ outcome: "denied" })).tone).toBe("danger")
  expect(look(entry({ action: "agent.deleted" }))).toEqual({ glyph: "agent", tone: "danger" })
  expect(look(entry({ action: "mcp_server.added" }))).toEqual({ glyph: "connector", tone: "success" })
  expect(look(entry({ action: "api_key.set" })).glyph).toBe("key")
  expect(look(entry({ action: "team.created" })).glyph).toBe("team")
  expect(look(entry({ action: "agent.updated" })).tone).toBe("neutral")
})

test("the pager counts pages and the shown range", () => {
  expect(pager(120, 50, 1, 50)).toEqual({ pages: 3, first: 51, last: 100 })
  expect(pager(0, 50, 0, 0).pages).toBe(1)
})
