// The rules behind the memory screens, with the Rust screen's tests that check them (apps/desktop/src/screens/memory/tests.rs).
import { describe, expect, test } from "vitest"
import { t } from "@zorel/i18n"
import { buildGroups, connectOptions, DAY_MS, destinations, isStale, justLearned, ownerFilter, ownerName, ownersOf, pageText, refusalNote, scopeLabel, shownPages, teachScope } from "./rules"
import type { MapData, Memory, Owners, Page, Point } from "./types"

const NOW = 1_800_000_000_000
const fact = (id: string, scope: string, origin: "auto" | "manual", state: Memory["state"], over: Partial<Memory> = {}): Memory =>
  ({ id, scope, kind: "fact", title: "", text: `fact ${id}`, state, origin, chatId: null, createdAt: NOW, confirmedAt: NOW, ...over }) as Memory
const owners: Owners = { agents: [{ id: "a1", name: "Duda", archivedAt: null }], projects: [{ id: "p1", name: "Zorel" }], chats: [] }

describe("facts", () => {
  test("the strip counts only active facts not confirmed in sixty days", () => {
    expect(isStale(fact("a", "user", "auto", "active", { confirmedAt: NOW - 61 * DAY_MS }), NOW)).toBe(true)
    expect(isStale(fact("a", "user", "auto", "active", { confirmedAt: NOW - 59 * DAY_MS }), NOW)).toBe(false)
    expect(isStale(fact("a", "user", "auto", "pending", { confirmedAt: NOW - 90 * DAY_MS }), NOW)).toBe(false)
  })

  test("a fact an agent kept today has Undo and the person's own does not", () => {
    expect(justLearned(fact("a", "user", "auto", "active"), NOW)).toBe(true)
    expect(justLearned(fact("a", "user", "manual", "active"), NOW)).toBe(false)
    expect(justLearned(fact("a", "user", "auto", "active", { createdAt: NOW - 3 * DAY_MS }), NOW)).toBe(false)
  })

  test("teach and the filter read the tab", () => {
    expect(teachScope("all")).toBe("user")
    expect(teachScope("user")).toBe("user")
    expect(teachScope("project:p1")).toBe("project:p1")
    expect(ownerFilter("all")).toBeNull()
    expect(ownerFilter("forgotten")).toBeNull()
    expect(ownerFilter("project:p1")).toBe("project:p1")
  })

  test("a refused change names its cause", () => {
    expect(refusalNote("Conflict")).toBe(t("knowledge.sameText"))
    expect(refusalNote(undefined)).toBe(t("knowledge.saveFailed"))
  })

  test("a removed project or agent reads Removed, never its id", () => {
    expect(scopeLabel("project:p1", owners)).toBe(t("scope.project", { name: "Zorel" }))
    expect(scopeLabel("project:gone", owners)).toBe(t("scope.unknown"))
    expect(scopeLabel("agent:gone", owners)).toBe(t("scope.unknown"))
    expect(ownerName("agent:a1", owners)).toBe(t("memory.notesOf", { name: "Duda" }))
  })

  test("a fact can go anywhere but where it is, and never to a built-in agent", () => {
    const withBuiltin: Owners = { ...owners, agents: [...owners.agents, { id: "z", name: "Zorel", builtin: "installer", archivedAt: null }] }
    expect(destinations("user", withBuiltin)).toEqual(["project:p1", "agent:a1"])
    expect(destinations("project:p1", withBuiltin)).toEqual(["user", "agent:a1"])
  })
})

describe("the groups of a tab", () => {
  const facts = [
    fact("you", "user", "manual", "active"),
    fact("p1a", "project:p1", "manual", "active"),
    fact("p1b", "project:p1", "manual", "active"),
    fact("p1c", "project:p1", "manual", "active"),
    fact("p1d", "project:p1", "manual", "active"),
    fact("note", "agent:a1", "manual", "active"),
    fact("gone", "user", "manual", "forgotten")
  ]

  test("All: one group per owner, three facts at most, See all for the owner with more, no forgotten", () => {
    const groups = buildGroups([...facts, fact("p1e", "project:p1", "manual", "active")], "all", "", NOW, owners)
    expect(groups.map((g) => g.key)).toEqual(["user", "project:p1", "agent:a1"])
    expect(groups[1]!.facts).toHaveLength(3)
    expect(groups[1]!.more).toEqual({ scope: "project:p1", count: 5 })
    expect(buildGroups(facts, "all", "", NOW, owners)[1]).toMatchObject({ facts: { length: 4 }, more: null }) // one more row than the limit is shown
    expect(groups.flatMap((g) => g.facts).some((f) => f.id === "gone")).toBe(false)
  })

  test("an owner's tab lists all its facts and nobody else's", () => {
    const groups = buildGroups(facts, "project:p1", "", NOW, owners)
    expect(groups.flatMap((g) => g.facts)).toHaveLength(4)
  })

  test("an owner's facts are grouped by pinned, learned today and others", () => {
    const mine = [
      fact("pinned", "user", "manual", "active", { essential: true }),
      fact("today", "user", "auto", "active"),
      fact("older", "user", "auto", "active", { createdAt: NOW - 3 * DAY_MS })
    ]
    expect(buildGroups(mine, "user", "", NOW, owners).map((g) => g.key)).toEqual(["always", "today", "others"])
  })

  test("pinned facts come first on All", () => {
    const mine = [fact("a", "user", "manual", "active"), fact("b", "user", "manual", "active", { essential: true })]
    expect(buildGroups(mine, "all", "", NOW, owners)[0]!.facts.map((f) => f.id)).toEqual(["b", "a"])
  })

  test("Forgotten lists the forgotten and the search narrows every tab", () => {
    expect(buildGroups(facts, "forgotten", "", NOW, owners)[0]!.facts.map((f) => f.id)).toEqual(["gone"])
    expect(buildGroups(facts, "all", "P1B", NOW, owners).flatMap((g) => g.facts.map((f) => f.id))).toEqual(["p1b"])
  })

  test("the owners are the projects, then the agents' notes, none of them forgotten", () => {
    expect(ownersOf([...facts, fact("x", "project:a", "auto", "forgotten")])).toEqual(["project:p1", "agent:a1"])
  })
})

describe("pages", () => {
  const page = (id: string, title: string, body: string, over: Partial<Page> = {}): Page => ({ id, scope: "user", title, body, pinned: false, updatedAt: 0, createdAt: 0, ...over }) as Page

  test("search reads the title and the text; pinned first, then newest", () => {
    const pages = [page("deploy", "Deploy notes", "Run the migrations first", { updatedAt: 1 }), page("retro", "Retro", "The team liked the checklist", { updatedAt: 2 }), page("pin", "Pinned", "x", { pinned: true })]
    expect(shownPages(pages, "migrations", "").map((p) => p.id)).toEqual(["deploy"])
    expect(shownPages(pages, "", "").map((p) => p.id)).toEqual(["pin", "retro", "deploy"])
    expect(shownPages(pages, "", "project:p1")).toEqual([])
  })
})

test("a page whose text opens with its own title reads it once", () => {
  expect(pageText({ title: "Deploy", body: "# Deploy\n\nRun it" })).toBe("Run it")
  expect(pageText({ title: "Deploy", body: "# Steps\n\nRun it" })).toBe("# Steps\n\nRun it")
  expect(pageText({ title: "Deploy", body: "" })).toBe("")
})

describe("the map's connect offer", () => {
  const point = (id: string, scope: string, name: string, weight = 1): Point => ({ id, scope, name, type: "concept", weight, facts: 1, pending: 0, memoryIds: [] })
  const me = point("me", "project:a", "Billing service")
  const links: MapData["links"] = [{ a: "me", b: "linked", rel: "", bridge: true }]

  test("other projects' points, the ones sharing a word first, never yours, its owner's or already linked", () => {
    const all = [me, point("mine", "project:a", "Own"), point("you", "user", "Yours"), point("linked", "project:b", "Linked"), point("heavy", "project:b", "Heavy", 9), point("share", "project:b", "Billing")]
    expect(connectOptions(me, links, all).map((p) => p.id)).toEqual(["share", "heavy"])
  })

  test("thirty at most", () => {
    const many = Array.from({ length: 40 }, (_, i) => point(`p${i}`, "project:b", `Point ${i}`))
    expect(connectOptions(me, [], many)).toHaveLength(30)
  })
})
