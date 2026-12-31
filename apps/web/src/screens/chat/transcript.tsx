// The timeline's list (the web's MessageScroller): LegendList (`@legendapp/list/react`) virtualises it with variable heights.
// It follows the tail while you are there (`maintainScrollAtEnd`), keeps your place when you scroll up, shows a jump button
// when you are away from the latest row, and scrolls a row into view on request (a link to a message, a find match). It
// remembers where each chat was read (reading-position.ts): the first row on screen and how far into it, saved as you scroll
// and put back when the chat opens again. A request that arrives is followed when you are at the tail; while the card of one is
// out of sight, a button says who asks and goes to it.
import { LegendList, type LegendListRef } from "@legendapp/list/react"
import { AgentFace, Button, IconButton, ScrollRail, cx, type ScrollRailItem } from "@zorel/ui"
import { ArrowDown } from "@zorel/icons"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { toneOf } from "./chat-context"
import { m } from "./messages"
import type { Row } from "./model/rules"
import { placeOf, readReading, writeReading } from "./reading-position"
import { TimelineRow } from "./rows/timeline-row"

const NEAR_BOTTOM_PX = 64
/** A row's height before it is measured; the list measures each as it mounts. */
const ESTIMATE_PX = 120
/** How far beyond the viewport rows stay mounted, in px. */
const DRAW_DISTANCE_PX = 600
/** How long after the last scroll the place is saved (a flush on leaving covers the rest). */
const SAVE_MS = 250
/** The list's padding: the top inset, and the bottom one. */
const TOP_PX = 12

const keyOf = (row: Row) => row.key
const typeOf = (row: Row) => row.kind
const MAINTAIN_END = { animated: false } as const
const MAINTAIN_POSITION = { data: true } as const
/** Over the conversation: a fill nothing shows through, resting or pointed at. */
const FLOATING = "bg-raised data-[hovered]:bg-[color-mix(in_srgb,var(--color-text)_8%,var(--color-bg-raised))]"
const Spacer = ({ height }: { height: number }) => <div style={{ height }} aria-hidden />

/** A request that waits on the person: its card (`data-request`) is in the row `key`; `atEnd`: at the end of the chat, where the reply being written is. */
export interface Ask {
  id: string
  key: string
  atEnd: boolean
  /** Who asks ("Ana asks for your approval"). */
  label: string
  face: ReturnType<typeof toneOf>
}
/** How long the list takes to mount and measure a card, before it is looked for on screen. */
const LOOK_MS = 150
/** How much of a card must show for it to be in sight: about a line of it. */
const SEEN_PX = 32
const NO_ASKS: ReadonlyArray<Ask> = []
const NO_WORKS: ReadonlyArray<string> = []

interface TranscriptProps {
  /** The chat shown: its reading place is kept under this id. */
  chatId: string
  rows: ReadonlyArray<Row>
  loaded: boolean
  /** Scroll this row key into view (once per change of `nonce`). */
  reveal: { key: string; nonce: number } | undefined
  label: string
  /** The questions asked, for the rail beside the list (see `turnMarks`). */
  marks: ReadonlyArray<ScrollRailItem>
  /** What waits on the person, oldest first. */
  asks?: ReadonlyArray<Ask>
  /** The requests and running commands whose card or line (`data-work`) is watched, and who is told which are out of sight. */
  works?: ReadonlyArray<string>
  onWorksHidden?: (ids: ReadonlySet<string>) => void
  /** The list reached its first row and the chat has earlier messages: fetch the page before. */
  onLoadOlder?: (() => void) | undefined
}

const logged = (what: string) => (error: unknown) => console.error(what, error)

/** Whether the person has text in a field they are in (the message box): a question appearing must not take the keyboard from them. An empty box (the one a chat opens focused) gives it up. */
const writing = (el: Element | null) =>
  (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? el.value !== "" : el instanceof HTMLElement && el.isContentEditable && (el.textContent ?? "").trim() !== ""

export function Transcript({ chatId, rows, loaded, reveal, label, marks, asks = NO_ASKS, works = NO_WORKS, onWorksHidden, onLoadOlder }: TranscriptProps) {
  const list = useRef<LegendListRef>(null)
  const box = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  // The requests whose card is not on screen (a row far away isn't even mounted).
  const [hidden, setHidden] = useState<ReadonlyArray<string>>([])
  // The first row on screen (for the rail).
  const [firstVisible, setFirstVisible] = useState(0)
  // The place this chat was left at, read once (ChatScreen keys this component by chat); saving starts only after it is back, so the first (top) scroll never overwrites it.
  const [saved] = useState(() => readReading(chatId))
  const placed = useRef(false)
  const scrolled = useRef<{ near: boolean } | undefined>(undefined)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latestRows = useRef(rows)
  useLayoutEffect(() => {
    latestRows.current = rows
  })

  // The place is worked out when it is saved, from the list's own layout (every row, not only the mounted ones): the first
  // row on screen, and how far the top edge is into it.
  const flush = useCallback(() => {
    clearTimeout(saveTimer.current)
    const seen = scrolled.current
    scrolled.current = undefined
    if (!seen) return
    if (seen.near) return writeReading(chatId, { atEnd: true })
    const place = placeOf(list.current?.anchorVisibleContent({ hold: false }), latestRows.current)
    if (place) writeReading(chatId, place)
  }, [chatId])
  // Leaving the chat saves what the timer had not yet. A layout effect: its cleanup runs before the list drops its ref, so the
  // place can still be asked of it (a passive one runs after, and would find nothing).
  useLayoutEffect(() => flush, [flush])

  const latestAsks = useRef(asks)
  const latestWorks = useRef({ works, onWorksHidden })
  useLayoutEffect(() => {
    latestAsks.current = asks
    latestWorks.current = { works, onWorksHidden }
  })
  const look = useCallback(() => {
    const view = box.current?.getBoundingClientRect()
    if (!view) return
    const unseen = (name: string) => (id: string) => {
      const card = box.current?.querySelector(`[${name}="${CSS.escape(id)}"]`)?.getBoundingClientRect()
      return !card || card.bottom < view.top + SEEN_PX || card.top > view.bottom - SEEN_PX
    }
    latestWorks.current.onWorksHidden?.(new Set(latestWorks.current.works.filter(unseen("data-work"))))
    const out = latestAsks.current.filter(({ id }) => unseen("data-request")(id))
    setHidden((was) => (was.length === out.length && out.every((ask, i) => ask.id === was[i]) ? was : out.map((ask) => ask.id)))
  }, [])
  const asked = asks.map((ask) => ask.id).join()
  const watched = works.join()
  useEffect(() => {
    if (!asked) setHidden([])
    if (!asked && !watched) return
    const id = setTimeout(look, LOOK_MS)
    return () => clearTimeout(id)
  }, [asked, watched, rows, look])

  const onScroll = useCallback(({ nativeEvent }: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const near = nativeEvent.contentSize.height - nativeEvent.contentOffset.y - nativeEvent.layoutMeasurement.height < NEAR_BOTTOM_PX
    setAway((was) => (was === !near ? was : !near))
    if (latestAsks.current.length > 0 || latestWorks.current.works.length > 0) look()
    if (!placed.current) return
    scrolled.current = { near }
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flush, SAVE_MS)
  }, [flush, look])

  // The list can come to fit (an estimate replaced by its measure, a card answered) without a scroll: nothing is below then.
  useEffect(() => {
    if (!away) return
    const id = setTimeout(() => {
      const view = box.current?.querySelector(".chat-scroll")
      if (view && view.scrollHeight - view.scrollTop - view.clientHeight < NEAR_BOTTOM_PX) setAway(false)
    }, LOOK_MS)
    return () => clearTimeout(id)
  }, [away, rows])

  // Put the place back once the rows are here: the row it was at, and the same distance into it. A link to a message wins.
  // The list re-aims while the estimates are replaced by measures; the promise settles when it has landed.
  useLayoutEffect(() => {
    if (placed.current || !loaded || rows.length === 0) return
    const at = !reveal && saved && !saved.atEnd && rows.some((row) => row.key === saved.key) ? saved : undefined
    if (!at) {
      placed.current = true
      return
    }
    void list.current?.scrollToKey({ key: at.key, viewOffset: -at.offset, viewPosition: 0, animated: false }).catch(logged("the reading place was not restored")).finally(() => {
      placed.current = true
    })
    // Once, when the chat first has rows.
  }, [loaded, rows.length > 0])

  /** Scrolls a row to `align`; the list re-aims while the rows are measured. */
  const goTo = useCallback((key: string, align: "start" | "center" | "end") => {
    placed.current = true
    void list.current?.scrollToKey({ key, viewPosition: { start: 0, center: 0.5, end: 1 }[align], animated: false }).catch(logged("scroll to a row failed"))
  }, [])

  useEffect(() => {
    if (reveal) goTo(reveal.key, "center")
    // Only a new request scrolls.
  }, [reveal?.nonce])

  // A request arrives at the tail while you are there: the list goes to its card and a question's answer box is ready (unless
  // the person is writing elsewhere). Anywhere else, or while the saved place is still being put back, nothing moves.
  const latest = asks.findLast((ask) => ask.atEnd)?.id
  useEffect(() => {
    if (!latest || away || !placed.current) return
    void list.current?.scrollToEnd({ animated: false }).then(() => {
      if (writing(document.activeElement)) return
      const field = [...(box.current?.querySelectorAll<HTMLInputElement>("input[data-ask-id]") ?? [])].find((input) => input.dataset.askId === latest)
      field?.focus({ preventScroll: true })
    }, logged("scroll to the request failed"))
  }, [latest])

  // Row index by key: the rail's marks find their rows without a search per mark on every render (this re-renders per token).
  const rowAt = useMemo(() => new Map(rows.map((row, i) => [row.key, i])), [rows])
  // The question being read: the last one at or above the first visible row; at the tail, the last one.
  const marked = useMemo(() => marks.flatMap((mark) => (rowAt.has(mark.id) ? [{ mark, at: rowAt.get(mark.id)! }] : [])), [marks, rowAt])
  const active = away ? marked.filter((x) => x.at <= firstVisible).at(-1)?.mark.id ?? marked[0]?.mark.id : marked.at(-1)?.mark.id

  const unseen = asks.filter((ask) => hidden.includes(ask.id))
  const next = unseen[0] // the one that waits the longest
  const jump = () => {
    void list.current?.scrollToEnd({ animated: false }).catch(logged("scroll to the end failed"))
    setAway(false)
  }

  return (
    <div className="relative flex min-h-0 flex-1" ref={box}>
      <LegendList
        ref={list}
        className="chat-scroll"
        role="log"
        aria-label={label}
        aria-live="polite"
        tabIndex={0}
        data={rows}
        // The list starts over per chat (ChatScreen keys this component by chat too, so this is a second guard).
        dataKey={chatId}
        keyExtractor={keyOf}
        getItemType={typeOf}
        extraData={loaded}
        estimatedItemSize={ESTIMATE_PX}
        drawDistance={DRAW_DISTANCE_PX}
        initialScrollAtEnd
        maintainScrollAtEnd={MAINTAIN_END}
        maintainVisibleContentPosition={MAINTAIN_POSITION}
        onScroll={onScroll}
        onStartReached={onLoadOlder}
        onFirstVisibleItemChanged={({ index }) => setFirstVisible(index)}
        ListHeaderComponent={<Spacer height={TOP_PX} />}
        ListFooterComponent={<div className="h-2 phone:h-8" aria-hidden />}
        // 32px between messages. On a phone the space is above each row, so a waiting line sits right under its reply.
        renderItem={({ item }) => (
          <div className={cx("mx-auto w-full max-w-(--chat-w) px-6 pb-8 select-text phone:px-(--page-pad) phone:pb-0", item.kind === "wait" || item.kind === "memory" ? "pt-0 phone:pt-1.5" : "pt-2 phone:pt-7")}>
            <TimelineRow row={item} loaded={loaded} />
          </div>
        )}
      />
      <ScrollRail className="phone:hidden" items={marked.map((x) => x.mark)} activeId={active} label={m("railLabel")} onSelect={(id) => goTo(id, "start")} />
      {/* At the end of the chat a request out of sight is above: the notice stands there, off the last card's buttons. */}
      <span className={cx("absolute right-6 flex items-center gap-2 phone:right-(--page-pad)", away ? "bottom-3" : "top-3")}>
        {next ? (
          <Button variant="secondary" size="sm" className={FLOATING} onPress={() => goTo(next.key, next.atEnd ? "end" : "center")}>
            <AgentFace {...next.face} size={18} />
            {next.label}
            {unseen.length > 1 ? <span className="text-fg-muted tabular-nums">+{unseen.length - 1}</span> : null}
          </Button>
        ) : null}
        {away ? <IconButton icon={ArrowDown} label={m("jumpToLatest")} variant="secondary" className={FLOATING} onPress={jump} /> : null}
      </span>
    </div>
  )
}
