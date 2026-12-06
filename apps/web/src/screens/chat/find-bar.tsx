// Find in this chat (Ctrl/Cmd+F): the match runs on the model (the messages), not on the rows on screen, so it finds what a
// virtualised list has not mounted. Enter and Shift+Enter move between matches; Esc closes.
import { IconButton, SearchField } from "@zorel/ui"
import { ChevronDown, ChevronUp, X } from "lucide-react"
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
  useEffect(() => setAt(matches.length === 0 ? 0 : matches.length - 1), [query]) // eslint-disable-line react-hooks/exhaustive-deps -- a new search starts at the latest match
  useEffect(() => { onMatch(current) }, [current]) // eslint-disable-line react-hooks/exhaustive-deps

  const step = (by: number) => matches.length > 0 && setAt((now) => (Math.min(now, matches.length - 1) + by + matches.length) % matches.length)
  return (
    <div className="chat-find" role="search">
      <SearchField
        inputRef={input}
        size="sm"
        fill
        label={m("findLabel")}
        placeholder={m("findPlaceholder")}
        value={query}
        onChange={setQuery}
        onKeyDown={(e) => {
          if (e.key === "Enter") step(e.shiftKey ? -1 : 1)
          if (e.key === "Escape") onClose()
        }}
        trailing={
          <span className="chat-find-count chat-tabular" aria-live="polite">
            {query.trim() === "" ? "" : matches.length === 0 ? m("findNone") : m("findCount", { at: Math.min(at, matches.length - 1) + 1, total: matches.length })}
          </span>
        }
      />
      <IconButton icon={ChevronUp} label={m("findPrev")} onPress={() => step(-1)} isDisabled={matches.length === 0} />
      <IconButton icon={ChevronDown} label={m("findNext")} onPress={() => step(1)} isDisabled={matches.length === 0} />
      <IconButton icon={X} label={m("findClose")} onPress={onClose} />
    </div>
  )
}
