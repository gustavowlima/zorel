// Artifacts or folders of the screen, in a grid of cards or as rows, under date headings when ordered by change. Rows are
// virtualised (VirtualRows windows past 40); a grid shows at most what the screen asks for, with thumbnails fetched only once
// they scroll into view.
import { formatAge, formatTime } from "@zorel/i18n"
import { AgentFace, ArtifactCard, ArtifactRow, FolderCard, FolderRow, PersonAvatar, cx, type ArtifactItemProps, type FolderItemProps, startDrag } from "@zorel/ui"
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

const GROUP: Readonly<Record<DateGroupKey, "groupToday" | "groupWeek" | "groupMonth" | "groupOlder">> = { today: "groupToday", week: "groupWeek", month: "groupMonth", older: "groupOlder" }
const GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,--spacing(75)),1fr))] gap-5 phone:gap-3"
const MINUTE = 60_000
const EIGHT_WEEKS = 56 * 86_400_000

/** "há 5 dias"; under a minute and past eight weeks `formatAge` already reads as a moment or a date. */
export function ago(at: number, now = Date.now()) {
  const age = formatAge(at, now)
  return age && now - at >= MINUTE && now - at < EIGHT_WEEKS ? m("ago", { age }) : age
}
/** A card's "when": the clock for today, else how long ago. */
const when = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? formatTime(at) : ago(at))

export interface ArtifactContext {
  selectedId: string | null
  whoOf: (kind: "person" | "agent", id: string) => Who
  /** `beside`: the side panel was asked for (Cmd or Ctrl held). */
  onOpen: (a: ArtifactMeta, beside: boolean) => void
  /** The name of the project or channel an artifact lives in, null for none. */
  placeOf: (a: ArtifactMeta) => string | null
  onMenu: (a: ArtifactMeta, x: number, y: number) => void
  /** An artifact the person edits can be dragged onto a folder. */
  draggable?: boolean
}

export const faceOf = (a: ArtifactMeta, who: Who, size: number) => (a.ownerType === "agent" ? <AgentFace name={who.name} color={who.color} size={size} /> : <PersonAvatar name={who.name} color={who.color} size={size} />)

export const dragOf = (a: ArtifactMeta, draggable: boolean | undefined) =>
  draggable && a.access === "edit" ? { draggable: true, onDragStart: (e: React.DragEvent<HTMLElement>) => startDrag(e, { type: ARTIFACT_DRAG, data: a.id, label: shownOf(a) }) } : undefined

interface Props extends ArtifactContext {
  /** Artifacts or folders, in the order to show. */
  items: readonly Entry[]
  /** The card and row facts of a folder (see `useFolderFacts`). */
  folderFacts: (f: ArtifactFolder) => FolderItemProps
  mode: ViewMode
  label: string
  /** The empty area of the list: right-click or the menu key. */
  onAreaMenu: (x: number, y: number) => void
  /** Under date headings (the list ordered by change) or one flat run. */
  grouped: boolean
}

export function ArtifactList({ items, folderFacts, mode, label, selectedId, whoOf, placeOf, onOpen, onMenu, onAreaMenu, grouped, draggable = false }: Props) {
  const facts = (a: ArtifactMeta): ArtifactItemProps => {
    const who = whoOf(a.ownerType, a.ownerId)
    const drag = dragOf(a, draggable)
    return {
      id: a.id,
      title: shownOf(a),
      kind: shell(`kind.${a.kind}` as "kind.document"),
      kindIcon: KIND_ICON[a.kind],
      kindId: a.kind,
      avatar: faceOf(a, who, mode === "grid" ? 22 : 18),
      owner: who.name,
      place: placeOf(a) ?? (mode === "grid" ? m("noPlace") : ""),
      time: mode === "grid" ? when(a.updatedAt) : formatAge(a.updatedAt),
      selected: a.id === selectedId,
      ...(drag && { dragProps: drag }),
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
  const heading = (key: DateGroupKey) => <h3 className="m-0 text-small leading-small font-medium text-fg-muted">{m(GROUP[key])}</h3>
  const area = { onContextMenu: (event: React.MouseEvent) => { if (event.target === event.currentTarget) { event.preventDefault(); onAreaMenu(event.clientX, event.clientY) } } }

  if (mode === "grid") {
    return (
      <section className="flex flex-col gap-7" aria-label={label} {...area}>
        {(grouped ? groupByDate(items.map((entry) => ({ entry, updatedAt: entryTime(entry) }))).map((g) => ({ key: g.key, items: g.items.map((x) => x.entry) })) : [{ key: null, items }]).map((group) => (
          <section key={group.key ?? "flat"} className="flex flex-col gap-3" aria-label={group.key ? m(GROUP[group.key]) : label}>
            {group.key && heading(group.key)}
            <div className={GRID}>{group.items.map((e) => draw(CARD, e))}</div>
          </section>
        ))}
      </section>
    )
  }
  const rows = rowsOf(items, undefined, grouped)
  // Each date is a card of rows. The list is flat (it mounts only what is in view), so a row draws its own part of the card.
  const render = (row: Row, index: number) => {
    if (row.type === "heading") return heading(row.key)
    const first = rows[index - 1]?.type !== "item"
    const last = rows[index + 1]?.type !== "item"
    return <div className={cx("overflow-hidden border-x border-border bg-surface", first ? "rounded-t-card border-t" : "relative after:pointer-events-none after:absolute after:inset-x-5 after:top-0 after:h-px after:bg-border phone:after:inset-x-4", last && "rounded-b-card border-b")}>{draw(ROW, row.entry)}</div>
  }
  return (
    <div className="@container flex flex-col" {...area}>
      <VirtualRows
        items={rows}
        getKey={(row) => (row.type === "heading" ? `h:${row.key}` : entryId(row.entry))}
        estimate={65}
        list
        label={label}
        className="m-0 list-none p-0 [&_h3]:pt-7 [&_h3]:pb-3 [&>:first-child_h3]:pt-0"
        render={render}
      />
    </div>
  )
}
