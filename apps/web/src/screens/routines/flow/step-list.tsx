// A routine's steps as one calm vertical path (apps/desktop routines/flow/editor.rs card, step_actions): a card per step,
// joined by a line; a split's yes and no paths step in, each tagged. A card opens in place (one at a time) with its
// fields; + adds a step after it (on a split, on its yes or its no path); arrows move a plain step along its path; the
// bin removes one.
import { Button, Menu, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ChevronDown, ChevronUp, Plus, Trash } from "@zorel/icons"
import { tk } from "../i18n"
import { Lines, Problem, Surface } from "../parts"
import { detail, KindTile, missing, title } from "./kinds"
import { ADDABLE, canMove, insertAfter, moved, order, remove, splits, validate, type Branch, type Graph, type Item } from "./model"
import { StepFields } from "./step-fields"
import type { FlowEditorState } from "./use-flow-editor"

/** How far a split's yes and no paths step in. */
const INDENT_PX = 28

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
    <ol className="m-0 flex list-none flex-col gap-4 p-0">
      {order(g).map((item) => {
        const n = item.node
        const open = ed.open === n.id
        const flagged = issue?.node === n.id ? issue.message : undefined
        const name = title(n)
        return (
          <li key={n.id} className="relative" style={{ marginInlineStart: INDENT_PX * item.depth }}>
            {item.branch && <span className="mb-1 inline-block rounded-control bg-control px-2 text-label text-fg-secondary" aria-label={tk(`flows.branch.${item.branch}`)}>{tk(`flows.branch.${item.branch}`)}</span>}
            <Surface className={cx("overflow-hidden", flagged && "border-warning")}>
              <div className="flex items-center gap-3 px-4 py-3">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-start text-inherit [font:inherit]" aria-expanded={open} onClick={() => ed.setOpen(open ? null : n.id)}>
                  <KindTile kind={n.kind} />
                  <Lines>
                    <Lines.Title>{name}</Lines.Title>
                    <Lines.Sub className={cx(flagged && "text-warning")}>{flagged ?? detail(n, ed.servers)}</Lines.Sub>
                  </Lines>
                </button>
                {canMove(g, n.id, false) && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.up", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, false))}><ChevronUp size={16} aria-hidden /></Button>}
                {canMove(g, n.id, true) && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.down", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, true))}><ChevronDown size={16} aria-hidden /></Button>}
                {n.kind !== "end" && <AddMenu ed={ed} item={item} />}
                {n.kind !== "trigger" && <Button variant="ghost" size="sm" className="zr-icon-button" aria-label={t("flows.list.remove", { step: name })} onPress={() => { if (open) ed.setOpen(null); ed.edit((x) => remove(x, n.id)) }}><Trash size={16} aria-hidden /></Button>}
              </div>
              {open && (
                <div className="px-4 pb-4">
                  {ed.failure?.node === n.id && <Problem role="alert">{ed.failure.message}</Problem>}
                  <StepFields ed={ed} g={g} n={n} />
                </div>
              )}
            </Surface>
          </li>
        )
      })}
    </ol>
  )
}

