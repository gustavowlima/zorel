// Agent tools for artifacts in general (zorel_artifact_list, _read, _create, _share) (spec 044, plan 3.4) and the artifact
// the person has open beside the chat (plan 3.6). Everything goes through the turn's `ArtifactsPort` (ctx.ports.artifacts; live/agent-tools.ts backs it
// with ArtifactService and the live rooms), so access is decided there; this file shapes what an agent sees and does.
// Sharing: narrowing is applied at once, widening asks the person first (an agent never widens who sees on its own).
import type { AccessLevel, ArtifactKind, ArtifactMeta, ArtifactShare, EditableKind, SelectionContext } from "@zorel/contracts/artifacts"
import { Effect } from "effect"
import { str, textResult } from "../tools.ts"
import type { TurnToolCtx, TurnToolModule } from "./context.ts"
import { endArtifactStep, endStep, markWrite, runTool, startStep, type ToolEffect, ToolRefusal } from "./tool-effects.ts"

export interface ArtifactsPort {
  list(ctx: TurnToolCtx, filter: { readonly q?: string; readonly kind?: ArtifactKind }): Effect.Effect<ReadonlyArray<ArtifactMeta>>
  /** The artifact's current outline (what zorel_doc_read / the sheet and board readers show), with the version writes name. */
  read(ctx: TurnToolCtx, id: string): Effect.Effect<{ readonly meta: ArtifactMeta; readonly version: number; readonly text: string }, ToolRefusal>
  create(ctx: TurnToolCtx, input: { readonly kind: EditableKind; readonly title: string }): Effect.Effect<ArtifactMeta, ToolRefusal>
  share(ctx: TurnToolCtx, id: string): Effect.Effect<ArtifactShare, ToolRefusal>
  /** Applied as the person who asked: the person's own right to share decides, not the agent's. */
  setShare(ctx: TurnToolCtx, id: string, share: ArtifactShare): Effect.Effect<ArtifactShare, ToolRefusal>
}

/** One line for the tools' descriptions: what the person has open and selected, so "this" means something. */
export const focusNote = (c: SelectionContext): string =>
  `The person has artifact ${c.artifactId} (${c.kind}, saved version ${c.version}) open beside this chat${c.label ? `; selection: "${c.label}"` : ""}${c.target ? ` (${c.target})` : ""}. "This" and "here" mean that artifact: pass it as artifact.${c.excerpt ? ` Selected text: ${JSON.stringify(c.excerpt.slice(0, 1000))}` : ""}`

export const ARTIFACT_TOOLS = [
  {
    name: "zorel_artifact_list",
    description: "List the artifacts you can reach (documents, sheets, boards, tables, files), newest first: id, kind, title, access. Optional q (words in the title) and kind.",
    inputSchema: { properties: { q: { type: "string" }, kind: { type: "string" } } },
    writes: false
  },
  {
    name: "zorel_artifact_read",
    description: "Read an artifact: its kind, title, version and an outline of its content (capped). Use the kind's own tool (zorel_doc_read, zorel_sheet_read, zorel_board_read, zorel_table_read) for detail.",
    inputSchema: { properties: { artifact: { type: "string" } }, required: ["artifact"] },
    writes: false
  },
  {
    name: "zorel_artifact_create",
    description: "Create an empty document, sheet, board or table in this chat, then fill it with that kind's edit tool. Returns its id.",
    inputSchema: { properties: { kind: { type: "string", enum: ["document", "sheet", "board", "table"] }, title: { type: "string" } }, required: ["kind", "title"] },
    writes: true
  },
  {
    name: "zorel_artifact_share",
    description: "Change who can open an artifact. workspace and agents: none | view | comment | edit (comment: may read and comment, not change) (everyone on the team; every agent). add: [{subject: person|agent, id, level: view|comment|edit}]. remove: [{subject, id}]. Giving more access asks the person to approve; taking access away does not. Without any of these, returns the current sharing.",
    inputSchema: {
      properties: {
        artifact: { type: "string" },
        workspace: { type: "string", enum: ["none", "view", "comment", "edit"] },
        agents: { type: "string", enum: ["none", "view", "comment", "edit"] },
        add: { type: "array", items: { type: "object" } },
        remove: { type: "array", items: { type: "object" } }
      },
      required: ["artifact"]
    },
    writes: true
  }
] as const

// ---- sharing: the change, and whether it widens ----
const RANK: Readonly<Record<AccessLevel | "none", number>> = { none: 0, view: 1, comment: 2, edit: 3 }
const LEVELS = new Set(["none", "view", "comment", "edit"])
const levelOf = (v: unknown, fallback: AccessLevel): AccessLevel => (typeof v === "string" && LEVELS.has(v) ? (v as AccessLevel) : fallback)
type Row = ArtifactShare["rows"][number]
const rowOf = (v: unknown): Row | undefined => {
  const r = v as { subject?: unknown; id?: unknown; level?: unknown } | null
  return r && (r.subject === "person" || r.subject === "agent") && typeof r.id === "string" && r.id && (r.level === "view" || r.level === "comment" || r.level === "edit") ? { subject: r.subject, id: r.id, level: r.level } : undefined
}
const keyOf = (r: { subject: string; id: string }) => `${r.subject}:${r.id}`

/** The sharing after the asked change applied to the current one. */
export function changedShare(before: ArtifactShare, args: Record<string, unknown>): ArtifactShare {
  const rows = new Map(before.rows.map((r) => [keyOf(r), r]))
  for (const gone of Array.isArray(args.remove) ? args.remove : []) {
    const g = gone as { subject?: unknown; id?: unknown }
    if (typeof g?.subject === "string" && typeof g.id === "string") rows.delete(keyOf({ subject: g.subject, id: g.id }))
  }
  for (const added of Array.isArray(args.add) ? args.add : []) {
    const r = rowOf(added)
    if (r) rows.set(keyOf(r), r)
  }
  return { workspace: levelOf(args.workspace, before.workspace), agents: levelOf(args.agents, before.agents), rows: [...rows.values()] }
}

/** True when someone gets to see or edit more than before (a higher base level, a new row or a raised row). */
export function widens(before: ArtifactShare, after: ArtifactShare): boolean {
  if (RANK[after.workspace] > RANK[before.workspace] || RANK[after.agents] > RANK[before.agents]) return true
  const was = new Map(before.rows.map((r) => [keyOf(r), RANK[r.level]]))
  return after.rows.some((r) => RANK[r.level] > (was.get(keyOf(r)) ?? 0))
}

const said = (s: ArtifactShare) =>
  `team ${s.workspace}, agents ${s.agents}${s.rows.length ? `, ${s.rows.map((r) => `${r.subject} ${r.id} ${r.level}`).join(", ")}` : ""}`
const line = (m: ArtifactMeta) => `${m.id} | ${m.kind} | ${m.title} | ${m.access}${m.trashedAt ? " | in trash" : ""}`

// ---- handlers ----
const KINDS = new Set(["document", "sheet", "board", "table"])

const list = (port: ArtifactsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const kind = str(args.kind, 20)
    const rows = yield* port.list(ctx, { ...(str(args.q, 200) && { q: str(args.q, 200) }), ...(kind && { kind: kind as ArtifactKind }) })
    return textResult(rows.length ? rows.slice(0, 50).map(line).join("\n") : "No artifacts.")
  })

const read = (port: ArtifactsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const got = yield* port.read(ctx, str(args.artifact, 200))
    return textResult(`${line(got.meta)}\nVersion ${got.version}\n${got.text}`)
  })

const create = (port: ArtifactsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const kind = str(args.kind, 20)
    const title = str(args.title, 200)
    if (!KINDS.has(kind) || !title) return yield* new ToolRefusal({ message: "kind must be document, sheet, board or table, and title is required." })
    const s = yield* startStep(ctx, "Create artifact", "zorel_artifact_create", title)
    yield* markWrite(ctx)
    const made = yield* port.create(ctx, { kind: kind as EditableKind, title }).pipe(Effect.tapError((refused) => endStep(ctx, s, "error", refused.message)))
    yield* endArtifactStep(ctx, s, made.id, made.title)
    return textResult(`Created ${made.kind} "${made.title}" with id ${made.id}. Fill it with its edit tool.`)
  })

const share = (port: ArtifactsPort, ctx: TurnToolCtx, args: Record<string, unknown>): ToolEffect =>
  Effect.gen(function* () {
    const id = str(args.artifact, 200)
    const before = yield* port.share(ctx, id)
    const after = changedShare(before, args)
    if (JSON.stringify(after) === JSON.stringify(before)) return textResult(`Sharing: ${said(before)}.`)
    const s = yield* startStep(ctx, "Change sharing", "zorel_artifact_share", said(after))
    if (widens(before, after)) {
      const { rt, chat, row, agent } = ctx
      const outcome = yield* rt.askApproval(chat, row, agent, s, { kind: "tool", tool: "zorel_artifact_share", summary: `Share artifact ${id}`.slice(0, 100), args: `Now: ${said(before)}\nAfter: ${said(after)}`, cwd: null, params: { id, after } })
      if (outcome === "denied" || outcome === "expired") {
        yield* endStep(ctx, s, "refused")
        return yield* new ToolRefusal({ message: "The user declined. The sharing stays as it was." })
      }
    }
    yield* markWrite(ctx)
    const done = yield* port.setShare(ctx, id, after).pipe(Effect.tapError((refused) => endStep(ctx, s, "error", refused.message)))
    yield* endStep(ctx, s, "ok", said(done))
    return textResult(`Sharing is now: ${said(done)}.`)
  })

const CALLS: Readonly<Record<string, typeof list>> = { zorel_artifact_list: list, zorel_artifact_read: read, zorel_artifact_create: create, zorel_artifact_share: share }

export const artifacts: TurnToolModule = {
  defs: ARTIFACT_TOOLS,
  handle: (ctx, name, args) =>
    runTool(
      Effect.gen(function* () {
        const call = CALLS[name]
        if (!call) return yield* new ToolRefusal({ message: `Tool not available: ${name}` })
        const port = ctx.ports.artifacts
        if (!port) return yield* new ToolRefusal({ message: "Artifacts are not available on this server yet." })
        return yield* call(port, ctx, args)
      })
    )
}
