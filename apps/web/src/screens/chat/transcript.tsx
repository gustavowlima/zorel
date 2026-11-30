// The timeline's list (the web's MessageScroller): virtualised with variable heights, it follows the tail while you are
// there, keeps your place when you scroll up, shows a jump button when you are away from the latest row, and scrolls a
// row into view on request (a link to a message, a find match).
import { IconButton } from "@zorel/ui"
import { useVirtualizer } from "@tanstack/react-virtual"
import { ArrowDown } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { m } from "./messages"
import type { Row } from "./model/rules"
import { TimelineRow } from "./rows/timeline-row"

const NEAR_BOTTOM_PX = 64
/** A row's height before it is measured; the list measures each as it mounts. */
const ESTIMATE_PX = 96
/** Rows kept mounted beyond the visible ones. */
const OVERSCAN = 2

interface TranscriptProps {
  rows: ReadonlyArray<Row>
  loaded: boolean
  /** Scroll this row key into view (once per change of `nonce`). */
  reveal: { key: string; nonce: number } | undefined
  label: string
}

export function Transcript({ rows, loaded, reveal, label }: TranscriptProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const following = useRef(true)
  const [away, setAway] = useState(false)

  const virtual = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => ESTIMATE_PX,
    overscan: OVERSCAN,
    getItemKey: (index) => rows[index]?.key ?? index
  })

  const onScroll = useCallback(() => {
    const el = scroller.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX
    following.current = near
    setAway((was) => (was === !near ? was : !near))
  }, [])

  const total = virtual.getTotalSize()
  // Follow the tail: a new row or a growing live row keeps the bottom in view, unless the reader scrolled up.
  useLayoutEffect(() => {
    const el = scroller.current
    if (el && following.current) el.scrollTop = el.scrollHeight
  }, [total, rows.length])

  useEffect(() => {
    if (!reveal) return
    const index = rows.findIndex((row) => row.key === reveal.key)
    if (index < 0) return
    following.current = false
    virtual.scrollToIndex(index, { align: "center" })
    // The rows are measured as they mount: ask again once, so the target lands after the estimates are replaced.
    const again = setTimeout(() => virtual.scrollToIndex(index, { align: "center" }), 120)
    return () => clearTimeout(again)
    // Only a new request scrolls.
  }, [reveal?.nonce]) // eslint-disable-line react-hooks/exhaustive-deps

  const jump = () => {
    const el = scroller.current
    if (!el) return
    following.current = true
    el.scrollTo({ top: el.scrollHeight })
    setAway(false)
  }

  return (
    <div className="chat-transcript">
      <div ref={scroller} className="chat-scroll" role="log" aria-label={label} aria-live="polite" tabIndex={0} onScroll={onScroll}>
        <div className="chat-list" style={{ height: total }}>
          {virtual.getVirtualItems().map((item) => {
            const row = rows[item.index]
            if (!row) return null
            return (
              <div key={item.key} ref={virtual.measureElement} data-index={item.index} className="chat-row" style={{ transform: `translateY(${item.start}px)` }}>
                <div className="chat-row-inner">
                  <TimelineRow row={row} loaded={loaded} />
                </div>
              </div>
            )
          })}
        </div>
      </div>
      {away ? (
        <span className="chat-jump">
          <IconButton icon={ArrowDown} label={m("jumpToLatest")} variant="secondary" onPress={jump} />
        </span>
      ) : null}
    </div>
  )
}
