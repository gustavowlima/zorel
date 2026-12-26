// The sidebar's foot: the signed-in AIs with their limits (usage-row), then the place, the inbox, Pause / Resume all agents and
// Settings. Folded, the same in a column.
import { t } from "@zorel/i18n"
import { IconButton, Tooltip } from "@zorel/ui"
import { Bell, Chart, Pause, Play, Gear } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { engine } from "../engine"
import { subscribe } from "../state/resource"
import { paths } from "./navigation"
import { UsageRow, useUsageRows } from "./usage-row"

export type PauseState = ReturnType<typeof usePaused>
/** Paused state of the engine (all agents): set by the button, read again when anyone changes it. */
export function usePaused() {
  const [paused, setPaused] = useState(false)
  const touched = useRef(false) // a press wins over a read that answers while it is being saved
  useEffect(() => {
    const read = () => void engine.workspaces.paused().then((p) => !touched.current && setPaused(p), (e: unknown) => console.warn("pause: could not read", e))
    read()
    return subscribe((item) => item.list === "pause" && read())
  }, [])
  const toggle = () => {
    touched.current = true
    const next = !paused
    setPaused(next)
    engine.workspaces.setPaused(next).catch((e: unknown) => {
      console.error("pause:", e)
      setPaused(!next)
    }).finally(() => { touched.current = false })
  }
  return { paused, toggle }
}

export function PauseButton({ paused, onToggle }: { paused: boolean; onToggle: () => void }) {
  const label = paused ? t("pause.resume") : t("pause.all")
  return (
    <Tooltip text={label}>
      <IconButton icon={paused ? Play : Pause} label={label} className={paused ? "text-warning" : undefined} onPress={onToggle} />
    </Tooltip>
  )
}

/** The button of the page that is open: the wash and the blue glyph of an open row above it. */
const HERE = "bg-select text-accent-text"

export function SidebarFoot({ folded, place, here, paused, pending, onTogglePause, onInbox, onUsage, onSettings }: { folded: boolean; place: React.ReactNode; /** The path that is open. */ here: string; paused: boolean; pending: number; onTogglePause: () => void; onInbox: () => void; onUsage: () => void; onSettings: () => void }) {
  const usage = useUsageRows()
  const none = usage.rows.length === 0
  // Each child fades in when the sidebar unfolds; folded, the foot is a column.
  return (
    <>
      {!none && <UsageRow {...usage} folded={folded} onOpen={onUsage} />}
      <div className="flex w-full shrink-0 items-center gap-1 border-t border-border pt-2 group-data-[folded]/side:flex-col [&>*]:animate-[zr-fade_var(--dur)_ease-out]">
        {place}
        <span className="relative inline-flex">
          <Tooltip text={t("nav.notifications")}>
            <IconButton icon={Bell} label={pending > 0 ? `${t("nav.notifications")}, ${pending}` : t("nav.notifications")} className={here === paths.inbox ? HERE : undefined} onPress={onInbox} />
          </Tooltip>
          {pending > 0 && <i className="pointer-events-none absolute top-1.25 right-1.25 size-2 rounded-full border-2 border-surface bg-accent" aria-hidden />}
        </span>
        {none && (
          <Tooltip text={t("nav.usage")}>
            <IconButton icon={Chart} label={t("nav.usage")} className={here === paths.usage ? HERE : undefined} onPress={onUsage} />
          </Tooltip>
        )}
        {folded && <PauseButton paused={paused} onToggle={onTogglePause} />}
        <Tooltip text={t("nav.settings")}>
          <IconButton icon={Gear} label={t("nav.settings")} className={here.startsWith(paths.settings) ? HERE : undefined} onPress={onSettings} />
        </Tooltip>
      </div>
    </>
  )
}
