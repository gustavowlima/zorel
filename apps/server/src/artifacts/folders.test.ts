// Folders (spec 044): access matrix (who sees a folder, who may move into it, who may manage it), unique names, depth, cycles,
// delete-into-parent, and the list filter. A folder never changes who reads an artifact.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MAX_FOLDER_DEPTH } from "@zorel/contracts/artifact-folders"
import { Context, Effect, Exit, Layer, Scope } from "effect"
import { People } from "../access.ts"
import { Store } from "../db.ts"
import { buildArtifactService } from "./artifact-service.ts"
import { singleBackend } from "./blob-store/blob-store.ts"
import { diskBlobStore } from "./blob-store/disk.ts"
import { buildFolderService } from "./folders.ts"
import type { Principal } from "./service.ts"

const root = mkdtempSync(join(tmpdir(), "zorel-folders-"))
const ana: Principal = { type: "person", id: "ana", role: "member" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const dora: Principal = { type: "person", id: "dora", role: "member" }
const admin: Principal = { type: "person", id: "root", role: "admin" }
const agent: Principal = { type: "agent", id: "ag1", chatId: null }
let w!: ReturnType<typeof buildArtifactService> & { folders: ReturnType<typeof buildFolderService>; store: typeof Store.Service }
const scope = Scope.makeUnsafe()
beforeAll(async () => {
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  const d = { store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(undefined) }
  w = { store, folders: buildFolderService(d), ...buildArtifactService(d) }
})
afterAll(async () => {
  await Effect.runPromise(Scope.close(scope, Exit.void))
  rmSync(root, { recursive: true, force: true })
})
const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, { exists: () => true })))
const failure = async <A, E>(e: Effect.Effect<A, E>) => ((await Effect.runPromise(Effect.flip(e).pipe(Effect.provideService(People, { exists: () => true })))) as { _tag: string })._tag
const folder = (who: Principal, name: string, parentId: string | null = null) => run(w.folders.create(who, { name, parentId }))
const doc = (who: Principal, title = "Plano", folderId?: string) => run(w.writer.create(who, { kind: "document", title, ...(folderId && { folderId }) }))
const names = async (who: Principal) => (await run(w.folders.list(who))).map((f) => f.name)
const shareWith = (id: string, rows: Array<{ id: string; level: "view" | "comment" | "edit" }>) => run(w.writer.setShare(ana, id, { workspace: "none", agents: "none", rows: rows.map((r) => ({ subject: "person" as const, ...r })) }))

const shareFolder = (id: string, share: { workspace?: "none" | "view" | "comment" | "edit"; rows?: Array<{ id: string; level: "view" | "comment" | "edit" }> }) =>
  run(w.folders.setShare(ana, id, { workspace: share.workspace ?? "none", agents: "none", rows: (share.rows ?? []).map((r) => ({ subject: "person" as const, ...r })) }))
const accessIn = async (who: Principal, id: string) => (await run(w.folders.list(who))).find((f) => f.id === id)?.access

test("a folder is private by default: nobody else sees it, and what is filed inside stays as private as it was", async () => {
  const mine = await folder(ana, "Ana only")
  expect(mine.canManage).toBe(true)
  expect(mine.access).toBe("edit")
  const d = await doc(ana, "Secret", mine.id)
  expect(await names(caio)).not.toContain("Ana only")
  expect(await names(agent)).not.toContain("Ana only")
  expect(await failure(w.reader.get(caio, d.id))).toBe("artifact.not_found")
  expect(await failure(w.folders.rename(caio, mine.id, "x"))).toBe("folder.not_found")
  expect(await failure(w.folders.create(agent, { name: "a", parentId: null }))).toBe("folder.not_found")
  expect(await failure(w.folders.create(caio, { name: "inside", parentId: mine.id }))).toBe("folder.not_found")
})

test("sharing a folder gives its contents to the people named: view reads, edit writes, and it reaches subfolders", async () => {
  const top = await folder(ana, "Team top")
  const sub = await folder(ana, "Team sub", top.id)
  const d = await doc(ana, "In sub", sub.id)
  await shareFolder(top.id, { rows: [{ id: "caio", level: "view" }] })
  expect((await run(w.reader.get(caio, d.id))).access).toBe("view") // nested inheritance
  expect(await accessIn(caio, sub.id)).toBe("view")
  expect(await failure(w.reader.get(dora, d.id))).toBe("artifact.not_found")
  expect(await failure(w.writer.writeVersion(caio, d.id, { bytes: new Uint8Array(), contentType: "application/json", author: { type: "person", id: "caio" } }))).toBe("artifact.view_only")
  await shareFolder(sub.id, { rows: [{ id: "caio", level: "edit" }] }) // the deeper row widens, the max wins
  expect((await run(w.reader.get(caio, d.id))).access).toBe("edit")
  expect((await run(w.folders.list(caio))).find((f) => f.id === sub.id)?.canManage).toBe(false) // seeing it does not make it his to manage
  expect(await failure(w.folders.setShare(caio, sub.id, { workspace: "edit", agents: "none", rows: [] }))).toBe("artifact.sharing_forbidden")
  await shareFolder(top.id, {})
  await shareFolder(sub.id, {})
  expect(await failure(w.reader.get(caio, d.id))).toBe("artifact.not_found") // taking the access away takes it from the contents
})

test("the artifact's own rows and its folder's add up: the highest wins, and the share view lists what is inherited", async () => {
  const f = await folder(ana, "Add up")
  const d = await doc(ana, "Both", f.id)
  await shareFolder(f.id, { workspace: "view" })
  await shareWith(d.id, [{ id: "caio", level: "edit" }])
  expect((await run(w.reader.get(caio, d.id))).access).toBe("edit")
  expect((await run(w.reader.get(dora, d.id))).access).toBe("view")
  const share = await run(w.reader.share(ana, d.id))
  expect(share.inherited?.map((g) => [g.subject, g.level, g.from])).toEqual(expect.arrayContaining([["workspace", "view", "Add up"]]))
  expect(share.rows).toEqual([{ subject: "person", id: "caio", level: "edit" }]) // inherited rows are not in the editable rows
  await shareFolder(f.id, {})
  await shareWith(d.id, [])
})

test("an agent gets a folder's access only where it already reaches the artifact", async () => {
  const f = await folder(ana, "For agents")
  const d = await doc(ana, "Plain", f.id)
  await run(w.folders.setShare(ana, f.id, { workspace: "none", agents: "view", rows: [] }))
  expect(await failure(w.reader.get(agent, d.id))).toBe("artifact.not_found") // no chat, no project, did not make it
})

test("a folder seen only because of an artifact inside is restricted: its name shows, its access is none", async () => {
  const top = await folder(ana, "Hidden top")
  const sub = await folder(ana, "Hidden sub", top.id)
  const d = await doc(ana, "One shared", sub.id)
  await shareWith(d.id, [{ id: "caio", level: "view" }])
  const seen = await run(w.folders.list(caio))
  expect(seen.filter((f) => [top.id, sub.id].includes(f.id)).map((f) => [f.name, f.access, f.canManage])).toEqual(expect.arrayContaining([["Hidden top", "none", false], ["Hidden sub", "none", false]]))
  expect(await failure(w.folders.create(caio, { name: "x", parentId: top.id }))).toBe("folder.not_found") // restricted: cannot file in it
})

test("moving an artifact: needs edit on it and on the folder; an inline table cannot move alone", async () => {
  const f = await folder(ana, "Target")
  const d = await doc(ana)
  await shareWith(d.id, [{ id: "caio", level: "view" }])
  expect(await failure(w.writer.move(caio, d.id, f.id))).toBe("artifact.view_only")
  await shareWith(d.id, [{ id: "caio", level: "edit" }])
  expect(await failure(w.writer.move(caio, d.id, f.id))).toBe("folder.not_found") // caio cannot see Target
  expect(await failure(w.writer.move(dora, d.id, f.id))).toBe("artifact.not_found")
  await shareFolder(f.id, { rows: [{ id: "caio", level: "view" }] })
  expect(await failure(w.writer.move(caio, d.id, f.id))).toBe("folder.not_found") // view on the folder is not enough to file in it
  expect((await run(w.writer.move(ana, d.id, f.id))).folderId).toBe(f.id)
  expect((await run(w.writer.move(caio, d.id, null))).folderId).toBeUndefined() // out to the root: nothing widens
  expect(await failure(w.writer.create(dora, { kind: "document", title: "x", folderId: f.id }))).toBe("folder.not_found")
  const t = await run(w.writer.create(ana, { kind: "table", title: "t", parentId: d.id }))
  expect(await failure(w.writer.move(ana, t.id, f.id))).toBe("artifact.not_found")
})

test("moving into a folder shared with people who cannot read it widens: it needs a person's confirmation and leaves an audit entry; agents never confirm", async () => {
  const f = await folder(ana, "Wide")
  await shareFolder(f.id, { workspace: "view", rows: [{ id: "caio", level: "edit" }] })
  const d = await doc(ana, "Private doc")
  const refused = await Effect.runPromise(Effect.flip(w.writer.move(ana, d.id, f.id)).pipe(Effect.provideService(People, { exists: () => true }))) as unknown as { _tag: string; gains: Array<{ subject: string; id?: string; level: string }> }
  expect(refused._tag).toBe("folder.widens")
  expect(refused.gains.map((g) => [g.subject, g.id ?? "", g.level])).toEqual(expect.arrayContaining([["workspace", "", "view"], ["person", "caio", "edit"]]))
  expect(refused.gains.some((g) => g.id === "ana")).toBe(false) // the owner gains nothing
  expect((await run(w.reader.get(ana, d.id))).folderId).toBeUndefined() // still where it was
  expect(await failure(w.writer.move(ana, d.id, f.id, false))).toBe("folder.widens")
  expect(await failure(w.reader.get(dora, d.id))).toBe("artifact.not_found")
  expect((await run(w.writer.move(ana, d.id, f.id, true))).folderId).toBe(f.id)
  expect((await run(w.reader.get(dora, d.id))).access).toBe("view") // now everyone reads it
  expect((await run(w.store.auditLog({ prefixes: ["artifact"], limit: 50, offset: 0 }))).rows.map((r) => r.action)).toContain("artifact.folder_widened")
  // an agent never widens, confirmed or not
  await run(w.folders.setShare(ana, f.id, { workspace: "view", agents: "edit", rows: [{ subject: "person", id: "caio", level: "edit" }] }))
  const own = await run(w.writer.create(agent, { kind: "document", title: "By agent" }))
  expect(await failure(w.writer.move(agent, own.id, f.id, true))).toBe("folder.widens")
  // nothing widens when the artifact is already as open: moving it again to the same folder's chain is not a gain
  await run(w.folders.setShare(ana, f.id, { workspace: "view", agents: "none", rows: [{ subject: "person", id: "caio", level: "edit" }] }))
  const open = await doc(ana, "Already open")
  await shareWith(open.id, [{ id: "caio", level: "edit" }])
  await run(w.writer.setShare(ana, open.id, { workspace: "view", agents: "none", rows: [{ subject: "person", id: "caio", level: "edit" }] }))
  expect((await run(w.writer.move(ana, open.id, f.id))).folderId).toBe(f.id)
})

test("moving a folder re-resolves its subtree: under a shared parent it needs confirmation, out of it the access is gone", async () => {
  const shared = await folder(ana, "Shared parent")
  await shareFolder(shared.id, { rows: [{ id: "caio", level: "view" }] })
  const mine = await folder(ana, "Mine to move")
  const d = await doc(ana, "Inside mine", mine.id)
  expect(await failure(w.folders.move(ana, mine.id, shared.id))).toBe("folder.widens")
  await run(w.folders.move(ana, mine.id, shared.id, true))
  expect((await run(w.reader.get(caio, d.id))).access).toBe("view")
  await run(w.folders.move(ana, mine.id, null))
  expect(await failure(w.reader.get(caio, d.id))).toBe("artifact.not_found")
})

test("a folder can be made with its sharing, and only existing people can be named", async () => {
  const f = await run(w.folders.create(ana, { name: "Born shared", parentId: null, share: { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "view" }] } }))
  expect(await accessIn(caio, f.id)).toBe("view")
  const world = await Effect.runPromise(Effect.flip(w.folders.create(ana, { name: "Nobody", parentId: null, share: { workspace: "none", agents: "none", rows: [{ subject: "person", id: "x", level: "view" }] } })).pipe(Effect.provideService(People, { exists: () => false }))) as { _tag: string }
  expect(world._tag).toBe("artifact.access_invalid")
})

test("names are unique among siblings ignoring case, and the same name is fine elsewhere", async () => {
  const a = await folder(ana, "Reports")
  expect(await failure(w.folders.create(ana, { name: "reports", parentId: null }))).toBe("folder.name_taken")
  const inner = await folder(ana, "Reports", a.id) // another parent
  const other = await folder(ana, "Archive")
  expect(await failure(w.folders.rename(ana, other.id, "REPORTS"))).toBe("folder.name_taken")
  expect(await failure(w.folders.move(ana, inner.id, null))).toBe("folder.name_taken")
  expect((await run(w.folders.rename(ana, a.id, "REPORTS"))).name).toBe("REPORTS") // its own name in another case
})

test("cycles and depth", async () => {
  const a = await folder(ana, "cy-a")
  const b = await folder(ana, "cy-b", a.id)
  expect(await failure(w.folders.move(ana, a.id, a.id))).toBe("folder.cycle")
  expect(await failure(w.folders.move(ana, a.id, b.id))).toBe("folder.cycle")
  let at: string | null = null
  for (let i = 0; i < MAX_FOLDER_DEPTH; i++) at = (await folder(ana, `deep-${i}`, at)).id
  expect(await failure(w.folders.create(ana, { name: "one too many", parentId: at }))).toBe("folder.depth_exceeded")
  const lone = await folder(ana, "lone")
  expect(await failure(w.folders.move(ana, lone.id, at))).toBe("folder.depth_exceeded")
})

test("only the creator or an admin manages a folder", async () => {
  const f = await folder(ana, "Managed")
  await shareFolder(f.id, { rows: [{ id: "caio", level: "edit" }] })
  expect(await failure(w.folders.rename(caio, f.id, "Mine now"))).toBe("folder.not_found") // caio edits what is in it, but is not its creator
  const adminSees = await run(w.folders.list(admin))
  expect(adminSees.find((x) => x.id === f.id)?.canManage).toBe(true) // admins keep the admin rule
  expect((await run(w.folders.rename(admin, f.id, "Managed by admin"))).name).toBe("Managed by admin")
})

test("deleting a folder moves its artifacts and subfolders to its parent, renaming a colliding subfolder", async () => {
  const parent = await folder(ana, "Del parent")
  await folder(ana, "Docs", parent.id)
  const mid = await folder(ana, "Mid", parent.id)
  const clash = await folder(ana, "Docs", mid.id)
  const inner = await folder(ana, "Keep", mid.id)
  const direct = await doc(ana, "Direct", mid.id)
  const nested = await doc(ana, "Nested", inner.id)
  await run(w.folders.remove(ana, mid.id))
  const left = await run(w.folders.list(ana))
  expect(left.find((x) => x.id === mid.id)).toBeUndefined()
  expect(left.find((x) => x.id === inner.id)?.parentId).toBe(parent.id)
  expect(left.find((x) => x.id === clash.id)?.name).toBe("Docs (2)")
  expect((await run(w.reader.get(ana, direct.id))).folderId).toBe(parent.id)
  expect((await run(w.reader.get(ana, nested.id))).folderId).toBe(inner.id)
  expect(await failure(w.folders.remove(ana, mid.id))).toBe("folder.not_found")
  expect((await run(w.store.auditLog({ prefixes: ["artifact"], limit: 50, offset: 0 }))).rows.map((r) => r.action)).toContain("artifact.folder_deleted")
})

test("the list filters by folder: root only, one folder, or every folder when absent", async () => {
  const f = await folder(ana, "Listing")
  const inside = await doc(ana, "Listing inside", f.id)
  const loose = await doc(ana, "Listing loose")
  const ids = async (folder?: string | null) => (await run(w.reader.list(ana, { ...(folder !== undefined && { folder }), limit: 500 }))).map((a) => a.id)
  expect(await ids(f.id)).toEqual([inside.id])
  expect(await ids(null)).toContain(loose.id)
  expect(await ids(null)).not.toContain(inside.id)
  expect(await ids()).toEqual(expect.arrayContaining([inside.id, loose.id]))
  expect((await run(w.reader.list(ana, { q: "Listing inside" }))).map((a) => a.id)).toEqual([inside.id]) // a search spans every folder
})

test("the folder count includes only what the caller can read, subfolders too", async () => {
  const f = await folder(ana, "Preview")
  await shareFolder(f.id, { rows: [{ id: "caio", level: "view" }] })
  await folder(ana, "Inner", f.id)
  const open = await doc(ana, "Open", f.id)
  void open
  const countOf = async (who: Principal) => (await run(w.folders.list(who))).find((x) => x.id === f.id)?.count
  expect(await countOf(caio)).toBe(2)
  // A restricted viewer (a folder seen only because of something inside it) gets no preview at all.
  const g = await folder(ana, "Lonely")
  const deep = await doc(ana, "Deep", g.id)
  await shareWith(deep.id, [{ id: "dora", level: "view" }])
  const seen = (await run(w.folders.list(dora))).find((x) => x.id === g.id)
  expect(seen?.access).toBe("none")
  expect(seen?.count).toBeUndefined()
  // A readable artifact filed under a folder the viewer reaches counts; an unreadable one (own sharing none, folder none) never leaks.
  const h = await folder(ana, "Mixed")
  await shareFolder(h.id, { rows: [{ id: "dora", level: "view" }] })
  await doc(ana, "In mixed", h.id)
  expect(await countOf(ana)).toBe(2)
  expect((await run(w.folders.list(dora))).find((x) => x.id === h.id)?.count).toBe(1)
  expect((await run(w.folders.list(caio))).find((x) => x.id === h.id)).toBeUndefined()
})
