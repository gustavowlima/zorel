// Find in this chat (Ctrl/Cmd+F): the match runs on the model (the messages), not on the rows on screen, so it finds what a
// virtualised list has not mounted. Enter and Shift+Enter move between matches; Esc closes.
import { IconButton, SearchField } from "@zorel/ui"
import { ChevronDown, ChevronUp, Close } from "@zorel/icons"
import { useEffect, useMemo, useRef, useState } from "react"
import { m } from "./messages"
import { findMessages } from "./model/rules"
import type { Message } from "./types"

export function FindBar({ messages, onMatch, onClose }: { messages: ReadonlyArray<Message>; onMatch: (index: number | undefined) => void; onClose: () => void }) {
  const [query, setQuery] = useState("")
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const matches = useMemo(() => findMessages(messages, query), [messages, query])
  const current = matches.length === 0 ? undefined : matches[Math.min(at, matches.length - 1)]

  useEffect(() => input.current?.focus(), [])
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new search starts at the latest match; the match count must not move the cursor.
  useEffect(() => setAt(matches.length === 0 ? 0 : matches.length - 1), [query])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `onMatch` is an unstable callback prop; only a new current match must notify.
  useEffect(() => { onMatch(current) }, [current])

  const step = (by: number) => matches.length > 0 && setAt((now) => (Math.min(now, matches.length - 1) + by + matches.length) % matches.length)
  return (
    // biome-ignore lint/a11y/useSemanticElements: the box is an absolutely positioned float; the role names it as a search landmark.
    <div className="absolute top-3 right-4 z-20 flex w-[min(380px,calc(100%-32px))] items-center gap-0.5 rounded-control border border-border-strong bg-float p-1 shadow-float" role="search">
      <SearchField
        inputRef={input}
        size="sm"
        fill
        className="min-w-0! flex-1! border-transparent! bg-transparent!"
        label={m("findLabel")}
        placeholder={m("findPlaceholder")}
        value={query}
        onChange={setQuery}
        onKeyDown={(e) => {
          if (e.key === "Enter") step(e.shiftKey ? -1 : 1)
          if (e.key === "Escape") onClose()
        }}
        trailing={
          <span className="flex-none text-small whitespace-nowrap text-fg-muted tabular-nums" aria-live="polite">
            {query.trim() === "" ? "" : matches.length === 0 ? m("findNone") : m("findCount", { at: Math.min(at, matches.length - 1) + 1, total: matches.length })}
          </span>
        }
      />
      <IconButton icon={ChevronUp} label={m("findPrev")} onPress={() => step(-1)} isDisabled={matches.length === 0} />
      <IconButton icon={ChevronDown} label={m("findNext")} onPress={() => step(1)} isDisabled={matches.length === 0} />
      <IconButton icon={Close} label={m("findClose")} onPress={onClose} />
    </div>
  )
}
