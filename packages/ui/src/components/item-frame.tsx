// The frame every Artefatos item shares (an artifact, a folder): the card's outer box, stage, title and foot, the row's columns,
// and the pointer, menu-key and drop states. ArtifactCard / FolderCard and ArtifactRow / FolderRow only fill the slots, so a folder
// and a file can never drift apart in size, radius, border, spacing or alignment.
import type { ButtonHTMLAttributes, ReactNode } from "react"
import { cx } from "../cx"

/** Selected (aria-pressed) and drop-target (data-dropping) look the same: the selection tokens. */
const STATES = "aria-pressed:bg-select data-[dropping]:bg-select"
const TITLE = "zr-art-title max-w-full min-w-0 truncate text-body-sm font-medium"
/** The tinted stage of a card: the item's `--kind` mixed low into the canvas, a hairline of it around. */
export const KIND_STAGE = "bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_srgb,var(--kind)_20%,var(--color-bg-canvas)),color-mix(in_srgb,var(--kind)_9%,var(--color-bg-canvas)))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--kind)_14%,transparent)]"

/** Pointer and keyboard events of an item: open, and the menu at the pointer (or the card's corner for the menu key). */
export const itemEvents = (onOpen: (event: React.MouseEvent) => void, onMenu?: (x: number, y: number) => void): ButtonHTMLAttributes<HTMLButtonElement> => ({
  type: "button",
  onClick: onOpen,
  onContextMenu: (event) => {
    if (!onMenu) return
    event.preventDefault()
    onMenu(event.clientX, event.clientY)
  },
  onKeyDown: (event) => {
    if (!onMenu || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return
    event.preventDefault()
    const box = event.currentTarget.getBoundingClientRect()
    onMenu(box.left + 16, box.top + 16)
  }
})

export interface CardFrameProps {
  /** What the stage draws, and the classes of its background. */
  stage: ReactNode
  stageClass: string
  title: string
  /** The left of the foot line (icon, words, time). */
  meta: ReactNode
  /** A pill or glyph before the avatar. */
  badge?: ReactNode
  avatar: ReactNode
  owner: string
  /** The hover title of the foot line. */
  footTitle: string
  className?: string | undefined
  button: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, unknown>
}

/** A grid card: one button, one tab stop; a 16:10 stage, a one-line title, and a foot with meta, badge and owner. */
export function CardFrame({ stage, stageClass, title, meta, badge, avatar, owner, footTitle, className, button }: CardFrameProps) {
  return (
    <button className={cx("zr-art-card group flex w-full cursor-default flex-col items-start gap-2 rounded-card border border-border bg-surface p-2 text-left text-fg outline-none transition-colors duration-(--dur-fast) [font-family:inherit] hover:bg-hover motion-reduce:transition-none", STATES, className)} {...button}>
      <span className={cx("zr-art-stage relative isolate aspect-[16/10] w-full overflow-hidden rounded-[calc(var(--radius-card)_-_var(--inset-card))]", stageClass)} aria-hidden>{stage}</span>
      <span className={cx(TITLE, "px-1")}>{title}</span>
      <span className="zr-art-foot flex w-full min-w-0 items-center gap-1.5 px-1 pb-0.5 text-label text-fg-dim" title={footTitle}>
        <span className="zr-art-meta flex min-w-0 flex-1 items-center gap-1 whitespace-nowrap [&>svg]:flex-none">{meta}</span>
        {badge}
        <span className="zr-art-owner inline-flex shrink-0" role="img" aria-label={owner}>{avatar}</span>
      </span>
    </button>
  )
}

export interface RowFrameProps {
  icon: ReactNode
  title: string
  /** The line under the title: what it is, then what tells it apart (its place, how much it holds). */
  facts: readonly string[]
  avatar: ReactNode
  owner: string
  time: string
  badge?: ReactNode
  className?: string | undefined
  button: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, unknown>
}

/** A list row: the icon on a tile of its kind's colour, the title over its facts, and who and when at the right edge. */
export function RowFrame({ icon, title, facts, avatar, owner, time, badge, className, button }: RowFrameProps) {
  return (
    <button className={cx("zr-art-row flex min-h-16 w-full cursor-default items-center gap-3.5 border-0 bg-transparent px-3.5 py-2.5 text-left text-fg outline-none transition-colors duration-(--dur-fast) [font-family:inherit] hover:bg-hover", STATES, className)} {...button}>
      <span className="zr-art-icon grid size-10 flex-none place-items-center rounded-item bg-[color-mix(in_srgb,var(--kind)_14%,transparent)] text-(color:--kind)" aria-hidden>{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className={TITLE}>{title}</span>
          {badge}
        </span>
        <span className="truncate text-small leading-small text-fg-muted">{facts.filter(Boolean).join(" · ")}</span>
      </span>
      <span className="flex w-36 flex-none items-center gap-2 text-small text-fg-secondary @max-[640px]:w-auto">
        {avatar}
        <span className="truncate @max-[640px]:sr-only">{owner}</span>
      </span>
      <span className="w-16 flex-none text-right @max-[640px]:w-11 text-small text-fg-muted tabular-nums">{time}</span>
    </button>
  )
}
