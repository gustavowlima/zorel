# Comments (proposal)

Status: proposal, 2026-12-07. Nothing built yet. Goal: threaded comments on every artifact kind (doc, sheet, board, table), anchored to
the thing being discussed (a text range, a cell, an element or frame, a record or a cell of a record), with @mentions of people and
agents, resolve/reopen, and the same access rules, live updates and agent parity as the rest of the artifacts.

## 1. Principles

- One comment system, kind-agnostic. A comment stores an **anchor** (an address, like an embedded reference), never a copy of content.
- Comments are **not** part of the document: they are not in the Yjs doc, not in versions, not in exports. Reason: a viewer-with-comment
  role must comment without write access to the content, and a restored version must not erase the discussion.
- Permission model: a new level between view and edit, `comment` (viewers can read comments; commenters add; editors also resolve any;
  an author edits or deletes only their own). Access is checked by the same artifact reader, so a person who cannot see the artifact
  cannot see its comments and a denied artifact leaks nothing (same rule as references).
- Agents are first-class: they can be @mentioned, read comments and reply or resolve through tools, with the author shown as the agent.

## 2. Model (`packages/comment-core`, pure TS)

```
Comment = { id, artifact, thread, author: {kind: "person"|"agent", id}, body: Rich, createdAt, editedAt?, mentions: Id[] }
Thread  = { id, artifact, anchor: Anchor, status: "open"|"resolved", resolvedBy?, resolvedAt?, createdAt, count, lastAt }
Anchor  = { kind, ...per-kind address, quote?: string, v: number }   // quote = the text/label seen when created, for display when orphaned
```

Anchor by kind (one dictionary `ANCHORS[kind] = { encode, resolve, locate, label }`, no chain on the kind):

| Kind | Anchor | Survives edits by |
|---|---|---|
| doc | Yjs **relative positions** (start, end) of a range, or a block id for a whole block | the CRDT: relative positions follow concurrent edits |
| sheet | tab id + row id + col id (a cell) or a range of ids | stable row/col ids, not A1 |
| board | element id or frame id (+ optional world point for a pin on empty canvas) | element ids |
| table | record id (+ field id for a cell) | record/field ids |

- **Orphaned**: when the target is gone (text deleted, row removed, element deleted) the thread stays, marked `orphaned`, shows its
  `quote` and can be resolved or deleted; it never silently disappears and never re-anchors to something else.
- `body` is plain text with `@mentions` and links in phase 1 (rich text later). Max 4,000 chars; server validates.

## 3. Server

- Tables `artifact_threads`, `artifact_comments` (+ `comment_mentions`), migrations via drizzle like `artifact_refs`.
- Routes (all through the artifact access check, `comment` level): `GET /api/artifacts/:id/threads?status=&since=`,
  `POST .../threads` (anchor + first comment), `POST .../threads/:t/comments`, `PATCH`/`DELETE` a comment (author), `POST
  .../threads/:t/resolve|reopen`. Rate-limited per actor; bodies capped; anchors validated per kind by the kind adapter
  (`adapter.validateAnchor`), so an agent or client cannot invent an address.
- Push: the existing `changes` stream gets `ThreadsChanged { artifact, thread, version }` (no content); clients refetch the thread.
  No polling except after a failure, same as the ref store.
- Notifications: a mention or a reply to your thread creates an inbox entry (reuse the existing notifications channel; a mention of an
  agent starts nothing by itself, see agents).
- Delete of an artifact removes its threads; a version restore leaves them (anchors re-resolve, otherwise orphaned).

## 4. Web (shared, `apps/web/src/artifacts/comments`)

- **Panel**: a right drawer (shared `Drawer`) listing threads, filter open/resolved/mine, sorted by position or by time, count badge on
  the shell's "Comments" button. A thread: author avatar (`PersonAvatar`/agent rings), time, body, replies, composer with @ picker
  (people and agents with access), resolve/reopen, "go to" (focuses the anchor through the kind's `locate`).
- **Per-kind affordance**, each an `ANCHORS` entry plus a thin editor hook, never branching in the shell:
  doc: selection bubble "Comment" + highlight of the range (open = tinted, resolved = hidden, hover/active = stronger) + margin dot;
  sheet: cell comment marker (corner triangle) + popover on the cell; board: comment tool (C) drops a pin, or "Comment" on a selected
  element; pins drawn on the overlay canvas, avatar-sized, not part of the scene; table: record/cell marker in the gutter.
- Shortcut: `Mod+Alt+M` on the selection in every kind; `Esc` closes; fully keyboard reachable; reduced motion respected.
- Read-only viewers with the `comment` role see the affordances; plain viewers see threads read-only if the owner allows it.
- Design: tokens only, concentric radii, opaque cards, `EmptyState` scene for "no comments", dark theme only.

## 5. Agents

- Tools with parity: `zorel_comments_read` (threads of an artifact, filter open / by anchor, includes the anchored quote),
  `zorel_comment_add` (thread on an anchor, or reply), `zorel_comment_resolve`. Batch capped; errors `{index, code, message}`.
- An agent comments as itself (its own author id). A person @mentioning an agent shows it in the agent's inbox as a suggestion to
  open the thread; it acts only when the person asks in chat or the agent is configured to watch mentions. Sharing is never widened.
- Presence: while an agent writes a comment its working target is the anchor (existing presence channel).

## 6. Edge cases to decide in code review

Resolved thread whose anchor is later edited (stays resolved); reply after resolve (reopens); mention of someone without access
(blocked with an offer to share, never leaks); comment on an embed in a board (anchors the board element, not the source); copy/paste
of text that holds a comment range (the copy has none); public link viewers (no comments in phase 1); export (comments omitted
unless the person asks to include them, as an appendix).

## 7. Phases

1. **Core + doc + board**: comment-core, server tables/routes/push, shared panel and composer, doc range comments, board pins and
   element comments, agent read/add/resolve, mentions with inbox entry.
2. **Sheet and table**: cell/record anchors, markers, per-kind popovers.
3. **Polish**: reactions, rich body, orphan handling UI, "include in export", comment-only share role in the share dialog,
   public-link comments.

## 8. Decisions to confirm

- Comments live **outside** the Yjs doc (recommended) versus inside it.
- New `comment` access level between view and edit (recommended).
- Phase 1 scope above (doc + board first, sheet and table in phase 2), with agents included from the start.
