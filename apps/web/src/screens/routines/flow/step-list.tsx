// A routine's steps as one vertical path: a card per step, a line from each to the next with "Add a step" on it, and the
// result's destination as the last card. A split's yes and no paths step in, each tagged. A card opens in place (one at a
// time) with its fields; moving and removing a step are in its ⋯.
import { Button, Collapse, IconButton, Menu, cx } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { ArrowDown, ArrowUp, ChevronDown, More, Plus, Trash } from "@zorel/icons"
import type { ReactNode } from "react"
import { tk } from "../i18n"
import { m } from "../messages"
import { Lines, Problem, Surface } from "../parts"
import { detail, kindIcon, KindTile, missing, title } from "./kinds"
import { ADDABLE, canMove, insertAfter, moved, order, remove, splits, validate, type Branch, type Graph, type Kind, type Node } from "./model"
import { StepFields } from "./step-fields"
import type { FlowEditorState } from "./use-flow-editor"

/** How far a split's yes and no paths step in. */
const INDENT_PX = 32

/** The step the person should look at: what the engine refused, else the first problem the rules find. */
export function issueOf(ed: FlowEditorState, g: Graph): { node: string; message: string } | undefined {
  if (ed.failure?.node) return { node: ed.failure.node, message: ed.failure.message }
  const p = validate(g)
  if (!p?.node) return undefined
  return { node: p.node, message: (p.field ? missing(p.field) : undefined) ?? p.message }
}

/** One place on the path: its icon, name and line, and its fields when open. */
export function PathCard({ tile, name, sub, flagged = false, open, onToggle, menu, children }: { tile: ReactNode; name: string; sub: string; /** `sub` says what is missing. */ flagged?: boolean; open: boolean; onToggle: () => void; menu?: ReactNode; children: ReactNode }) {
  return (
    <Surface className={cx("transition-colors duration-(--dur-fast) motion-reduce:transition-none", open && "border-border-strong")}>
      <div className="relative">
        <button type="button" className="group/step flex min-h-16 w-full cursor-default items-center gap-3 border-0 bg-transparent px-4 py-3 text-start text-inherit [font:inherit]" aria-expanded={open} onClick={onToggle}>
          {tile}
          <Lines>
            <Lines.Title>{name}</Lines.Title>
            <Lines.Sub className={cx("phone:line-clamp-2 phone:whitespace-normal", flagged && "text-warning")}>{sub}</Lines.Sub>
          </Lines>
          {menu && <span aria-hidden className="w-(--control-h) flex-none" />}
          <ChevronDown size={16} aria-hidden className={cx("flex-none text-fg-dim transition-[rotate,color] duration-(--dur-fast) group-hover/step:text-fg motion-reduce:transition-none", open && "rotate-180")} />
        </button>
        {menu && <div className="absolute inset-y-0 right-11 flex items-center">{menu}</div>}
      </div>
      <Collapse open={open}><div className="border-t border-border p-5 phone:p-4">{children}</div></Collapse>
    </Surface>
  )
}

/** The line down to the next card, under the icons' centre. */
export function PathLine({ children }: { children?: ReactNode }) {
  return (
    <div className={cx("relative flex items-center gap-2 pl-5.5", children ? "h-11" : "h-6")}>
      <span aria-hidden className="absolute inset-y-0 left-8 w-px bg-border-strong" />
      {children}
    </div>
  )
}

/** "+ Add a step" on the line after `from` (on one of its paths, for a split). The words show at the end of a path; elsewhere, under the pointer or the keyboard. */
function AddStep({ ed, from, branch, last }: { ed: FlowEditorState; from: string; branch: Branch | undefined; last: boolean }) {
  return (
    <PathLine>
      <Menu
        trigger={
          <Button variant="ghost" size="sm" className="group/add relative gap-2 bg-transparent! px-0 text-fg-muted" aria-label={branch ? `${t("flows.list.add")} (${tk(`flows.branch.${branch}`)})` : t("flows.list.add")}>
            <span className="grid size-5 flex-none place-items-center rounded-full border border-border-strong bg-canvas transition-colors duration-(--dur-fast) group-hover/add:bg-control group-hover/add:text-fg motion-reduce:transition-none"><Plus size={12} aria-hidden /></span>
            <span className={cx("transition-opacity duration-(--dur-fast) motion-reduce:transition-none", !last && "opacity-0 group-hover/add:opacity-100 group-focus-visible/add:opacity-100 touch:opacity-100")}>{m("addStep")}</span>
          </Button>
        }
        items={ADDABLE.map((kind) => ({ id: kind, icon: kindIcon(kind), label: tk(`flows.kind.${kind}`) }))}
        onAction={(kind) => ed.edit((g) => { const r = insertAfter(g, from, kind as Kind, branch); queueMicrotask(() => ed.setOpen(r.id)); return r.graph })}
      />
      {branch && <span className="rounded-tag bg-control px-2 text-label leading-5 text-fg-secondary">{tk(`flows.branch.${branch}`)}</span>}
    </PathLine>
  )
}

function StepMenu({ ed, g, n, name }: { ed: FlowEditorState; g: Graph; n: Node; name: string }) {
  return (
    <Menu
      trigger={<IconButton icon={More} label={m("stepActions", { step: name })} />}
      items={[
        ...(canMove(g, n.id, false) ? [{ id: "up", icon: ArrowUp, label: m("moveUp") }] : []),
        ...(canMove(g, n.id, true) ? [{ id: "down", icon: ArrowDown, label: m("moveDown") }] : []),
        { id: "remove", icon: Trash, label: m("remove"), danger: true }
      ]}
      onAction={(id) => {
        if (id !== "remove") return ed.edit((x) => moved(x, n.id, id === "down"))
        if (ed.open === n.id) ed.setOpen(null)
        ed.edit((x) => remove(x, n.id))
      }}
    />
  )
}

export function StepList({ ed, g }: { ed: FlowEditorState; g: Graph }) {
  const issue = issueOf(ed, g)
  return (
    <ol className="m-0 list-none p-0">
      {order(g).map((item) => {
        const n = item.node
        const flagged = issue?.node === n.id ? issue.message : undefined
        const name = title(n)
        const into = g.edges.find((e) => e.to === n.id && e.branch === item.branch)
        // A path that leads nowhere yet still takes a step.
        const loose: Array<Branch | undefined> = n.kind === "end" ? [] : (splits(n.kind) ? ["yes" as const, "no" as const] : [undefined]).filter((path) => !g.edges.some((e) => e.from === n.id && e.branch === path))
        return (
          <li key={n.id} style={{ marginInlineStart: INDENT_PX * item.depth }}>
            {into && <AddStep ed={ed} from={into.from} branch={item.branch} last={n.kind === "end"} />}
            <PathCard
              tile={<KindTile node={n} />}
              name={name}
              sub={flagged ?? detail(n, ed.servers)}
              flagged={flagged !== undefined}
              open={ed.open === n.id}
              onToggle={() => ed.setOpen(ed.open === n.id ? null : n.id)}
              // The start stays: its room is kept, so the arrows line up.
              menu={n.kind !== "trigger" && <StepMenu ed={ed} g={g} n={n} name={name} />}
            >
              {ed.failure?.node === n.id && <Problem role="alert" className="mb-4">{ed.failure.message}</Problem>}
              <StepFields ed={ed} g={g} n={n} />
            </PathCard>
            {loose.map((path) => <AddStep key={path ?? "next"} ed={ed} from={n.id} branch={path} last />)}
          </li>
        )
      })}
    </ol>
  )
}
