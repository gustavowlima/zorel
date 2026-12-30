// A routine's steps as one calm vertical path (apps/desktop routines/flow/editor.rs card, step_actions): one card, a hairline
// between steps; a split's yes and no paths step in, each tagged. A step opens in place (one at a time) with its
// fields; + adds a step after it (on a split, on its yes or its no path); arrows move a plain step along its path; the
// bin removes one.
import { IconButton, Menu, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ChevronDown, ChevronUp, Plus, Trash } from "@zorel/icons"
import { tk } from "../i18n"
import { Lines, Problem, Surface } from "../parts"
import { detail, kindIcon, KindTile, missing, title } from "./kinds"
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

/** The room of an action a row does not have. */
const SLOT = "size-(--control-h-sm) flex-none"

function AddMenu({ ed, item }: { ed: FlowEditorState; item: Item }) {
  const n = item.node
  const paths: Array<Branch | undefined> = n.kind === "end" ? [] : splits(n.kind) ? ["yes", "no"] : [undefined]
  const entries = paths.flatMap((path) =>
    ADDABLE.map((kind) => ({
      id: `${path ?? ""}:${kind}`,
      icon: kindIcon(kind),
      label: path ? t("flows.list.addOn", { kind: tk(`flows.kind.${kind}`), path: tk(`flows.branch.${path}`) }) : tk(`flows.kind.${kind}`)
    }))
  )
  return (
    <Menu
      trigger={<IconButton icon={Plus} label={t("flows.list.add")} />}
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
    <Surface as="ol" className="m-0 list-none px-5 py-0 phone:px-4">
      {order(g).map((item) => {
        const n = item.node
        const open = ed.open === n.id
        const flagged = issue?.node === n.id ? issue.message : undefined
        const name = title(n)
        return (
          <li key={n.id} className="border-t border-border first:border-t-0" style={{ marginInlineStart: INDENT_PX * item.depth }}>
            {item.branch && <span className="mt-3 inline-block rounded-control bg-control px-2 text-label text-fg-secondary">{tk(`flows.branch.${item.branch}`)}</span>}
            <div className="flex min-h-17 items-center gap-3 py-3">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-3 border-0 bg-transparent p-0 text-start text-inherit [font:inherit]" aria-expanded={open} onClick={() => ed.setOpen(open ? null : n.id)}>
                <KindTile kind={n.kind} />
                <Lines>
                  <Lines.Title>{name}</Lines.Title>
                  <Lines.Sub className={cx(flagged && "text-warning")}>{flagged ?? detail(n, ed.servers)}</Lines.Sub>
                </Lines>
              </button>
              {/* Adding and removing keep their column on every row: the start has nothing to remove, the end nothing to add. */}
              <div className="flex flex-none items-center gap-1">
              {canMove(g, n.id, false) && <IconButton icon={ChevronUp} label={t("flows.list.up", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, false))} />}
              {canMove(g, n.id, true) && <IconButton icon={ChevronDown} label={t("flows.list.down", { step: name })} onPress={() => ed.edit((x) => moved(x, n.id, true))} />}
              {n.kind === "end" ? <span className={SLOT} /> : <AddMenu ed={ed} item={item} />}
              {n.kind === "trigger" ? <span className={SLOT} /> : <IconButton icon={Trash} label={t("flows.list.remove", { step: name })} onPress={() => { if (open) ed.setOpen(null); ed.edit((x) => remove(x, n.id)) }} />}
              </div>
            </div>
            {open && (
              <div className="pb-4">
                {ed.failure?.node === n.id && <Problem role="alert">{ed.failure.message}</Problem>}
                <StepFields ed={ed} g={g} n={n} />
              </div>
            )}
          </li>
        )
      })}
    </Surface>
  )
}

