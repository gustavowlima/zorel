// Live editing (spec 045): a room's saved state, as Yjs updates. Small, frequent writes belong in SQLite; the rows are
// compacted into `live_state` and the updates folded in are deleted.
import { blob, index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { artifacts } from "./artifacts.ts"

export const liveUpdates = sqliteTable(
  "live_updates",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    update: blob({ mode: "buffer" }).notNull(),
    createdAt: integer("created_at").notNull()
  },
  (t) => [index("live_updates_by_artifact").on(t.artifactId, t.id)]
)

export const liveState = sqliteTable("live_state", {
  artifactId: text("artifact_id").primaryKey().references(() => artifacts.id, { onDelete: "cascade" }),
  state: blob({ mode: "buffer" }).notNull(),
  updatedAt: integer("updated_at").notNull()
})
