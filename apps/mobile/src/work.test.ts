// Work's pure parts: replies that changed files, a unified diff read as lines, the project's files as folders, finding a
// file by name, what the reader opens, and git's conflicts.
import { expect, test } from "bun:test"
import type { Message, WorkspaceFile } from "@zorel/contracts"
import { askAgent, changeGroups, entriesIn, findFiles, isConflict, isMarkdown, isPicture, opensHere, parsePatch, READ_MAX_BYTES, shortFolder } from "./work.ts"

const reply = (over: Partial<Message>): Message =>
  ({ id: "m", chatId: "c", role: "assistant", agentId: "ana", text: "", model: null, error: null, steps: [], attachments: [], switches: [], turnId: null, changes: [], revertedAt: null, accountId: null, cost: null, inputTokens: 0, outputTokens: 0, durationMs: null, at: 0, ...over }) as Message

test("the replies that changed files, newest first, an undone one marked", () => {
  const groups = changeGroups([
    reply({ id: "1", turnId: "t1", at: 10, changes: [{ path: "a.ts", added: 1, removed: 0, status: "added" }] }),
    reply({ id: "2", turnId: "t2", at: 20, changes: [] }),
    reply({ id: "3", role: "user", turnId: "t3", at: 30, changes: [{ path: "b.ts", added: 1, removed: 0, status: "added" }] }),
    reply({ id: "4", turnId: "t4", at: 40, revertedAt: 50, changes: [{ path: "c.ts", added: 0, removed: 2, status: "deleted" }] })
  ])
  expect(groups.map((g) => [g.turnId, g.reverted])).toEqual([
    ["t4", true],
    ["t1", false]
  ])
})

test("a unified diff: lines with their numbers, headers out, the stretches between hunks counted", () => {
  const patch = [
    "diff --git a/src/a.ts b/src/a.ts",
    "index 1..2 100644",
    "--- a/src/a.ts",
    "+++ b/src/a.ts",
    "@@ -3,3 +3,3 @@",
    " const a = 1",
    "-const b = 2",
    "+const b = 3",
    " const c = 4",
    "@@ -30,2 +30,3 @@ function x() {",
    " return",
    "+// done",
    " }",
    "\\ No newline at end of file",
    ""
  ].join("\n")
  const blocks = parsePatch(patch)
  expect(blocks.map((b) => (b.kind === "gap" ? `gap ${b.count}` : `hunk ${b.lines.length}`))).toEqual(["gap 2", "hunk 4", "gap 24", "hunk 3"])
  const first = blocks[1]
  if (first?.kind !== "hunk") throw new Error("no hunk")
  expect(first.lines.map((l) => [l.kind, l.text, l.old, l.new])).toEqual([
    ["same", "const a = 1", 3, 3],
    ["del", "const b = 2", 4, undefined],
    ["add", "const b = 3", undefined, 4],
    ["same", "const c = 4", 5, 5]
  ])
  expect(parsePatch("")).toEqual([])
})

const files: WorkspaceFile[] = [
  { path: "README.md", status: null },
  { path: "src/app.ts", status: "modified" },
  { path: "src/pages/home.tsx", status: null },
  { path: "src/pages/Ação.tsx", status: "added" },
  { path: "docs/guide.md", status: null }
]

test("the project's files as folders: folders first, then files, by name", () => {
  expect(entriesIn(files, "").map((e) => `${e.kind}:${e.name}`)).toEqual(["folder:docs", "folder:src", "file:README.md"])
  expect(entriesIn(files, "src").map((e) => (e.kind === "folder" ? `folder:${e.name}(${e.count})` : `file:${e.name}`))).toEqual(["folder:pages(2)", "file:app.ts"])
  expect(entriesIn(files, "src/pages").map((e) => e.path)).toEqual(["src/pages/Ação.tsx", "src/pages/home.tsx"])
  expect(entriesIn(files, "nowhere")).toEqual([])
})

test("finding a file by name, accents and case aside, the closest first", () => {
  expect(findFiles(files, "acao").map((f) => f.path)).toEqual(["src/pages/Ação.tsx"])
  expect(findFiles(files, "md").map((f) => f.path)).toEqual(["README.md", "docs/guide.md"])
  expect(findFiles(files, "  ")).toEqual([])
})

test("what the reader opens, folders cut at the start, and the agent's ask", () => {
  expect(opensHere({ contents: "x", size: 10 })).toBe(true)
  expect(opensHere({ contents: null, size: 10 })).toBe(false)
  expect(opensHere({ contents: "x", size: READ_MAX_BYTES + 1 })).toBe(false)
  expect(isMarkdown("docs/Guide.MD")).toBe(true)
  expect(isMarkdown("src/app.ts")).toBe(false)
  expect(shortFolder("src/pages")).toBe("src/pages")
  expect(shortFolder("apps/site/src/features/settings/team/members")).toBe("…/settings/team/members")
  expect(askAgent("Ana", "no arquivo src/app.ts: ")).toBe("@Ana no arquivo src/app.ts: ")
})

test("the pictures the reader shows: raster types only, whatever the case", () => {
  expect(["img/logo.png", "a/B.JPG", "x.jpeg", "y.gif", "z.webp"].map(isPicture)).toEqual([true, true, true, true, true])
  expect(["icon.svg", "page.html", "a.png.txt", "img"].map(isPicture)).toEqual([false, false, false, false])
})

test("git's conflicts, in its own words", () => {
  expect(isConflict("CONFLICT (content): Merge conflict in src/app.ts")).toBe(true)
  expect(isConflict("error: failed to push some refs")).toBe(false)
})
