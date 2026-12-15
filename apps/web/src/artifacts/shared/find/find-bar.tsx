// The find bar of an editor: a field, the counter, previous and next, match case and, when the person may edit, replace.
// It only draws and reports; the editor owns the query and does the matching (match.ts) and the highlighting. Enter and
// Shift+Enter step, Escape closes. The search button for a dock is `FindButton`.
import { Button, cx, IconButton, Menu, SearchField, ToolButton } from "@zorel/ui"
import { ChevronDown, ChevronUp, Close, More, Search } from "@zorel/icons"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { onFindRequest } from "./find-bus"
import { useFindInHeader } from "./find-slot"
import { Dock } from "../dock"
import { m } from "./messages"
import "./find.css"

// A row of the bar; the field in it is bare (the bar is the card); the replace buttons are quiet, small ones.
const ROW = "flex items-center gap-0.5"
const SEARCH = "min-w-0 flex-1 border-transparent bg-transparent"
const ACTION = "flex-none px-2.5 text-small font-normal"

export interface FindBarProps {
  readonly query: string
  readonly onQuery: (query: string) => void
  readonly matchCase: boolean
  readonly onMatchCase: (on: boolean) => void
  readonly total: number
  /** The current match, from 0. */
  readonly at: number
  readonly onStep: (by: 1 | -1) => void
  readonly onClose: () => void
  /** Absent when the person cannot edit: there is no replace row at all. */
  readonly replace?: { readonly onOne: (text: string) => void; readonly onAll: (text: string) => void } | undefined
}

export function FindBar({ query, onQuery, matchCase, onMatchCase, total, at, onStep, onClose, replace }: FindBarProps) {
  // In the artifact's header the bar is flat and one row; its replace row drops down as a card below it.
  const inHeader = useFindInHeader()
  const [replacing, setReplacing] = useState(false)
  const [text, setText] = useState("")
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => (input.current?.focus(), input.current?.select()), [])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") return void (event.preventDefault(), event.stopPropagation(), onClose())
    if (event.key === "Enter") return void (event.preventDefault(), onStep(event.shiftKey ? -1 : 1))
  }
  const counter = query === "" ? "" : total === 0 ? m("none") : m("count", { at: at + 1, total })
  return (
    <search className={cx("animate-float-in motion-reduce:animate-none flex flex-none flex-col gap-1", inHeader ? "relative w-[min(--spacing(95),40vw)]" : "w-[min(--spacing(105),calc(100%_-_--spacing(8)))] rounded-menu border border-border-strong bg-float p-1 shadow-float")} aria-label={m("find")}>
      <div className={inHeader ? cx(ROW, "rounded-control border border-border bg-field pr-1 transition-[border-color] duration-(--dur-fast) focus-within:border-accent-line [&_.zr-search]:border-transparent! [&_.zr-search]:bg-transparent!") : ROW}>
        {/* In the header the replace toggle lives in the options menu; elsewhere it is the chevron at the left. */}
        {replace && !inHeader && <IconButton icon={replacing ? ChevronUp : ChevronDown} label={m("replaceToggle")} onPress={() => setReplacing(!replacing)} />}
        <SearchField
          className={SEARCH}
          inputRef={input}
          size="sm"
          fill
          label={m("label")}
          placeholder={m("placeholder")}
          value={query}
          onChange={onQuery}
          onKeyDown={onKeyDown}
          trailing={<span className="flex-none text-small whitespace-nowrap text-fg-muted tabular-nums" aria-live="polite">{counter}</span>}
        />
        {inHeader ? (
          <>
            <IconButton size="sm" icon={ChevronUp} label={m("prev")} onPress={() => onStep(-1)} isDisabled={total === 0} />
            <IconButton size="sm" icon={ChevronDown} label={m("next")} onPress={() => onStep(1)} isDisabled={total === 0} />
            <Menu
              trigger={<IconButton size="sm" icon={More} label={m("options")} />}
              lead="check"
              items={[
                { id: "case", label: m("matchCase"), checked: matchCase },
                ...(replace ? [{ id: "replace", label: m("replaceToggle"), checked: replacing }] : []),
                { id: "close", label: m("close") }
              ]}
              onAction={(id) => (id === "case" ? onMatchCase(!matchCase) : id === "replace" ? setReplacing(!replacing) : onClose())}
            />
          </>
        ) : (
          <>
            <ToolButton text="Aa" label={m("matchCase")} pressed={matchCase} onPress={() => onMatchCase(!matchCase)} />
            <IconButton icon={ChevronUp} label={m("prev")} onPress={() => onStep(-1)} isDisabled={total === 0} />
            <IconButton icon={ChevronDown} label={m("next")} onPress={() => onStep(1)} isDisabled={total === 0} />
            <IconButton icon={Close} label={m("close")} onPress={onClose} />
          </>
        )}
      </div>
      {replace && replacing && (
        <div className={cx(ROW, inHeader && "absolute top-full right-0 z-30 mt-1 w-full rounded-menu border border-border-strong bg-float p-1 shadow-float")}>
          <SearchField className={SEARCH} label={m("replaceLabel")} placeholder={m("replacePlaceholder")} size="sm" fill value={text} onChange={setText} onKeyDown={onKeyDown} />
          <Button size="sm" className={ACTION} isDisabled={total === 0} onPress={() => replace.onOne(text)}>{m("replaceOne")}</Button>
          <Button size="sm" className={ACTION} isDisabled={total === 0} onPress={() => replace.onAll(text)}>{m("replaceAll")}</Button>
        </div>
      )}
    </search>
  )
}

/** The dock's search button; its tooltip carries the shortcut. */
export function FindButton({ onPress }: { onPress: () => void }) {
  const label = useShortcutLabel()
  return <Dock.Button id="find" icon={Search} label={m("find")} shortcut={label("artifactFind")} onPress={onPress} />
}

/** A dock with the search button alone, for an editor whose own dock is not shown (a reader). */
export function FindOnlyDock({ onPress }: { onPress: () => void }) {
  return (
    <Dock label={m("tools")} mode="sticky">
      <Dock.Group id="find"><FindButton onPress={onPress} /></Dock.Group>
    </Dock>
  )
}

/** Mod+F inside the editor opens the bar and keeps the browser's own find shut; elsewhere in the app the key is left alone. */
export function useFindShortcut(editor: HTMLElement | null, open: () => void) {
  useShortcut("artifactFind", open, { target: editor, preventDefault: true })
  // The header's search field asks for the same thing.
  useEffect(() => onFindRequest(open), [open])
}
