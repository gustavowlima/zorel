import type { ZIcon } from "@zorel/icons"
import type { HTMLAttributes, ReactNode } from "react"
import { Pill } from "./surface"
import { cx } from "../cx"
import { itemEvents, RowFrame } from "./item-frame"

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

const button = ({ id, selected, kindId, onOpen, onMenu, dragProps }: ArtifactItemProps) => ({
  ...dragProps,
  ...itemEvents((event) => onOpen(event.metaKey || event.ctrlKey), onMenu),
  "data-kind": kindId,
  "data-artifact": id,
  "aria-pressed": selected
})

/** A grid card: the preview on a faint tint of its kind, and a foot with the kind's icon, the title, "kind · when" and who made it. */
export function ArtifactCard(item: ArtifactItemProps) {
  const { title, kind, kindIcon: Kind, avatar, owner, place, time, preview, pill } = item
  return (
    <button className={cx("zr-art-card group flex w-full min-w-0 cursor-default flex-col overflow-hidden rounded-card border border-border bg-surface p-0 text-left text-fg outline-none transition-colors duration-(--dur-fast) [font-family:inherit] hover:bg-hover active:bg-select aria-pressed:bg-select motion-reduce:transition-none", item.className)} {...button(item)}>
      <span className="zr-art-stage block h-44 w-full overflow-hidden bg-[color-mix(in_srgb,var(--kind)_9%,var(--color-bg-canvas))] px-5.5 pt-4.5" aria-hidden>
        <span className="zr-art-paper block h-full overflow-hidden rounded-t-item border border-b-0 border-border bg-raised shadow-paper transition-transform duration-(--dur-fast) ease-out group-hover:-translate-y-0.5 motion-reduce:transition-none [&>*]:size-full">{preview}</span>
      </span>
      <span className="zr-art-foot flex w-full min-w-0 items-center gap-3 px-4 py-3.5" title={`${owner} · ${place}`}>
        <Kind size={16} strokeWidth={1.6} className="flex-none text-(color:--kind)" aria-hidden data-drag-icon="" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="zr-art-title truncate text-body leading-body font-medium">{title}</span>
          <span className="zr-art-meta truncate text-small leading-small text-fg-muted">{kind} · {time}</span>
        </span>
        {pill && <Pill className="shrink-0">{pill}</Pill>}
        <span className="zr-art-owner inline-flex shrink-0" role="img" aria-label={owner}>{avatar}</span>
      </span>
    </button>
  )
}

/** A list row with the same facts, no thumbnail. */
export function ArtifactRow(item: ArtifactItemProps) {
  const { title, kind, kindIcon: Kind, avatar, owner, place, time, pill } = item
  return <RowFrame icon={<Kind size={20} strokeWidth={1.6} data-drag-icon="" />} title={title} facts={[kind, place]} avatar={avatar} owner={owner} time={time} badge={pill && <Pill>{pill}</Pill>} className={item.className} button={button(item)} />
}
