// The frame every Artefatos item shares (an artifact, a folder): the card's outer box, stage, title and foot, the row's columns,
// and the pointer, menu-key and drop states. ArtifactCard / FolderCard and ArtifactRow / FolderRow only fill the slots, so a folder
// and a file can never drift apart in size, radius, border, spacing or alignment.
import type { ButtonHTMLAttributes, ReactNode } from "react"
import { cx } from "../cx.ts"

/** Selected (aria-pressed) and drop-target (data-dropping) look the same: the selection tokens. */
const STATES = "aria-pressed:bg-select aria-pressed:inset-ring-1 aria-pressed:inset-ring-select-line data-[dropping]:bg-select data-[dropping]:inset-ring-1 data-[dropping]:inset-ring-select-line"
const TITLE = "zr-art-title max-w-full min-w-0 truncate text-body-sm font-medium"
/** The tinted stage of a card: the item's `--kind` mixed low into the canvas, a hairline of it around. */
export const KIND_STAGE = "bg-[radial-gradient(120%_90%_at_50%_0%,color-mix(in_srgb,var(--kind)_20%,var(--color-bg-canvas)),color-mix(in_srgb,var(--kind)_9%,var(--color-bg-canvas)))] shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--kind)_14%,transparent)]"
export const COL = "zr-art-col truncate text-small text-fg-muted [&:has(.zr-type-chip)]:flex [&:has(.zr-type-chip)]:items-center"

/** The grid and the list column widths: icon, title, kind, owner, place, time, badge. */
const ROW_COLUMNS = "grid-cols-[calc(var(--spacing)*8)_minmax(0,1fr)_calc(var(--spacing)*27.5)_calc(var(--spacing)*37.5)_calc(var(--spacing)*32.5)_calc(var(--spacing)*25)_auto]"
/** The icon box of a row. */
export const ROW_ICON = "zr-art-icon relative inline-flex size-8 items-center justify-center overflow-hidden rounded-item"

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
  iconClass?: string
  title: string
  kind: ReactNode
  /** The owner: avatar and name. */
  who: ReactNode
  place: ReactNode
  time: string
  badge?: ReactNode
  className?: string | undefined
  button: ButtonHTMLAttributes<HTMLButtonElement> & Record<`data-${string}`, unknown>
}

/** A list row: seven columns of the same widths for every item, 48px high. */
export function RowFrame({ icon, iconClass, title, kind, who, place, time, badge, className, button }: RowFrameProps) {
  return (
    <button className={cx("zr-art-row grid w-full cursor-default items-center gap-3 rounded-item border-0 bg-transparent px-3 py-2 text-left text-fg outline-none [font-family:inherit] hover:bg-hover [&_.zr-type-chip>svg]:text-(color:--kind)", ROW_COLUMNS, STATES, className)} {...button}>
      <span className={cx(ROW_ICON, iconClass)} aria-hidden>{icon}</span>
      <span className={TITLE}>{title}</span>
      <span className={COL}>{kind}</span>
      <span className={cx(COL, "zr-art-who flex items-center gap-1.5")}>{who}</span>
      <span className={cx(COL, "flex items-center gap-1.5")}>{place}</span>
      <span className={COL}>{time}</span>
      {badge}
    </button>
  )
}
