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
    parentId: text("parent_id"), // the document that owns this artifact (an inline data table); null for every other artifact. No foreign key: the writer trashes and deletes the children
    folderId: text("folder_id"), // the folder it is filed in (artifact_folders); null at the root. No foreign key: the folders service reparents on delete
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
  (t) => [index("artifacts_by_updated").on(t.trashedAt, t.updatedAt), index("artifacts_by_chat").on(t.chatId), index("artifacts_by_parent").on(t.parentId), index("artifacts_by_folder").on(t.folderId), index("artifacts_by_owner").on(t.ownerType, t.ownerId), index("artifacts_by_source").on(t.source, t.ref)]
)

// Folders of the Artefatos screen: a tree (parent_id null = root, depth and cycles checked by the service). Names are unique among
// siblings, ignoring case. A person sees one they can reach, or one that holds something they can read.
export const artifactFolders = sqliteTable(
  "artifact_folders",
  {
    id: text().primaryKey(),
    name: text().notNull(),
    parentId: text("parent_id"),
    createdBy: text("created_by").notNull(),
    // Its own access, the same shape as an artifact's (workspace and agents levels here, a row per person or agent below). The
    // default is none: only the creator (and admins). What is inside inherits it, on top of its own sharing.
    workspaceLevel: text("workspace_level").$type<AccessLevel>().notNull().default("none"),
    agentsLevel: text("agents_level").$type<AccessLevel>().notNull().default("none"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull()
  },
  (t) => [index("artifact_folders_by_parent").on(t.parentId)]
)

export const artifactFolderShares = sqliteTable(
  "artifact_folder_shares",
  {
    folderId: text("folder_id").notNull().references(() => artifactFolders.id, { onDelete: "cascade" }),
    subject: text({ enum: ["person", "agent"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    level: text({ enum: ["view", "comment", "edit"] }).notNull()
  },
  (t) => [primaryKey({ columns: [t.folderId, t.subject, t.subjectId] })]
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
    level: text({ enum: ["view", "comment", "edit"] }).notNull()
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

// Backlinks (spec 044 embedded references): which artifacts embed which, rebuilt for the embedder whenever a board or a
// document is saved. A derived index of the saved content; the source of truth stays in the embedder's bytes.
export const artifactRefs = sqliteTable(
  "artifact_refs",
  {
    fromArtifact: text("from_artifact").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    toArtifact: text("to_artifact").notNull(), // no foreign key: a reference may name an artifact that is gone
    targetKind: text("target_kind"), // null: the whole artifact
    targetId: text("target_id"),
    createdAt: integer("created_at").notNull()
  },
  (t) => [index("artifact_refs_by_to").on(t.toArtifact), index("artifact_refs_by_from").on(t.fromArtifact)]
)

// Comments (specs/044-artifacts/comments.md): threads anchored to a place, outside the artifact's Yjs document so a restored
// version keeps the discussion. Deleting the artifact deletes them (cascade); trashing and restoring leave them.
export const artifactThreads = sqliteTable(
  "artifact_threads",
  {
    id: text().primaryKey(),
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    anchor: text().notNull(), // the validated anchor, JSON
    anchorKey: text("anchor_key").notNull(), // comment-core anchorKey: threads on one place, and the agent's filter by anchor
    authorType: text("author_type", { enum: ["person", "agent"] }).notNull(),
    authorId: text("author_id").notNull(),
    status: text({ enum: ["open", "resolved"] }).notNull().default("open"),
    resolvedByType: text("resolved_by_type", { enum: ["person", "agent"] }),
    resolvedById: text("resolved_by_id"),
    resolvedAt: integer("resolved_at"),
    orphanedAt: integer("orphaned_at"), // the target is gone: shown with its quote, never re-anchored
    rev: integer().notNull().default(1), // +1 per change: what ThreadsChanged.version says
    createdAt: integer("created_at").notNull(),
    lastAt: integer("last_at").notNull()
  },
  (t) => [index("artifact_threads_by_artifact").on(t.artifactId, t.status), index("artifact_threads_by_anchor").on(t.artifactId, t.anchorKey)]
)

export const artifactComments = sqliteTable(
  "artifact_comments",
  {
    id: text().primaryKey(),
    threadId: text("thread_id").notNull().references(() => artifactThreads.id, { onDelete: "cascade" }),
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    authorType: text("author_type", { enum: ["person", "agent"] }).notNull(),
    authorId: text("author_id").notNull(),
    body: text().notNull(),
    createdAt: integer("created_at").notNull(),
    editedAt: integer("edited_at")
  },
  (t) => [index("artifact_comments_by_thread").on(t.threadId, t.createdAt)]
)

// Who a comment names ("mention") or who is told of a reply ("reply"): the rows are the inbox entries (read_at null = unread).
// Zorel has no general notifications table; the routine notices are an in-memory stream, so these rows are the durable one.
export const commentMentions = sqliteTable(
  "comment_mentions",
  {
    commentId: text("comment_id").notNull().references(() => artifactComments.id, { onDelete: "cascade" }),
    subject: text({ enum: ["person", "agent"] }).notNull(),
    subjectId: text("subject_id").notNull(),
    kind: text({ enum: ["mention", "reply"] }).notNull(),
    artifactId: text("artifact_id").notNull().references(() => artifacts.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull(),
    createdAt: integer("created_at").notNull(),
    readAt: integer("read_at")
  },
  (t) => [primaryKey({ columns: [t.commentId, t.subject, t.subjectId] }), index("comment_mentions_by_subject").on(t.subject, t.subjectId, t.createdAt)]
)
