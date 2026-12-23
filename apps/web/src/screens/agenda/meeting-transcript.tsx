// What was said in a meeting, as running text: one block per person speaking, with their face, name and the time it began.
import type { Segment } from "@zorel/client"
import { PersonAvatar, cx } from "@zorel/ui"
import { useEffect, useRef } from "react"
import { mm } from "./meeting-bot-messages"

/** A long speech gets a new paragraph, with its time, about once a minute. */
const PARAGRAPH_MS = 60_000

type Run = [Segment, ...Segment[]]

export const timestamp = (at: number) => [Math.floor(at / 60_000), Math.floor(at / 1000) % 60].map((n) => String(n).padStart(2, "0")).join(":")

/** Who spoke, in the order they first did. */
export const speakersOf = (segments: readonly Segment[]) => [...new Set(segments.flatMap((segment) => (!segment.gap && segment.speaker) || []))]

/** The transcript as plain text, a line per segment: when, who and what. */
export const transcriptText = (segments: readonly Segment[]) => segments
  .map((segment) => `[${timestamp(segment.startMs)}] ${segment.gap ? mm("gap") : `${segment.speaker || mm("unknownSpeaker")}: ${segment.text}`}`)
  .join("\n")

/** Consecutive segments of one person are one turn, and consecutive audio gaps one gap. A gap, a segment left out by a search
 *  or an unnamed voice (it may be someone else) starts another. */
export function turnsOf(segments: readonly Segment[]): Run[] {
  const turns: Run[] = []
  for (const segment of segments) {
    const turn = turns.at(-1)
    const previous = turn?.at(-1)
    const follows = previous && previous.seq + 1 === segment.seq &&
      (segment.gap ? previous.gap : !previous.gap && !!segment.speaker && previous.speaker === segment.speaker)
    if (turn && follows) turn.push(segment)
    else turns.push([segment])
  }
  return turns
}

function paragraphsOf(turn: Run): Run[] {
  const paragraphs: Run[] = []
  for (const segment of turn) {
    const paragraph = paragraphs.at(-1)
    if (paragraph && segment.startMs - paragraph[0].startMs < PARAGRAPH_MS) paragraph.push(segment)
    else paragraphs.push([segment])
  }
  return paragraphs
}

export function Transcript({ segments, speakers, target }: {
  segments: readonly Segment[]
  /** Everyone who spoke in the whole meeting: a person keeps their colour while a search hides the others. */
  speakers: readonly string[]
  /** The segment to show and mark. A new object shows it again. */
  target?: { readonly seq: number } | undefined
}) {
  const list = useRef<HTMLOListElement>(null)
  // What was already there when the list opened shows still; what comes after appears.
  const opened = useRef(Math.max(-1, ...segments.map((segment) => segment.seq)))
  useEffect(() => {
    if (target) list.current?.querySelector(`[data-seq="${target.seq}"]`)?.scrollIntoView?.({ block: "center" })
  }, [target])

  return (
    <ol ref={list} className="m-0 grid min-w-0 list-none content-start gap-5 p-0 [overflow-wrap:anywhere]">
      {turnsOf(segments).map((turn) => turn[0].gap
        ? <Gap key={turn[0].seq} turn={turn} marked={turn.some(({ seq }) => seq === target?.seq)} />
        : (
          <li key={turn[0].seq} className="grid min-w-0 grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3">
            {turn[0].speaker
              ? <PersonAvatar name={turn[0].speaker} position={speakers.indexOf(turn[0].speaker)} />
              : <span aria-hidden className="size-7 rounded-full bg-control" />}
            <div className="grid min-w-0 gap-2">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-small font-semibold text-fg">{turn[0].speaker || mm("unknownSpeaker")}</span>
                <span className="text-label text-fg-dim tabular-nums">{timestamp(turn[0].startMs)}</span>
              </div>
              {paragraphsOf(turn).map((paragraph, index) => (
                <p key={paragraph[0].seq} className={cx("m-0 leading-body text-fg", index === 0 && "-mt-1")}>
                  {index > 0 && <span className="mr-2 text-label text-fg-dim tabular-nums">{timestamp(paragraph[0].startMs)}</span>}
                  {paragraph.map((segment, at) => (
                    <span key={segment.seq}>
                      {at > 0 && " "}
                      <span data-seq={segment.seq} className={cx(
                        segment.seq === target?.seq && "rounded-tag bg-accent-soft shadow-[0_0_0_3px_var(--color-accent-soft)] [box-decoration-break:clone]",
                        segment.seq > opened.current && "animate-[rise-in_250ms_ease-out] motion-reduce:animate-none"
                      )}>{segment.text}</span>
                    </span>
                  ))}
                </p>
              ))}
            </div>
          </li>
        ))}
    </ol>
  )
}

function Gap({ turn, marked }: { turn: Run; marked: boolean }) {
  return (
    <li className={cx("pl-10 text-label text-fg-dim tabular-nums", marked && "rounded-tag bg-accent-soft")}>
      {turn.map(({ seq }) => <span key={seq} data-seq={seq} />)}
      {timestamp(turn[0].startMs)} · {mm("gap")}
    </li>
  )
}
