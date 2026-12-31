// The one region beside a conversation: the side panel's tabs, or what was opened from the chat (a task's session, a command's
// output, an agent's session) in their place. One edge drags (or takes the arrow keys), from 360 to what leaves the
// conversation its room; the width is kept on this computer and never changes with what is inside.
import { t } from "@zorel/i18n"
import { SidePanel, Splitter } from "@zorel/ui"
import { createContext, type CSSProperties, type ReactNode, useCallback, useState } from "react"
import { read, write } from "../../../platform/local-store"
import { DEFAULT_WIDTH, MIN_WIDTH, sideMax } from "./tabs"

const WIDTH_KEY = "zorel.sidePanelWidth"

function storedWidth(): number {
  const width = Number(read(WIDTH_KEY))
  return width >= MIN_WIDTH ? width : DEFAULT_WIDTH
}

/** The width the region shares with the conversation. */
function useSharedRoom() {
  const [room, setRoom] = useState<number>()
  const watch = useCallback((node: HTMLElement | null) => {
    if (!node || typeof ResizeObserver === "undefined") return
    // Past the Presence wrapper, which draws no box of its own.
    let row = node.parentElement
    while (row && getComputedStyle(row).display === "contents") row = row.parentElement
    if (!row) return
    const observer = new ResizeObserver(() => setRoom((was) => row.clientWidth || was))
    observer.observe(row)
    return () => observer.disconnect()
  }, [])
  return [room ?? window.innerWidth, watch] as const
}

/** The region's width now: how many tabs fit as words. */
export const DockWidth = createContext(DEFAULT_WIDTH)

export function Dock({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(storedWidth)
  const [room, watch] = useSharedRoom()
  const max = sideMax(room)
  const wide = Math.min(Math.max(width, MIN_WIDTH), max)
  return (
    <SidePanel ref={watch} className="zr-beside zr-dock min-w-0" style={{ width: wide, "--beside": `${wide}px` } as CSSProperties} aria-label={t("workspace.panel")}>
      <Splitter label={t("workspace.resizePanel")} edge="left" value={wide} min={MIN_WIDTH} max={max} onChange={setWidth} onCommit={(value) => write(WIDTH_KEY, String(value))} />
      <DockWidth.Provider value={wide}>{children}</DockWidth.Provider>
    </SidePanel>
  )
}
