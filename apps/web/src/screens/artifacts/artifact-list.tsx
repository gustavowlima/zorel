// The artifacts of the screen as date groups, in a grid of cards or as rows. Rows are virtualised (VirtualRows windows past
// 40); a grid shows at most the 200 the screen asks for, with thumbnails fetched only once they scroll into view.
import { formatAge } from "@zorel/i18n"
import { ArtifactCard, ArtifactRow, type ArtifactItemProps } from "@zorel/ui"
import type { ArtifactMeta, DateGroupKey } from "@zorel/client"
import { Fragment } from "react"
import { VirtualRows } from "../../components/virtual-rows"
import { m as shell } from "../../artifacts/shell/messages"
import type { Who } from "../../artifacts/shell/use-who"
import { m } from "./messages"
import { groupByDate } from "@zorel/client"
import { rowsOf, type Row } from "./rules"
import { Thumb } from "./thumb"

export type ViewMode = "grid" | "list"
const GROUP: Readonly<Record<DateGroupKey, "groupToday" | "groupWeek" | "groupMonth" | "groupOlder">> = { today: "groupToday", week: "groupWeek", month: "groupMonth", older: "groupOlder" }

interface Props {
  items: readonly ArtifactMeta[]
  mode: ViewMode
  selectedId: string | null
  whoOf: (kind: "person" | "agent", id: string) => Who
  onOpen: (a: ArtifactMeta) => void
  onMenu: (a: ArtifactMeta, x: number, y: number) => void
  /** The empty area of the list: right-click or the menu key. */
  onAreaMenu: (x: number, y: number) => void
}

export function ArtifactList({ items, mode, selectedId, whoOf, onOpen, onMenu, onAreaMenu }: Props) {
  const facts = (a: ArtifactMeta): ArtifactItemProps => ({
    title: a.title,
    kind: shell(`kind.${a.kind}` as "kind.document"),
    owner: whoOf(a.ownerType, a.ownerId).name,
    time: formatAge(a.updatedAt),
    selected: a.id === selectedId,
    onOpen: () => onOpen(a),
    onMenu: (x, y) => onMenu(a, x, y),
    thumb: <Thumb artifact={a} width={mode === "grid" ? 480 : 96} />
  })
  const area = { onContextMenu: (event: React.MouseEvent) => { if (event.target === event.currentTarget) { event.preventDefault(); onAreaMenu(event.clientX, event.clientY) } } }

  if (mode === "grid") {
    return (
      <div className="art-groups" aria-label={m("listLabel")} role="region" {...area}>
        {groupByDate(items).map((group) => (
          <section key={group.key} className="art-group" aria-label={m(GROUP[group.key])}>
            <h2 className="art-heading">{m(GROUP[group.key])}</h2>
            <div className="art-grid">
              {group.items.map((a) => (
                <ArtifactCard key={a.id} {...facts(a)} />
              ))}
            </div>
          </section>
        ))}
      </div>
    )
  }
  const render = (row: Row) =>
    row.type === "heading" ? <h2 className="art-heading">{m(GROUP[row.key])}</h2> : <ArtifactRow {...facts(row.artifact)} />
  return (
    <div className="art-groups" {...area}>
      <VirtualRows
        items={rowsOf(items)}
        getKey={(row) => (row.type === "heading" ? `h:${row.key}` : row.artifact.id)}
        estimate={52}
        list
        label={m("listLabel")}
        className="art-rows"
        render={(row) => <Fragment>{render(row)}</Fragment>}
      />
    </div>
  )
}
