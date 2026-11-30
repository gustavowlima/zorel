// A routine's steps as one calm vertical path (apps/desktop routines/flow/editor.rs card, step_actions): a card per step,
// joined by a line; a split's yes and no paths step in, each tagged. A card opens in place (one at a time) with its
// fields; + adds a step after it (on a split, on its yes or its no path); arrows move a plain step along its path; the
// bin removes one.
import { Button, Menu } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ChevronDown, ChevronUp, Plus, Trash2 } from "lucide-react"
import { tk } from "../i18n"
import { detail, KindTile, missing, title } from "./kinds"
import { ADDABLE, canMove, insertAfter, moved, order, remove, splits, validate, type Branch, type Graph, type Item } from "./model"
import { StepFields } from "./step-fields"
import type { FlowEditorState } from "./use-flow-editor"

/** The step the person should look at: what the engine refused, else the first problem the rules find. */
export function issueOf(ed: FlowEditorState, g: Graph): { node: string; message: string } | undefined {
  if (ed.failure?.node) return { node: ed.failure.node, message: ed.failure.message }
  const p = validate(g)
  if (!p?.node) return undefined
  return { node: p.node, message: (p.field ? missing(p.field) : undefined) ?? p.message }
}

function AddMenu({ ed, item }: { ed: FlowEditorState; item: Item }) {
  const n = item.node
  const paths: Array<Branch | undefined> = n.kind === "end" ? [] : splits(n.kind) ? ["yes", "no"] : [undefined]
  const entries = paths.flatMap((path) =>
    ADDABLE.map((kind) => ({
      id: `${path ?? ""}:${kind}`,
      label: path ? t("flows.list.addOn", { kind: tk(`flows.kind.${kind}`), path: tk(`flows.branch.${path}`) }) : tk(`flows.kind.${kind}`)
    }))
  )
  return (
    <Menu
      trigger={<Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.add")}><Plus size={16} aria-hidden /></Button>}
      items={entries}
      onAction={(key) => {
        const [path, kind] = key.split(":") as [string, Item["node"]["kind"]]
        ed.edit((g) => { const r = insertAfter(g, n.id, kind, (path || undefined) as Branch | undefined); queueMicrotask(() => ed.setOpen(r.id)); return r.graph })
      }}
    />
  )
}

export function StepList({ ed, g }: { ed: FlowEditorState; g: Graph }) {
  const issue = issueOf(ed, g)
  return (
    <ol className="rt-steps">
      {order(g).map((item) => {
        const n = item.node
        const open = ed.open === n.id
        const flagged = issue?.node === n.id ? issue.message : undefined
        const name = title(n)
        return (
          <li key={n.id} className="rt-step" style={{ marginInlineStart: `calc(var(--rt-indent) * ${item.depth})` }}>
            {item.branch && <span className="rt-branch" aria-label={tk(`flows.branch.${item.branch}`)}>{tk(`flows.branch.${item.branch}`)}</span>}
            <div className={`rt-card rt-stepcard${flagged ? " rt-flagged" : ""}`}>
              <div className="rt-step-head">
                <button type="button" className="rt-step-open" aria-expanded={open} onClick={() => ed.setOpen(open ? null : n.id)}>
                  <KindTile kind={n.kind} />
                  <span className="rt-item-text">
                    <span className="rt-trunc rt-name">{name}</span>
                    <span className={`rt-trunc rt-small ${flagged ? "rt-warn" : "rt-muted"}`}>{flagged ?? detail(n, ed.servers)}</span>
                  </span>
                </button>
                {canMove(g, n.id, false) && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.up", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, false))}><ChevronUp size={16} aria-hidden /></Button>}
                {canMove(g, n.id, true) && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.down", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, true))}><ChevronDown size={16} aria-hidden /></Button>}
                {n.kind !== "end" && <AddMenu ed={ed} item={item} />}
                {n.kind !== "trigger" && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.remove", { step: name })} onPress={() => { if (open) ed.setOpen(null); ed.edit((x) => remove(x, n.id)) }}><Trash2 size={16} aria-hidden /></Button>}
              </div>
              {open && (
                <div className="rt-step-body">
                  {ed.failure?.node === n.id && <p role="alert" className="rt-danger">{ed.failure.message}</p>}
                  <StepFields ed={ed} g={g} n={n} />
                </div>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

