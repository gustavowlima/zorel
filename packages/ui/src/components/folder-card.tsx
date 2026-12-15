import { Folder, Lock, People } from "@zorel/icons"
import type { HTMLAttributes, ReactNode } from "react"
import { cx } from "../cx.ts"
import { FolderArt } from "./folder-art.tsx"
import { CardFrame, itemEvents, KIND_STAGE, RowFrame } from "./item-frame.tsx"
import { TypeChip } from "./type-chip.tsx"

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
  /** Nothing inside: the drawing shows an empty folder. */
  empty?: boolean | undefined
  /** Seen only because of something inside it: the plate shows a lock. */
  locked?: boolean | undefined
  /** An artifact is being dragged over it: it will land here. */
  dropping?: boolean | undefined
  onOpen: () => void
  /** Right-click or the keyboard menu key: where the pointer was. */
  onMenu?: (x: number, y: number) => void
  /** Drag-and-drop handlers the screen attaches (the folder is a drop target). */
  dropProps?: HTMLAttributes<HTMLElement> | undefined
  className?: string
}

const button = ({ id, dropping, onOpen, onMenu, dropProps }: FolderItemProps) => ({
  ...dropProps,
  ...itemEvents(() => onOpen(), onMenu),
  "data-folder": id,
  "data-kind": "folder",
  "data-dropping": dropping || undefined
})

/** A stable small number from the name, so each folder is drawn a little differently. */
const seedOf = (name: string) => [...name].reduce((n, c) => n + c.charCodeAt(0), 0)

const Shared = ({ label }: { label: string }) => (
  <span className="inline-flex shrink-0 text-fg-dim" title={label} role="img" aria-label={label}><People size={14} strokeWidth={1.6} /></span>
)

/** A folder in the grid: the same card as an artifact's (CardFrame), its stage the folder drawing. */
export function FolderCard(item: FolderItemProps) {
  const meta = (
    <>
      <Folder size={12} strokeWidth={1.6} className="text-(color:--kind)" aria-hidden />
      <span className="zr-art-kind min-w-0 truncate text-fg-muted">{item.kind}</span>
      <span aria-hidden>·</span>
      <span className="zr-art-time whitespace-nowrap">{item.time}</span>
    </>
  )
  return (
    <CardFrame
      stage={<FolderArt state={item.locked ? "restricted" : item.empty ? "empty" : "filled"} seed={seedOf(item.name)} />}
      stageClass={KIND_STAGE}
      title={item.name}
      meta={meta}
      badge={item.sharedLabel && <Shared label={item.sharedLabel} />}
      avatar={item.avatar}
      owner={item.owner}
      footTitle={item.owner}
      className={cx("zr-folder zr-folder-card", item.className)}
      button={button(item)}
    />
  )
}

/** A folder in the list: the same row as an artifact's (RowFrame): the folder icon, name, kind chip, owner, count, time. */
export function FolderRow(item: FolderItemProps) {
  const Icon = item.locked ? Lock : Folder
  return (
    <RowFrame
      icon={<Icon size={18} strokeWidth={1.6} className="text-fg-muted" />}
      title={item.name}
      kind={<TypeChip icon={Folder} label={item.kind} />}
      who={<>{item.avatar}{item.owner}</>}
      place={item.summary}
      time={item.time}
      badge={item.sharedLabel && <Shared label={item.sharedLabel} />}
      className={cx("zr-folder zr-folder-row", item.className)}
      button={button(item)}
    />
  )
}
