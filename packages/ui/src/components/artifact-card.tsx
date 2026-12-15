import type { ZIcon } from "@zorel/icons"
import type { HTMLAttributes, ReactNode } from "react"
import { TypeChip } from "./type-chip.tsx"
import { Pill } from "./surface.tsx"
import { cx } from "../cx.ts"
import { CardFrame, itemEvents, KIND_STAGE, RowFrame } from "./item-frame.tsx"

export interface ArtifactItemProps {
  /** Lets a screen find the card again (to give it focus when the person comes back). */
  id?: string
  title: string
  /** The kind as a chip: its word and icon. */
  kind: string
  kindIcon: ZIcon
  /** Who made it: a small avatar the caller draws, and their name. */
  avatar: ReactNode
  owner: string
  /** The channel or project it belongs to, or the words for none. */
  place: string
  time: string
  /** What the artifact looks like on a grid card (a real preview, a thumbnail or a kind icon); the caller draws it. The list row shows only the kind icon. */
  preview?: ReactNode
  /** The artifact's kind (document, sheet...): its identity colour (data-kind) tints the stage, thumbnail and kind icon. */
  kindId?: string | undefined
  /** Access or presence pill text ("Compartilhado", "2 editando"). */
  pill?: string
  selected?: boolean
  /** `beside`: the person asked for the side panel (Cmd or Ctrl held). */
  onOpen: (beside: boolean) => void
  /** Right-click or the keyboard menu key: where the pointer was. */
  onMenu?: (x: number, y: number) => void
  /** Drag-and-drop handlers the screen attaches (`draggable`, `onDragStart`...): the card can be dragged onto a folder. */
  dragProps?: HTMLAttributes<HTMLElement>
  className?: string
}

// The sheet of paper and the one tilted behind it, on the stage: the kind's colour mixed low into the canvas.
const SHEET = "absolute inset-x-[9%] top-[12%] -bottom-[22%] rounded-item border border-border-strong"
const PAPER_FILL = "bg-[color-mix(in_srgb,var(--color-text)_7%,var(--color-bg-surface))]"

const button = ({ id, selected, kindId, onOpen, onMenu, dragProps }: ArtifactItemProps) => ({
  ...dragProps,
  ...itemEvents((event) => onOpen(event.metaKey || event.ctrlKey), onMenu),
  "data-kind": kindId,
  "data-artifact": id,
  "aria-pressed": selected
})

/**
 * A grid card: the kind's tinted stage with a paper sheet on it (a second sheet tilted behind), the preview drawn on the paper and
 * cropped at the stage edge; below, a one-line title and a meta line (kind, age) with the status pill and the owner at its end.
 * One button, one tab stop.
 */
export function ArtifactCard(item: ArtifactItemProps) {
  const { title, kind, kindIcon: Kind, avatar, owner, place, time, preview, pill } = item
  const stage = (
    <>
      <span className={cx(SHEET, "zr-art-back origin-[50%_100%] border-border bg-[color-mix(in_srgb,var(--color-text)_4%,var(--color-bg-surface))] [transform:translate(5%,1.5%)_rotate(2deg)]")} />
      <span className={cx(SHEET, PAPER_FILL, "zr-art-paper overflow-hidden shadow-paper transition-transform duration-(--dur-fast) ease-out group-hover:-translate-y-0.75 motion-reduce:transition-none [&>*]:size-full")}>{preview}</span>
    </>
  )
  const meta = (
    <>
      <Kind size={12} strokeWidth={1.6} className="text-(color:--kind)" aria-hidden />
      <span className="zr-art-kind min-w-0 truncate text-fg-muted">{kind}</span>
      <span aria-hidden>·</span>
      <span className="zr-art-time whitespace-nowrap">{time}</span>
    </>
  )
  return <CardFrame stage={stage} stageClass={KIND_STAGE} title={title} meta={meta} badge={pill && <Pill className="shrink-0">{pill}</Pill>} avatar={avatar} owner={owner} footTitle={`${owner} · ${place}`} className={item.className} button={button(item)} />
}

/** A list row with the same facts in columns: the plain icon of its kind (in the kind's colour), the kind as a chip, no thumbnail. */
export function ArtifactRow(item: ArtifactItemProps) {
  const { title, kind, kindIcon: Kind, avatar, owner, place, time, pill } = item
  return (
    <RowFrame
      icon={<Kind size={18} strokeWidth={1.6} className="text-(color:--kind)" />}
      title={title}
      kind={<TypeChip icon={Kind} label={kind} />}
      who={<>{avatar}{owner}</>}
      place={place}
      time={time}
      badge={pill && <Pill>{pill}</Pill>}
      className={item.className}
      button={button(item)}
    />
  )
}
