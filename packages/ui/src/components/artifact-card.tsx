import type { ReactNode } from "react"
import { Pill } from "./surface.tsx"

export interface ArtifactItemProps {
  title: string
  /** Kind label ("Documento") and the owner and time, already formatted by the caller. */
  kind: string
  owner: string
  time: string
  /** A thumbnail or a kind icon; the caller draws it. */
  thumb?: ReactNode
  /** Access or presence pill text ("Compartilhado", "2 editando"). */
  pill?: string
  selected?: boolean
  onOpen: () => void
  /** Right-click or the keyboard menu key: where the pointer was. */
  onMenu?: (x: number, y: number) => void
}

const menuProps = (onMenu: ArtifactItemProps["onMenu"]) => ({
  onContextMenu: (event: React.MouseEvent) => {
    if (!onMenu) return
    event.preventDefault()
    onMenu(event.clientX, event.clientY)
  },
  onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
    if (!onMenu || (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))) return
    event.preventDefault()
    const box = event.currentTarget.getBoundingClientRect()
    onMenu(box.left + 16, box.top + 16)
  }
})

/** A grid card: thumb on top, title, then kind and owner. One button, so the whole card is one tab stop. */
export function ArtifactCard({ title, kind, owner, time, thumb, pill, selected, onOpen, onMenu }: ArtifactItemProps) {
  return (
    <button type="button" className="zr-art-card" aria-pressed={selected} onClick={onOpen} {...menuProps(onMenu)}>
      <span className="zr-art-thumb" aria-hidden>
        {thumb}
      </span>
      <span className="zr-art-title">{title}</span>
      <span className="zr-art-meta">
        {kind} · {owner} · {time}
      </span>
      {pill && <Pill>{pill}</Pill>}
    </button>
  )
}

/** A list row with the same facts in columns. */
export function ArtifactRow({ title, kind, owner, time, thumb, pill, selected, onOpen, onMenu }: ArtifactItemProps) {
  return (
    <button type="button" className="zr-art-row" aria-pressed={selected} onClick={onOpen} {...menuProps(onMenu)}>
      <span className="zr-art-icon" aria-hidden>
        {thumb}
      </span>
      <span className="zr-art-title">{title}</span>
      <span className="zr-art-col">{kind}</span>
      <span className="zr-art-col">{owner}</span>
      <span className="zr-art-col">{time}</span>
      {pill && <Pill>{pill}</Pill>}
    </button>
  )
}
