// What every Artefatos item shares (an artifact, a folder): the row's columns, and the pointer, menu-key and drop states.
// ArtifactRow / FolderRow only fill the slots, so a folder and a file never drift apart in size, spacing or alignment.
import type { ButtonHTMLAttributes, ReactNode } from "react"
import { cx } from "../cx"

/** Selected (aria-pressed) and drop-target (data-dropping) look the same: the selection tokens. */
const STATES = "aria-pressed:bg-select data-[dropping]:bg-select"
const TITLE = "zr-art-title max-w-full min-w-0 truncate text-body-sm font-medium"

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
