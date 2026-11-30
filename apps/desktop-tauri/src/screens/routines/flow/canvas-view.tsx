// The steps as a flow on the canvas (apps/desktop routines/flow/canvas.rs): a card per step, paths between them, steps
// dragged anywhere; a connection drawn from a handle rewires the path (a split's yes and no are two handles); double
// click or Enter opens a step's fields in a dialog; Delete removes the selected steps.
import { Button, Dialog } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { LayoutGrid } from "lucide-react"
import { useMemo } from "react"
import { FlowCanvas, type FlowEdge, type FlowNode } from "../../../components/flow-canvas"
import { tk } from "../i18n"
import { detail, KindTile, title } from "./kinds"
import { issueOf } from "./step-list"
import { StepFields } from "./step-fields"
import { connectionProblem, layout, validate, node as nodeOf, placed, remove, rewired, splits, type Branch, type Graph } from "./model"
import type { FlowEditorState } from "./use-flow-editor"

const handleOf = (b: Branch | undefined) => b ?? "out"

export function CanvasView({ ed, g }: { ed: FlowEditorState; g: Graph }) {
  const issue = issueOf(ed, g)
  const nodes = useMemo<FlowNode[]>(
    () =>
      g.nodes.map((n) => ({
        id: n.id,
        position: { x: n.x, y: n.y },
        deletable: n.kind !== "trigger",
        data: {
          handles: [
            ...(n.kind !== "trigger" ? [{ id: "in", type: "target", side: "top" }] : []),
            ...(splits(n.kind) ? [{ id: "yes", type: "source", side: "bottom", at: 0.3 }, { id: "no", type: "source", side: "bottom", at: 0.7 }] : n.kind !== "end" ? [{ id: "out", type: "source", side: "bottom" }] : [])
          ],
          kind: n.kind,
          title: title(n),
          detail: detail(n, ed.servers),
          flagged: issue?.node === n.id ? issue.message : undefined
        }
      })),
    [g, ed.servers, issue?.node, issue?.message]
  )
  const edges = useMemo<FlowEdge[]>(
    () => g.edges.map((e) => ({ id: e.id, source: e.from, target: e.to, sourceHandle: handleOf(e.branch), targetHandle: "in", type: "smoothstep", deletable: false, label: e.branch ? tk(`flows.branch.${e.branch}`) : undefined })),
    [g]
  )
  const open = ed.open ? nodeOf(g, ed.open) : undefined
  return (
    <div className="rt-canvas">
      <FlowCanvas
        nodes={nodes}
        edges={edges}
        label={t("flows.canvas.label")}
        fitKey={ed.routineId ?? "new"}
        controls={{ zoomIn: t("flows.canvas.zoomIn"), zoomOut: t("flows.canvas.zoomOut"), fit: t("flows.canvas.fit"), map: t("flows.canvas.minimap") }}
        renderNode={(n) => {
          const d = n.data as { kind: Graph["nodes"][number]["kind"]; title: string; detail: string; flagged?: string }
          return (
            <div className={`rt-card rt-cardnode${d.flagged ? " rt-flagged" : ""}`}>
              <KindTile kind={d.kind} />
              <span className="rt-item-text">
                <button type="button" className="rt-node-open rt-trunc rt-name" onClick={() => ed.setOpen(n.id)} onKeyDown={(e) => e.key === "Enter" && ed.setOpen(n.id)}>{d.title}</button>
                <span className={`rt-trunc rt-small ${d.flagged ? "rt-warn" : "rt-muted"}`}>{d.flagged ?? d.detail}</span>
              </span>
            </div>
          )
        }}
        onNodesMoved={(moves) => ed.edit((x) => placed(x, moves))}
        isConnectionValid={(c) => {
          const from = nodeOf(g, c.source)
          const to = nodeOf(g, c.target)
          const branch = c.sourceHandle === "yes" || c.sourceHandle === "no" ? c.sourceHandle : undefined
          return !!from && !!to && from.id !== to.id && connectionProblem(from.kind, to.kind, branch) === undefined
        }}
        onConnectHandles={(c) => {
          const branch = c.sourceHandle === "yes" || c.sourceHandle === "no" ? c.sourceHandle : undefined
          const next = rewired(g, c.source, branch, c.target)
          // A step still missing a setting is fine (it shows flagged, as in the list); a broken shape is not.
          if (validate0(next)) ed.setFailure({ message: t("flows.canvas.refused"), conflict: false })
          else ed.edit(() => next)
        }}
        onNodeOpen={(id) => ed.setOpen(id)}
        onNodesDelete={(ids) => ed.edit((x) => ids.reduce((acc, id) => remove(acc, id), x))}
      />
      <div className="rt-canvas-tools">
        <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.canvas.arrange")} onPress={() => ed.edit((x) => layout(x))}><LayoutGrid size={16} aria-hidden /></Button>
      </div>
      <Dialog title={open ? title(open) : ""} isOpen={open !== undefined} onClose={() => ed.setOpen(null)} width={640}>
        {open && <StepFields ed={ed} g={g} n={open} />}
        <div className="rt-row-end"><Button variant="secondary" onPress={() => ed.setOpen(null)}>{t("common.close")}</Button></div>
      </Dialog>
    </div>
  )
}

/** A broken shape (a loop, a stray, two ways on), as opposed to a setting still missing. */
function validate0(g: Graph): boolean {
  const p = validate(g)
  return p !== null && p.field === undefined
}
