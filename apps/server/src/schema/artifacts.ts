// Artifacts (spec 044): the index, its saved versions and its shares. Bytes live in the BlobStore (or stay with their
// owner: attachments, pages, chat files); a row here only points at them. Changed something? `bun run db:generate`.
import type { AccessLevel, ArtifactKind } from "@zorel/contracts/artifacts"
import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core"

export const artifacts = sqliteTable(
  "artifacts",
  {
    id: text().primaryKey(),
    kind: text().$type<ArtifactKind>().notNull(),
    title: text().notNull(),
    excerpt: text().notNull().default(""),
    ownerType: text("owner_type", { enum: ["person", "agent"] }).notNull(),
    ownerId: text("owner_id").notNull(),
    chatId: text("chat_id"), // no foreign key: an artifact outlives the chat it came from
    projectId: text("project_id"),
    source: text({ enum: ["attachment", "page", "file", "own"] }).notNull(),
    ref: text().notNull().default(""), // the owner's id (attachment, page) or the chat-relative path; "" for own
    currentVersion: integer("current_version").notNull().default(0),
    trashedAt: integer("trashed_at"),
    thumbKey: text("thumb_key"),
    workspaceLevel: text("workspace_level").$type<AccessLevel>().notNull().default("none"),
    agentsLevel: text("agents_level").$type<AccessLevel>().notNull().default("none"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (t) => [index("artifacts_by_updated").on(t.trashedAt, t.updatedAt), index("artifacts_by_chat").on(t.chatId), index("artifacts_by_owner").on(t.ownerType, t.ownerId), index("artifacts_by_source").on(t.source, t.ref)]
)

// Only for artifacts Zorel owns (source "own"). Objects are immutable: a new version is a new key.
export const artifactVersions = sqliteTable(
  "artifact_versions",
  {
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    n: integer().notNull(),
    name: text(), // a named version is kept
    storage: text({ enum: ["disk", "s3"] }).notNull(),
    blobKey: text("blob_key").notNull(),
    contentType: text("content_type").notNull(),
    size: integer().notNull(),
    sha256: text().notNull(),
    authorType: text("author_type", { enum: ["person", "agent"] }).notNull(),
    authorId: text("author_id").notNull(),
    runId: text("run_id"), // the agent run that made it: "Desfazer tudo" restores the version before it
    createdAt: integer("created_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.artifactId, t.n] })]
)

// Rows added one by one (a person or an agent); the workspace and the agents-as-a-whole levels are columns above.
export const artifactShares = sqliteTable(
  "artifact_shares",
  {
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    subject: text({ enum: ["person", "agent"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    level: text({ enum: ["view", "edit"] }).notNull()
  },
  (t) => [primaryKey({ columns: [t.artifactId, t.subject, t.subjectId] })]
)

// The chats a person talked about an artifact in (plan 3.6): a chat made from the Conversa panel or picked there. The row
// remembers the last use per person, so the panel opens on the chat they used last.
export const artifactChats = sqliteTable(
  "artifact_chats",
  {
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    chatId: text("chat_id").notNull(), // no foreign key: the chat may go first
    personId: text("person_id").notNull(),
    usedAt: integer("used_at").notNull()
  },
  (t) => [primaryKey({ columns: [t.artifactId, t.chatId, t.personId] })]
)

// Public links (spec 044 "Public link"): a capability token, kept only as a hash. View only, one artifact, one version
// or the latest (version null), optional expiry and password. Revoking sets revoked_at; each request reads this row.
export const artifactLinks = sqliteTable(
  "artifact_links",
  {
    id: text().primaryKey(),
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    version: integer(), // null: always the latest
    passwordHash: text("password_hash"),
    expiresAt: integer("expires_at"),
    createdBy: text("created_by").notNull(),
    createdAt: integer("created_at").notNull(),
    revokedAt: integer("revoked_at"),
    uses: integer().notNull().default(0),
    lastUsedAt: integer("last_used_at")
  },
  (t) => [index("artifact_links_by_artifact").on(t.artifactId)]
)
