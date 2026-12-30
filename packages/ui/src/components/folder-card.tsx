import { Folder, Lock, People } from "@zorel/icons"
import type { HTMLAttributes, ReactNode } from "react"
import { cx } from "../cx"
import { type DropState, dropStyles } from "./drag"
import { itemEvents, RowFrame } from "./item-frame"

export interface FolderItemProps {
  /** Lets a screen find the folder again (to give it focus). */
  id?: string
  name: string
  /** The kind word ("Folder") shown as the type chip of the list row. */
  kind: string
  /** What is inside in words ("3 items") for the list's count column; a restricted folder says so. */
  summary: string
  time: string
  /** Who made it: a small avatar the caller draws, and their name. */
  avatar: ReactNode
  owner: string
  /** Shared beyond its creator: a quiet people glyph (its words). */
  sharedLabel?: string | undefined
  /** Seen only because of something inside it: the icon is a lock. */
  locked?: boolean | undefined
  /** An artifact is being dragged: it can land here, or will if let go now. */
  drop?: DropState
  onOpen: () => void
  /** Right-click or the keyboard menu key: where the pointer was. */
  onMenu?: (x: number, y: number) => void
  /** Drag-and-drop handlers the screen attaches (the folder is a drop target). */
  dropProps?: HTMLAttributes<HTMLElement> | undefined
  className?: string
}

const button = ({ id, drop, onOpen, onMenu, dropProps }: FolderItemProps) => ({
  ...dropProps,
  ...itemEvents(() => onOpen(), onMenu),
  "data-folder": id,
  "data-kind": "folder",
  "data-drop": drop
})

const Shared = ({ label }: { label: string }) => (
  <span className="inline-flex shrink-0 text-fg-dim" title={label} role="img" aria-label={label}><People size={14} strokeWidth={1.6} /></span>
)

/** A folder in the grid: an icon tile, its name and how much it holds, and who made it. */
export function FolderCard(item: FolderItemProps) {
  const Icon = item.locked ? Lock : Folder
  return (
    <button className={cx("zr-folder zr-folder-card flex w-full min-w-0 cursor-default items-center gap-3.5 rounded-card border border-border bg-surface px-4 py-3.5 text-left text-fg outline-none transition-colors duration-(--dur-fast) [font-family:inherit] hover:bg-hover active:bg-select motion-reduce:transition-none", dropStyles, item.className)} {...button(item)}>
      <span className="grid size-9 flex-none place-items-center rounded-control bg-control" aria-hidden><Icon size={18} strokeWidth={1.6} /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-body leading-body font-medium">{item.name}</span>
        <span className="truncate text-small leading-small text-fg-muted">{item.summary}</span>
      </span>
      {item.sharedLabel && <Shared label={item.sharedLabel} />}
      <span className="inline-flex shrink-0" role="img" aria-label={item.owner}>{item.avatar}</span>
    </button>
  )
}

/** A folder in the list: the same row as an artifact's (RowFrame), saying how much it holds. */
export function FolderRow(item: FolderItemProps) {
  const Icon = item.locked ? Lock : Folder
  return <RowFrame icon={<Icon size={20} strokeWidth={1.6} />} title={item.name} facts={[item.kind, item.summary]} avatar={item.avatar} owner={item.owner} time={item.time} badge={item.sharedLabel && <Shared label={item.sharedLabel} />} className={cx("zr-folder zr-folder-row", item.className)} button={button(item)} />
}
