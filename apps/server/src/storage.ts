// Storage (Settings › Storage): how much of the disk Zorel's data folder takes, where it goes and what can be
// freed. Measured on demand by walking the folder; nothing is cached. Cleanups only touch what no live chat or
// project uses: old database backups (the newest stays) and the folders left by deleted chats and projects.
// Workspace snapshots are never compacted: their trees have no refs, so `git gc` would delete the history
// diff and undo read.
import type { StorageReport } from "@zorel/contracts"
import { Effect, FileSystem } from "effect"
import { statfsSync } from "node:fs"
import { join } from "node:path"
import type { Repository } from "./db.ts"
import { backupsOf } from "./migrate.ts"

interface Size {
  readonly bytes: number
  readonly files: number
}
const NOTHING: Size = { bytes: 0, files: 0 }

// Bytes under a path (files and folders, symlinks not followed); 0 when it doesn't exist.
const sizeOf = (path: string): Effect.Effect<Size, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem
    const info = yield* fs.lstat(path)
    if (info.type !== "Directory") return { bytes: Number(info.size), files: 1 }
    const parts = yield* Effect.forEach(yield* fs.readDirectory(path), (e) => sizeOf(join(path, e)), { concurrency: 16 })
    return parts.reduce((a, p) => ({ bytes: a.bytes + p.bytes, files: a.files + p.files }), NOTHING)
  }).pipe(
    // Not there (or gone since it was listed) counts as nothing; anything else is said, and the rest is still measured.
    Effect.catch((e) => (e.reason._tag === "NotFound" ? Effect.succeed(NOTHING) : Effect.as(Effect.logWarning("storage: not measured", path, e.message), NOTHING)))
  )

const sum = (paths: ReadonlyArray<string>) => Effect.map(Effect.forEach(paths, sizeOf, { concurrency: 8 }), (all) => all.reduce((n, s) => n + s.bytes, 0))

/** The ids whose folders are in use: every chat's and every project's. */
export interface InUse {
  readonly chats: ReadonlySet<string>
  readonly projects: ReadonlySet<string>
}
// Not `chats()`: that one leaves out the hidden conversations (the Builder's), whose files are in use too.
export const inUseOf = (store: Repository): Effect.Effect<InUse> =>
  Effect.map(Effect.all([store.chatAccessAll(), store.projects()]), ([chats, projects]) => ({ chats: new Set(chats.map((c) => c.id)), projects: new Set(projects.map((p) => p.id)) }))

type Cleanup = "backups" | "orphans"

// What each cleanup may remove. The folders are listed before asking what is in use: a chat made meanwhile has no folder
// in the list, so it can't be taken for a deleted one.
const removable = (dataDir: string, id: Cleanup, inUse: Effect.Effect<InUse>): Effect.Effect<ReadonlyArray<string>, never, FileSystem.FileSystem> =>
  Effect.gen(function* () {
    if (id === "backups") return backupsOf(dataDir).slice(0, -1)
    const fs = yield* FileSystem.FileSystem
    const list = (dir: string) =>
      fs.readDirectory(join(dataDir, dir)).pipe(
        Effect.catch((e) => (e.reason._tag === "NotFound" ? Effect.succeed([]) : Effect.as(Effect.logWarning("storage: not listed", dir, e.message), []))),
        Effect.map((names) => names.map((name) => ({ dir, name })))
      )
    const chatDirs = (yield* Effect.forEach(["attachments", "runs"], list)).flat().filter((f) => !f.name.startsWith("_"))
    const snapshots = (yield* list("workspaces")).filter((f) => f.name.endsWith(".git"))
    const { chats, projects } = yield* inUse
    return [...chatDirs.filter((f) => !chats.has(f.name)), ...snapshots.filter((f) => !projects.has(f.name.slice(0, -4)))].map((f) => join(dataDir, f.dir, f.name))
  })

export const measure = Effect.fn("storage.measure")(function* (
  dataDir: string,
  data: {
    projects: ReadonlyArray<{ id: string; name: string }>
    chats: ReadonlyArray<{ id: string; title: string; projectId: string | null }>
    messages: ReadonlyMap<string, number>
  },
  inUse: Effect.Effect<InUse>
): Effect.fn.Return<StorageReport, never, FileSystem.FileSystem> {
  const db = yield* sum(["zorel.db", "zorel.db-wal", "zorel.db-shm", "zero.db", "zero.db-wal", "zero.db-shm"].map((f) => join(dataDir, f)))
  const categories = {
    workspaces: (yield* sizeOf(join(dataDir, "workspaces"))).bytes,
    attachments: (yield* sizeOf(join(dataDir, "attachments"))).bytes,
    history: db,
    backups: (yield* sizeOf(join(dataDir, "backups"))).bytes,
    runs: (yield* sizeOf(join(dataDir, "runs"))).bytes,
    accounts: (yield* sizeOf(join(dataDir, "accounts"))).bytes,
    browser: (yield* sizeOf(join(dataDir, "browser"))).bytes // the agents' browser profile (logins, cache)
  }
  const total = (yield* sizeOf(dataDir)).bytes
  const known = Object.values(categories).reduce((n, b) => n + b, 0)

  const chats = yield* Effect.forEach(data.chats, (c) =>
    Effect.gen(function* () {
      const files = yield* sizeOf(join(dataDir, "attachments", c.id))
      const run = yield* sizeOf(join(dataDir, "runs", c.id))
      return { id: c.id, title: c.title, projectId: c.projectId, bytes: files.bytes + run.bytes, files: files.files, messages: data.messages.get(c.id) ?? 0 }
    })
  )
  const projects = yield* Effect.forEach(data.projects, (p) =>
    Effect.gen(function* () {
      const mine = chats.filter((c) => c.projectId === p.id)
      const snapshots = (yield* sizeOf(join(dataDir, "workspaces", `${p.id}.git`))).bytes
      return { id: p.id, name: p.name, bytes: snapshots + mine.reduce((n, c) => n + c.bytes, 0), chats: mine.length }
    })
  )
  let free: number | null = null
  try {
    const fs = statfsSync(dataDir)
    free = fs.bavail * fs.bsize
  } catch {
    free = null // not every file system reports it
  }
  return {
    measuredAt: Date.now(),
    total,
    free,
    categories: [...Object.entries(categories).map(([id, bytes]) => ({ id: id as keyof typeof categories, bytes })), { id: "other" as const, bytes: Math.max(0, total - known) }],
    projects: projects.sort((a, b) => b.bytes - a.bytes),
    chats: chats.filter((c) => c.bytes > 0).sort((a, b) => b.bytes - a.bytes).slice(0, 8),
    cleanup: [
      { id: "backups" as const, bytes: yield* sum(yield* removable(dataDir, "backups", inUse)) },
      { id: "orphans" as const, bytes: yield* sum(yield* removable(dataDir, "orphans", inUse)) }
    ]
  }
})

// Frees one cleanup item; returns what it removed. One that can't be removed is said, and the others still go.
export const clean = Effect.fn("storage.clean")(function* (dataDir: string, id: Cleanup, inUse: Effect.Effect<InUse>) {
  const fs = yield* FileSystem.FileSystem
  let items = 0
  let bytes = 0
  for (const path of yield* removable(dataDir, id, inUse)) {
    const size = yield* sizeOf(path)
    const gone = yield* fs.remove(path, { recursive: true, force: true }).pipe(
      Effect.as(true),
      Effect.catch((e) => Effect.as(Effect.logWarning("storage: not removed", path, e.message), false))
    )
    if (!gone) continue
    items++
    bytes += size.bytes
  }
  return { items, bytes }
})
