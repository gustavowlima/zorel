// The timeline's list (the web's MessageScroller): LegendList (`@legendapp/list/react`) virtualises it with variable heights.
// It follows the tail while you are there (`maintainScrollAtEnd`), keeps your place when you scroll up, shows a jump button
// when you are away from the latest row, and scrolls a row into view on request (a link to a message, a find match). It
// remembers where each chat was read (reading-position.ts): the first row on screen and how far into it, saved as you scroll
// and put back when the chat opens again. A question that arrives is followed when you are at the tail, announced when not.
import { LegendList, type LegendListRef } from "@legendapp/list/react"
import { t } from "@zorel/i18n"
import { Button, IconButton, ScrollRail, type ScrollRailItem } from "@zorel/ui"
import { ArrowDown } from "@zorel/icons"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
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
/** The list's padding: the top inset, and the bottom one (+ the row's 10px = the design's 22px panel inset). */
const TOP_PX = 12
const BOTTOM_PX = 32

const keyOf = (row: Row) => row.key
const typeOf = (row: Row) => row.kind
const MAINTAIN_END = { animated: false } as const
const MAINTAIN_POSITION = { data: true } as const
const Spacer = ({ height }: { height: number }) => <div style={{ height }} aria-hidden />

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
  /** The latest question waiting in a reply of this list: its approval id and the key of the row that holds its card. */
  asking?: { id: string; key: string } | undefined
}

const logged = (what: string) => (error: unknown) => console.error(what, error)

/** Whether the person has text in a field they are in (the message box): a question appearing must not take the keyboard from them. An empty box (the one a chat opens focused) gives it up. */
const writing = (el: Element | null) =>
  (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? el.value !== "" : el instanceof HTMLElement && el.isContentEditable && (el.textContent ?? "").trim() !== ""

export function Transcript({ chatId, rows, loaded, reveal, label, marks, asking }: TranscriptProps) {
  const list = useRef<LegendListRef>(null)
  const box = useRef<HTMLDivElement>(null)
  const [away, setAway] = useState(false)
  // A question that came while you were away from the tail (its approval id): the notice that goes to it.
  const [unseen, setUnseen] = useState<string>()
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

  const onScroll = useCallback(({ nativeEvent }: { nativeEvent: { contentOffset: { y: number }; contentSize: { height: number }; layoutMeasurement: { height: number } } }) => {
    const near = nativeEvent.contentSize.height - nativeEvent.contentOffset.y - nativeEvent.layoutMeasurement.height < NEAR_BOTTOM_PX
    setAway((was) => (was === !near ? was : !near))
    if (near) setUnseen(undefined)
    if (!placed.current) return
    scrolled.current = { near }
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flush, SAVE_MS)
  }, [flush])

  // Put the place back once the rows are here: the row it was at, and the same distance into it. A link to a message wins.
  // The list re-aims while the estimates are replaced by measures; the promise settles when it has landed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the place is put back once, when the rows first arrive (guarded by `placed`); later changes of rows, reveal or saved must not re-place it.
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

  // biome-ignore lint/correctness/useExhaustiveDependencies: only a new request (its nonce) scrolls, not a new object with the same nonce.
  useEffect(() => {
    if (reveal) goTo(reveal.key, "center")
    // Only a new request scrolls.
  }, [reveal?.nonce])

  // A question arrives. At the tail the list goes to its card and the answer box is ready (unless the person is writing
  // elsewhere); away from the tail a notice says it came and goes to it. While the saved place is still being put back the list is
  // not at the tail: the notice is set, and shows only if the place turns out to be away from it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new question (its id) is handled once; `asking` and `away` are read at that moment.
  useEffect(() => {
    if (!asking) return setUnseen(undefined)
    if (away || !placed.current) return setUnseen(asking.id)
    void list.current?.scrollToEnd({ animated: false }).then(() => {
      if (writing(document.activeElement)) return
      const field = [...(box.current?.querySelectorAll<HTMLInputElement>("input[data-ask-id]") ?? [])].find((input) => input.dataset.askId === asking.id)
      field?.focus({ preventScroll: true })
    }, logged("scroll to the question failed"))
  }, [asking?.id])

  // Row index by key: the rail's marks find their rows without a search per mark on every render (this re-renders per token).
  const rowAt = useMemo(() => new Map(rows.map((row, i) => [row.key, i])), [rows])
  // The question being read: the last one at or above the first visible row; at the tail, the last one.
  const marked = useMemo(() => marks.flatMap((mark) => (rowAt.has(mark.id) ? [{ mark, at: rowAt.get(mark.id)! }] : [])), [marks, rowAt])
  const active = away ? marked.filter((x) => x.at <= firstVisible).at(-1)?.mark.id ?? marked[0]?.mark.id : marked.at(-1)?.mark.id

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
        onFirstVisibleItemChanged={({ index }) => setFirstVisible(index)}
        ListHeaderComponent={<Spacer height={TOP_PX} />}
        ListFooterComponent={<Spacer height={BOTTOM_PX} />}
        renderItem={({ item }) => (
          <div className="mx-auto w-full max-w-(--chat-w) px-6 py-2.5">
            <TimelineRow row={item} loaded={loaded} />
          </div>
        )}
      />
      <ScrollRail items={marked.map((x) => x.mark)} activeId={active} label={m("railLabel")} onSelect={(id) => goTo(id, "start")} />
      {away ? (
        <span className="absolute right-6 bottom-3 flex items-center gap-2">
          {unseen && asking ? <Button variant="secondary" size="sm" onPress={() => (setUnseen(undefined), goTo(asking.key, "end"))}>{t("question.asked")}</Button> : null}
          <IconButton icon={ArrowDown} label={m("jumpToLatest")} variant="secondary" onPress={jump} />
        </span>
      ) : null}
    </div>
  )
}
