// The access matrix and the behaviour of ArtifactReader / ArtifactWriter over a real (in-memory) store and a real
// disk BlobStore. Not allowed answers `artifact.not_found`, exactly like a missing id.
import { afterAll, beforeAll, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Context, Effect, Exit, Fiber, Layer, PubSub, Scope } from "effect"
import { People } from "#server/access/access"
import { changes } from "#server/lib/changes"
import { Store } from "../db"
import { agentTools } from "../live/agent-tools"
import type { Rooms } from "../live/rooms"
import type { TurnToolCtx } from "../turn-tools/context"
import { buildArtifactService } from "./artifact-service"
import { singleBackend } from "./blob-store/blob-store"
import { diskBlobStore } from "./blob-store/disk"
import type { Principal } from "./service"

const root = mkdtempSync(join(tmpdir(), "zorel-artifacts-"))
const chatDir = join(root, "chat-folder")
afterAll(() => rmSync(root, { recursive: true, force: true }))

const ana: Principal = { type: "person", id: "ana", role: "member" }
const bia: Principal = { type: "person", id: "bia", role: "admin" }
const caio: Principal = { type: "person", id: "caio", role: "member" }
const agentIn = (id: string, chatId: string): Principal => ({ type: "agent", id, chatId })
const everyone = { exists: () => true }

// One store per test file: the tests use their own ids, so they do not collide.
let world!: { store: typeof Store.Service; reader: ReturnType<typeof buildArtifactService>["reader"]; writer: ReturnType<typeof buildArtifactService>["writer"]; shared: string; priv: string; a1: string; a2: string }
const scope = Scope.makeUnsafe()

beforeAll(async () => {
  mkdirSync(chatDir, { recursive: true })
  const store = Context.get(await Effect.runPromise(Layer.buildWithScope(Store.layer(":memory:"), scope)), Store)
  const shared = await Effect.runPromise(store.createChat({ projectId: null, agentIds: [], model: "m", ownerId: "ana", people: [{ personId: "ana", role: "owner" }, { personId: "caio", role: "member" }] }))
  const priv = await Effect.runPromise(store.createChat({ projectId: null, agentIds: [], model: "m", ownerId: "ana" }))
  const a1 = await Effect.runPromise(store.createAgent({ name: "Um", instructions: "x", model: "m" }))
  const a2 = await Effect.runPromise(store.createAgent({ name: "Dois", instructions: "x", model: "m" }))
  const built = buildArtifactService({ store, blobs: singleBackend(diskBlobStore(join(root, "artifacts"))), dataDir: root, chatRoot: () => Effect.succeed(chatDir) })
  world = { store, ...built, shared: shared.id, priv: priv.id, a1: a1.id, a2: a2.id }
})
afterAll(() => Effect.runPromise(Scope.close(scope, Exit.void)))

const run = <A, E>(e: Effect.Effect<A, E>) => Effect.runPromise(e.pipe(Effect.provideService(People, everyone)))
const failure = async <A, E>(e: Effect.Effect<A, E>) => ((await Effect.runPromise(Effect.flip(e).pipe(Effect.provideService(People, everyone)))) as { _tag: string })._tag
const bytes = (s: string) => new TextEncoder().encode(s)
const make = (who: Principal, title = "Plano", chatId?: string) => run(world.writer.create(who, { kind: "document", title, ...(chatId && { chatId }) }))

test("a private artifact: the creator and an admin edit it, a member gets not-found, the same as for an id that is not there", async () => {
  const a = await make(ana)
  expect((await run(world.reader.get(ana, a.id))).access).toBe("edit")
  expect((await run(world.reader.get(bia, a.id))).access).toBe("edit")
  expect(await failure(world.reader.get(caio, a.id))).toBe("artifact.not_found")
  expect(await failure(world.reader.get(caio, "nothing-here"))).toBe("artifact.not_found")
  expect((await run(world.reader.list(caio, {}))).map((m) => m.id)).not.toContain(a.id)
  expect((await run(world.reader.list(ana, {}))).map((m) => m.id)).toContain(a.id)
  expect(await failure(world.writer.writeVersion(caio, a.id, { bytes: bytes("x"), contentType: "text/markdown", author: { type: "person", id: "caio" } }))).toBe("artifact.not_found")
})

test("sharing: workspace view lets a member read but not write or re-share; edit lets them write; only the creator or an admin shares", async () => {
  const a = await make(ana)
  expect(await failure(world.writer.setShare(caio, a.id, { workspace: "edit", agents: "none", rows: [] }))).toBe("artifact.not_found")
  await run(world.writer.setShare(ana, a.id, { workspace: "view", agents: "none", rows: [] }))
  expect((await run(world.reader.get(caio, a.id))).access).toBe("view")
  const write = { bytes: bytes("x"), contentType: "text/markdown", author: { type: "person", id: "caio" } as const }
  expect(await failure(world.writer.writeVersion(caio, a.id, write))).toBe("artifact.view_only")
  expect(await failure(world.writer.setShare(caio, a.id, { workspace: "edit", agents: "none", rows: [] }))).toBe("artifact.sharing_forbidden")
  await run(world.writer.setShare(bia, a.id, { workspace: "none", agents: "none", rows: [{ subject: "person", id: "caio", level: "edit" }] }))
  expect((await run(world.writer.writeVersion(caio, a.id, write))).n).toBe(1)
  const audits = await Effect.runPromise(world.store.auditLog({ prefixes: ["artifact"], limit: 10, offset: 0 }))
  expect(audits.total).toBe(2) // the two changes that went through; the refused one is not a change
  expect(JSON.stringify(audits.rows)).not.toContain("Plano") // ids and levels, never the title
})

test("a share naming someone who does not exist, or one twice, is refused", async () => {
  const a = await make(ana)
  const row = { subject: "agent", id: "no-such-agent", level: "view" } as const
  expect(await failure(world.writer.setShare(ana, a.id, { workspace: "none", agents: "none", rows: [row] }))).toBe("artifact.access_invalid")
  const twice = { subject: "person", id: "caio", level: "view" } as const
  expect(await failure(world.writer.setShare(ana, a.id, { workspace: "none", agents: "none", rows: [twice, twice] }))).toBe("artifact.access_invalid")
})

test("an artifact of a shared chat follows the chat; of a private chat, only its owner; nobody creates into a chat they cannot see", async () => {
  const inShared = await make(ana, "Do canal", world.shared)
  expect((await run(world.reader.get(caio, inShared.id))).access).toBe("edit") // an own artifact is worked on by the chat
  const inPrivate = await make(ana, "Privado", world.priv)
  expect(await failure(world.reader.get(caio, inPrivate.id))).toBe("artifact.not_found")
  expect(await failure(world.writer.create(caio, { kind: "document", title: "x", chatId: world.priv }))).toBe("artifact.not_found")
})

test("agents: in the chat they reach it, out of it (base none) they do not, and an agent row never gives reach", async () => {
  const a = await make(ana, "Do canal", world.shared)
  expect((await run(world.reader.get(agentIn(world.a1, world.shared), a.id))).access).toBe("edit")
  const outside = agentIn(world.a2, world.priv)
  expect(await failure(world.reader.get(outside, a.id))).toBe("artifact.not_found")
  await run(world.writer.setShare(ana, a.id, { workspace: "none", agents: "edit", rows: [{ subject: "agent", id: world.a2, level: "edit" }] }))
  expect(await failure(world.reader.get(outside, a.id))).toBe("artifact.not_found")
  expect((await run(world.reader.list(outside, {}))).map((m) => m.id)).not.toContain(a.id)
  // What an agent makes is its own, in its chat.
  const made = await run(world.writer.create(agentIn(world.a1, world.shared), { kind: "document", title: "Do agente" }))
  expect(made.chatId).toBe(world.shared)
  expect((await run(world.reader.get(agentIn(world.a1, world.shared), made.id))).access).toBe("edit")
})

test("versions: immutable keys, restore makes a new newest version, naming and copying", async () => {
  const a = await make(ana)
  const w = (s: string) => run(world.writer.writeVersion(ana, a.id, { bytes: bytes(s), contentType: "text/markdown", author: { type: "agent", id: "a1", runId: "r1" } }))
  const v1 = await w("one")
  const v2 = await w("two")
  expect([v1.n, v2.n]).toEqual([1, 2])
  expect(v1.runId).toBe("r1")
  expect(v1.sha256).toBe(new Bun.CryptoHasher("sha256").update("one").digest("hex"))
  const restored = await run(world.writer.restoreVersion(ana, a.id, 1))
  expect(restored.currentVersion).toBe(3)
  const opened = await run(world.reader.open(ana, a.id))
  expect(await new Response(await run(opened.body())).text()).toBe("one")
  expect((await run(world.reader.versions(ana, a.id))).map((v) => v.n)).toEqual([3, 2, 1])
  expect((await run(world.writer.nameVersion(ana, a.id, 2, "Final"))).name).toBe("Final")
  const copy = await run(world.writer.copyVersion(ana, a.id, 2, "Copy of it"))
  expect(copy.id).not.toBe(a.id)
  expect(copy.title).toBe("Copy of it")
  expect((await run(world.writer.copyVersion(ana, a.id, 2))).title).toBe(a.title) // no title from the client: the original's
  expect(await new Response(await run((await run(world.reader.open(ana, copy.id))).body())).text()).toBe("two")
  expect(await failure(world.reader.version(ana, a.id, 99))).toBe("artifact.not_found")
})

test("upload: streams to the store; a wrong declared size is refused and leaves no row and no object", async () => {
  const stream = () => new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes("hel")); c.enqueue(bytes("lo")); c.close() } })
  const before = (await run(world.reader.list(ana, { limit: 200 }))).length
  expect(await failure(world.writer.upload(ana, { name: "a.txt", contentType: "text/plain", body: stream(), declaredSize: 9 }))).toBe("artifact.access_invalid")
  expect((await run(world.reader.list(ana, { limit: 200 }))).length).toBe(before)
  const ok = await run(world.writer.upload(ana, { name: "photo.png", contentType: "image/png", body: stream(), declaredSize: 5 }))
  expect(ok).toMatchObject({ kind: "image", title: "photo.png", source: "own", currentVersion: 1, hasThumb: true })
  const opened = await run(world.reader.open(ana, ok.id))
  expect([opened.size, opened.contentType]).toEqual([5, "image/png"])
  expect(await new Response(await run(opened.body({ start: 1, end: 3 }))).text()).toBe("ell")
})

test("trash hides from the list, restore brings back, remove deletes the row and its objects", async () => {
  const a = await run(world.writer.upload(ana, { name: "n.txt", contentType: "text/plain", body: bytes("abc") }))
  await run(world.writer.trash(ana, a.id))
  expect((await run(world.reader.list(ana, {}))).map((m) => m.id)).not.toContain(a.id)
  expect((await run(world.reader.list(ana, { trashed: true }))).map((m) => m.id)).toContain(a.id)
  await run(world.writer.untrash(ana, a.id))
  expect((await run(world.reader.list(ana, {}))).map((m) => m.id)).toContain(a.id)
  await run(world.writer.remove(ana, a.id))
  expect(await failure(world.reader.get(ana, a.id))).toBe("artifact.not_found")
  expect(existsSync(join(root, "artifacts", "w", a.id, "v1"))).toBe(false)
})

test("search and filters narrow the list; a page does not hide matches behind rows the person cannot see", async () => {
  for (let i = 0; i < 3; i++) await make(ana, `Orcamento ${i}`)
  await make(caio, "Orcamento do Caio")
  const found = await run(world.reader.list(ana, { q: "orcamento" }))
  expect(found.length).toBe(3)
  expect(found.every((m) => m.title.startsWith("Orcamento"))).toBe(true)
  expect((await run(world.reader.list(ana, { q: "100%" }))).length).toBe(0) // a LIKE wildcard is text
  expect((await run(world.reader.list(caio, { q: "orcamento", limit: 1 }))).map((m) => m.title)).toEqual(["Orcamento do Caio"])
})

test("lazy index: an attachment and a chat file get a row on first sight, once; a stranger and an escape get not-found", async () => {
  const att = join(root, "attachments", world.priv)
  mkdirSync(att, { recursive: true })
  writeFileSync(join(att, "att1"), "pic")
  await Effect.runPromise(world.store.addAttachment({ id: "att1", chatId: world.priv, name: "foto.png", mime: "image/png", size: 3, path: join(att, "att1") }))
  const first = await run(world.reader.indexAttachment(ana, "att1"))
  const again = await run(world.reader.indexAttachment(ana, "att1"))
  expect([first.kind, first.source, first.id]).toEqual(["image", "attachment", again.id])
  expect(await failure(world.reader.indexAttachment(caio, "att1"))).toBe("artifact.not_found")
  expect(await new Response(await run((await run(world.reader.open(ana, first.id))).body())).text()).toBe("pic")
  expect((await run(world.reader.list(ana, { chat: world.priv }))).some((m) => m.id === first.id)).toBe(true)

  writeFileSync(join(chatDir, "notas.md"), "# oi")
  const file = await run(world.reader.indexChatFile(ana, world.priv, ".\\notas.md"))
  expect([file.source, file.title]).toEqual(["file", "notas.md"])
  expect((await run(world.reader.indexChatFile(ana, world.priv, "notas.md"))).id).toBe(file.id)
  expect(await failure(world.reader.indexChatFile(ana, world.priv, "../secret.txt"))).toBe("artifact.not_found")
  writeFileSync(join(root, "outside.txt"), "no")
  if (process.platform !== "win32") {
    symlinkSync(join(root, "outside.txt"), join(chatDir, "link.txt"))
    expect(await failure(world.reader.indexChatFile(ana, world.priv, "link.txt"))).toBe("artifact.not_found")
  }
  // The row points at a file that later became a link out of the folder: the read re-checks and refuses.
  if (process.platform !== "win32") {
    writeFileSync(join(chatDir, "swap.txt"), "ok")
    const swap = await run(world.reader.indexChatFile(ana, world.priv, "swap.txt"))
    rmSync(join(chatDir, "swap.txt"))
    symlinkSync(join(root, "outside.txt"), join(chatDir, "swap.txt"))
    expect(await failure(world.reader.open(ana, swap.id))).toBe("artifact.not_found")
  }
})

// A 1x1 PNG.
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))

test("thumbnails exist for images only and only at the offered widths", async () => {
  const img = await run(world.writer.upload(ana, { name: "p.png", contentType: "image/png", body: PNG }))
  const thumb = await run(world.reader.thumb(ana, img.id, 96))
  expect(new TextDecoder().decode(thumb.slice(0, 4))).toBe("RIFF") // WebP
  expect(await failure(world.reader.thumb(ana, img.id, 100))).toBe("artifact.not_found")
  expect(await failure(world.reader.thumb(caio, img.id, 96))).toBe("artifact.not_found")
  expect(await failure(world.reader.thumb(ana, (await make(ana)).id, 96))).toBe("artifact.not_found")
})

test("a written version tells every client which artifact changed and its version, and nothing else", async () => {
  const a = await make(ana)
  const seen = await run(
    Effect.scoped(
      Effect.gen(function* () {
        const queue = yield* PubSub.subscribe(changes)
        yield* world.writer.writeVersion(ana, a.id, { bytes: bytes("secret text"), contentType: "text/markdown", author: { type: "person", id: "ana" } })
        return yield* PubSub.takeAll(queue)
      })
    )
  )
  const event = [...seen].find((c) => c.list !== "threads" && c.id === a.id)
  expect(event).toEqual({ list: "artifacts", id: a.id, version: 1 })
  expect(JSON.stringify(event)).not.toContain("secret")
})

test("a slow upload does not hold other saves, and interrupting it leaves no row", async () => {
  const other = await make(ana)
  const stalled = new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(bytes("half a file")) }) // never closed
  const upload = Effect.runFork(world.writer.upload(ana, { name: "big.bin", contentType: "application/octet-stream", body: stalled }).pipe(Effect.provideService(People, everyone)))
  await Bun.sleep(50) // the upload is streaming
  const saved = await run(world.writer.writeVersion(ana, other.id, { bytes: bytes("x"), contentType: "text/markdown", author: { type: "person", id: "ana" } }).pipe(Effect.timeout("2 seconds")))
  expect(saved.n).toBe(1)
  await Effect.runPromise(Fiber.interrupt(upload))
  expect((await run(world.reader.list(ana, { q: "big.bin" }))).length).toBe(0)
})

test("a superseded version is dropped with its object; a current, named, linked or pinned one stays", async () => {
  const a = await make(ana)
  const author = { type: "person", id: "ana" } as const
  const w = (id: string, text: string, contentType = "text/markdown") => run(world.writer.writeVersion(ana, id, { bytes: bytes(text), contentType, author }))
  for (const t of ["one", "two", "three", "four", "five"]) await w(a.id, t)
  await run(world.writer.nameVersion(ana, a.id, 2, "Final"))
  await Effect.runPromise(world.store.insertLink({ id: "l1", artifactId: a.id, tokenHash: "h-drop", version: 3, passwordHash: null, expiresAt: null, createdBy: "ana", createdAt: 1, revokedAt: null, uses: 0, lastUsedAt: null }))
  const board = await run(world.writer.create(ana, { kind: "board", title: "Embeds" }))
  await w(board.id, JSON.stringify({ format: "zorel-board", version: 1, elements: [{ id: "e", type: "embed", ref: { artifact: a.id, mode: "card", v: 4 } }] }), "application/json")
  const key = (await Effect.runPromise(world.store.artifactVersion(a.id, 1)))!.blobKey
  expect(existsSync(join(root, "artifacts", key))).toBe(true)
  for (const n of [1, 2, 3, 4, 5]) await run(world.writer.dropVersion(a.id, n))
  expect((await run(world.reader.versions(ana, a.id))).map((v) => v.n)).toEqual([5, 4, 3, 2])
  expect(existsSync(join(root, "artifacts", key))).toBe(false)
})

test("an agent's page is an html artifact of the chat: read back whole, replaced as a new version, closed to an agent of another chat", async () => {
  const { artifacts } = agentTools({} as Rooms, world)
  const turn = (agent: string, chat: string) => ({ agent: { id: agent }, chat: { id: chat }, person: "ana", row: { id: "t1" } }) as unknown as TurnToolCtx
  const mine = turn(world.a1, world.priv)
  const page = await run(artifacts!.page(mine, { id: "", title: "Loan", html: "<h1>Olá</h1>" }))
  expect([page.kind, page.title, page.chatId]).toEqual(["html", "Loan", world.priv])
  await run(artifacts!.page(mine, { id: page.id, title: "", html: "<h1>2</h1>" }))
  expect(await run(artifacts!.read(mine, page.id))).toMatchObject({ version: 2, text: "<h1>2</h1>" })
  expect((await run(world.reader.versions(ana, page.id))).map((v) => [v.n, v.authorType])).toEqual([[2, "agent"], [1, "person"]])
  const other = turn(world.a2, world.shared)
  const refusal = async <A>(work: Effect.Effect<A, { readonly message: string }>) => (await run(Effect.flip(work))).message
  expect(await refusal(artifacts!.page(other, { id: page.id, title: "", html: "x" }))).toContain("not found")
  expect(await refusal(artifacts!.read(other, page.id))).toContain("not found")
  const doc = await run(world.writer.create(ana, { kind: "document", title: "Plan", chatId: world.priv }))
  expect(await refusal(artifacts!.page(mine, { id: doc.id, title: "", html: "x" }))).toContain("not a page")
})
