import type { ReactNode } from "react"
import { AgentFace } from "./agent-face.tsx"
import { Drawer, type DrawerProps } from "./drawer.tsx"
import { PersonAvatar } from "./person-avatar.tsx"

export interface VersionItem {
  id: string
  author: { kind: "agent" | "person"; name: string; color?: string | null }
  /** What happened ("Edited the intro"), or the name given to a named version. */
  label: string
  /** The time of day, formatted by the caller. */
  time: string
  /** The group heading (the day, formatted by the caller); consecutive rows with the same one share a group. */
  day: string
  current?: boolean
  named?: boolean
}

/** Consecutive rows with the same `day` become one group, in the given order. */
export function groupByDay(rows: readonly VersionItem[]): { day: string; rows: VersionItem[] }[] {
  const groups: { day: string; rows: VersionItem[] }[] = []
  for (const row of rows) {
    const last = groups[groups.length - 1]
    if (last && last.day === row.day) last.rows.push(row)
    else groups.push({ day: row.day, rows: [row] })
  }
  return groups
}

export interface VersionRowProps {
  item: VersionItem
  selected: boolean
  currentLabel: string
  namedLabel: string
  onSelect: (id: string) => void
}

/** A plain row: author, what changed, the time; current and named are text badges, selected is `aria-current`. */
export function VersionRow({ item, selected, currentLabel, namedLabel, onSelect }: VersionRowProps) {
  const { author } = item
  return (
    <button type="button" className="zr-version" aria-current={selected || undefined} onClick={() => onSelect(item.id)}>
      {author.kind === "agent" ? <AgentFace name={author.name} color={author.color} size={24} /> : <PersonAvatar name={author.name} color={author.color} size={24} />}
      <span className="zr-version-text">
        <span className="zr-version-label">{item.label}</span>
        <span className="zr-version-sub">
          {author.name} · {item.time}
        </span>
      </span>
      {item.current && <span className="zr-version-badge">{currentLabel}</span>}
      {item.named && <span className="zr-version-badge zr-version-named">{namedLabel}</span>}
    </button>
  )
}

export interface VersionHistoryDrawerProps extends Pick<DrawerProps, "label" | "closeLabel" | "resizeLabel" | "onClose" | "onResize"> {
  title: string
  rows: readonly VersionItem[]
  selectedId?: string | null
  onSelect: (id: string) => void
  currentLabel: string
  namedLabel: string
  /** The editor's `Diff` for the selected version. */
  diff?: ReactNode
  /** Footer actions ("Restore", "Name this version", "Make a copy"). */
  footer?: ReactNode
}

/** The history of an artifact: rows grouped by day, the diff of the selected one under them, actions in the footer. */
export function VersionHistoryDrawer({ rows, selectedId, onSelect, currentLabel, namedLabel, diff, footer, ...drawer }: VersionHistoryDrawerProps) {
  return (
    <Drawer {...drawer} footer={footer}>
      <div className="zr-versions">
        {groupByDay(rows).map((group) => (
          <section key={group.day} className="zr-version-group" aria-label={group.day}>
            <h3 className="zr-version-day">{group.day}</h3>
            {group.rows.map((item) => (
              <VersionRow key={item.id} item={item} selected={item.id === selectedId} currentLabel={currentLabel} namedLabel={namedLabel} onSelect={onSelect} />
            ))}
          </section>
        ))}
      </div>
      {diff && <div className="zr-version-diff">{diff}</div>}
    </Drawer>
  )
}
