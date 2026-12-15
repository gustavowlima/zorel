// The comments migration applies on a fresh database file (the store runs every migration on open) and leaves the three tables and
// their indexes; the foreign keys cascade from the artifact down to the mention rows.
import { expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Exit, Layer, Scope } from "effect"
import { Store } from "../../db.ts"

test("a fresh database has the comment tables, and deleting an artifact cascades through them", async () => {
  const dir = mkdtempSync(join(tmpdir(), "zorel-comments-migration-"))
  const file = join(dir, "zorel.db")
  const scope = Scope.makeUnsafe()
  try {
    await Effect.runPromise(Layer.buildWithScope(Store.layer(file), scope))
    const db = new Database(file, { readonly: true })
    const names = (type: string) => (db.query("select name from sqlite_master where type = ? and name like '%comment%' or type = ? and name like 'artifact_threads%'").all(type, type) as Array<{ name: string }>).map((r) => r.name).sort()
    expect(names("table")).toEqual(["artifact_comments", "artifact_threads", "comment_mentions"])
    expect(names("index")).toEqual(expect.arrayContaining(["artifact_comments_by_thread", "artifact_threads_by_anchor", "artifact_threads_by_artifact", "comment_mentions_by_subject"]))
    const fks = (table: string) => (db.query(`select "table", on_delete from pragma_foreign_key_list('${table}')`).all() as Array<{ table: string; on_delete: string }>).map((r) => `${r.table}:${r.on_delete}`).sort()
    expect(fks("artifact_threads")).toEqual(["artifacts:CASCADE"])
    expect(fks("artifact_comments")).toEqual(["artifact_threads:CASCADE", "artifacts:CASCADE"])
    expect(fks("comment_mentions")).toEqual(["artifact_comments:CASCADE", "artifacts:CASCADE"])
    db.close()
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void))
    rmSync(dir, { recursive: true, force: true })
  }
})
