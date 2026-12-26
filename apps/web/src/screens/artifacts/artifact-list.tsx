// The artifacts of the screen as date groups, in a grid of cards or as rows. Rows are virtualised (VirtualRows windows past
// 40); a grid shows at most the 200 the screen asks for, with thumbnails fetched only once they scroll into view.
import { formatAge } from "@zorel/i18n"
import { AgentFace, ArtifactCard, ArtifactRow, FolderCard, FolderRow, PersonAvatar, cx, type ArtifactItemProps, type FolderItemProps } from "@zorel/ui"
import type { ArtifactFolder, ArtifactMeta, DateGroupKey } from "@zorel/client"
import { VirtualRows } from "../../components/virtual-rows"
import { m as shell } from "../../artifacts/shell/messages"
import type { Who } from "../../artifacts/shell/use-who"
import { m } from "./messages"
import { groupByDate } from "@zorel/client"
import { ARTIFACT_DRAG } from "./folder-rules"
import { entryId, entryTime, rowsOf, type Entry, type Row } from "./rules"
import { Preview } from "./previews"
import { shownOf } from "../../artifacts/shared/shown-title"
import { KIND_ICON } from "./kind-icons"

export type ViewMode = "grid" | "list"
// The groups of the list: a column of sections with room between them.
const GROUPS = "flex min-h-30 flex-col gap-6"

const GROUP: Readonly<Record<DateGroupKey, "groupToday" | "groupWeek" | "groupMonth" | "groupOlder">> = { today: "groupToday", week: "groupWeek", month: "groupMonth", older: "groupOlder" }

interface Props {
  /** Artifacts and folders, in the order to show. */
  items: readonly Entry[]
  /** The card and row facts of a folder (see `useFolderFacts`). */
  folderFacts: (f: ArtifactFolder) => FolderItemProps
  mode: ViewMode
  selectedId: string | null
  whoOf: (kind: "person" | "agent", id: string) => Who
  /** `beside`: the side panel was asked for (Cmd or Ctrl held). */
  onOpen: (a: ArtifactMeta, beside: boolean) => void
  /** The name of the project or channel an artifact lives in, null for none. */
  placeOf: (a: ArtifactMeta) => string | null
  onMenu: (a: ArtifactMeta, x: number, y: number) => void
  /** The empty area of the list: right-click or the menu key. */
  onAreaMenu: (x: number, y: number) => void
  /** Under date headings (the list ordered by change) or one flat run. */
  grouped: boolean
  /** An artifact the person edits can be dragged onto a folder. */
  draggable?: boolean
}

export function ArtifactList({ items, folderFacts, mode, selectedId, whoOf, placeOf, onOpen, onMenu, onAreaMenu, grouped, draggable = false }: Props) {
  const facts = (a: ArtifactMeta): ArtifactItemProps => {
    const who = whoOf(a.ownerType, a.ownerId)
    return {
      id: a.id,
      title: shownOf(a),
      kind: shell(`kind.${a.kind}` as "kind.document"),
      kindIcon: KIND_ICON[a.kind],
      kindId: a.kind,
      avatar: a.ownerType === "agent" ? <AgentFace name={who.name} color={who.color} size={18} /> : <PersonAvatar name={who.name} color={who.color} size={18} />,
      owner: who.name,
      place: placeOf(a) ?? (mode === "grid" ? m("noPlace") : ""),
      time: formatAge(a.updatedAt),
      selected: a.id === selectedId,
      ...(draggable && a.access === "edit" && { dragProps: { draggable: true, onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData(ARTIFACT_DRAG, a.id); e.dataTransfer.effectAllowed = "move" } } }),
      onOpen: (beside) => onOpen(a, beside),
      onMenu: (x, y) => onMenu(a, x, y),
      ...(mode === "grid" && { preview: <Preview artifact={a} /> })
    }
  }
  // One look per kind of entry, picked from a table by the entry's type.
  const CARD: { readonly [T in Entry["type"]]: (e: Extract<Entry, { type: T }>) => React.ReactNode } = {
    artifact: ({ artifact }) => <ArtifactCard key={artifact.id} {...facts(artifact)} />,
    folder: ({ folder }) => <FolderCard key={folder.id} {...folderFacts(folder)} />
  }
  const ROW: { readonly [T in Entry["type"]]: (e: Extract<Entry, { type: T }>) => React.ReactNode } = {
    artifact: ({ artifact }) => <ArtifactRow {...facts(artifact)} />,
    folder: ({ folder }) => <FolderRow {...folderFacts(folder)} />
  }
  const draw = <T extends Entry>(table: { readonly [K in Entry["type"]]: (e: Extract<Entry, { type: K }>) => React.ReactNode }, e: T) => (table[e.type] as (e: Entry) => React.ReactNode)(e)
  const heading = (key: DateGroupKey, count: number) => (
    <h2 className="m-0 text-small leading-small font-semibold text-fg-secondary">
      {m(GROUP[key])} <span className="ml-1 font-normal text-fg-dim">{count}</span>
    </h2>
  )
  const area = { onContextMenu: (event: React.MouseEvent) => { if (event.target === event.currentTarget) { event.preventDefault(); onAreaMenu(event.clientX, event.clientY) } } }

  if (mode === "grid") {
    return (
      <section className={GROUPS} aria-label={m("listLabel")} {...area}>
        {(grouped ? groupByDate(items.map((entry) => ({ entry, updatedAt: entryTime(entry) }))).map((g) => ({ key: g.key, items: g.items.map((x) => x.entry) })) : [{ key: null, items }]).map((group) => (
          <section key={group.key ?? "flat"} className="flex flex-col gap-2.5" aria-label={group.key ? m(GROUP[group.key]) : m("listLabel")}>
            {group.key && heading(group.key, group.items.length)}
            <div className="grid grid-cols-[repeat(auto-fill,minmax(--spacing(55),1fr))] gap-3">
              {group.items.map((e) => draw(CARD, e))}
            </div>
          </section>
        ))}
      </section>
    )
  }
  const rows = rowsOf(items, undefined, grouped)
  // Each date is a card of rows. The list is flat (it mounts only what is in view), so a row draws its own part of the card.
  const render = (row: Row, index: number) => {
    if (row.type === "heading") return heading(row.key, row.count)
    const first = rows[index - 1]?.type !== "item"
    const last = rows[index + 1]?.type !== "item"
    return <div className={cx("overflow-hidden border-x border-t border-border bg-surface", first && "rounded-t-card", last && "rounded-b-card border-b")}>{draw(ROW, row.entry)}</div>
  }
  return (
    <div className={cx("@container", GROUPS)} {...area}>
      <VirtualRows
        items={rows}
        getKey={(row) => (row.type === "heading" ? `h:${row.key}` : entryId(row.entry))}
        estimate={65}
        list
        label={m("listLabel")}
        className="m-0 list-none p-0 [&_h2]:px-1 [&_h2]:pt-6 [&_h2]:pb-2.5 [&>:first-child_h2]:pt-1"
        render={render}
      />
    </div>
  )
}
