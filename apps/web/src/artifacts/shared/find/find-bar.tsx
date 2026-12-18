// The find bar of an editor: a field, the counter, previous and next, match case and, when the person may edit, replace.
// It only draws and reports; the editor owns the query and does the matching (match.ts) and the highlighting. Enter and
// Shift+Enter step, Escape closes. The search button for a dock is `FindButton`.
import { Button, IconButton, SearchBar, SearchField, ToolButton } from "@zorel/ui"
import { ChevronDown, ChevronUp, Search } from "@zorel/icons"
import { useEffect, useState, type KeyboardEvent } from "react"
import { useShortcut, useShortcutLabel } from "../../../shell/shortcuts"
import { onFindRequest } from "./find-bus"
import { Dock } from "../dock"
import { m } from "./messages"
import "./find.css"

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
  const [replacing, setReplacing] = useState(false)
  const [text, setText] = useState("")
  const onEnter = (event: KeyboardEvent) => { if (event.key === "Enter") { event.preventDefault(); onStep(event.shiftKey ? -1 : 1) } }
  const onReplaceKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return onEnter(event)
    event.preventDefault()
    event.stopPropagation()
    onClose()
  }
  return (
    // At the top right of the editor, as in a chat: in view while it scrolls, taking no height.
    <div className="find-slot">
      <SearchBar
        label={m("label")}
        placeholder={m("placeholder")}
        value={query}
        onChange={onQuery}
        onKeyDown={onEnter}
        count={query === "" ? "" : total === 0 ? m("none") : m("count", { at: at + 1, total })}
        leading={replace && <IconButton icon={replacing ? ChevronUp : ChevronDown} label={m("replaceToggle")} onPress={() => setReplacing(!replacing)} />}
        tools={
          <>
            <ToolButton text="Aa" label={m("matchCase")} pressed={matchCase} onPress={() => onMatchCase(!matchCase)} />
            <IconButton icon={ChevronUp} label={m("prev")} onPress={() => onStep(-1)} isDisabled={total === 0} />
            <IconButton icon={ChevronDown} label={m("next")} onPress={() => onStep(1)} isDisabled={total === 0} />
          </>
        }
        below={replace && replacing && (
          <div className="flex items-center gap-0.5">
            <SearchField className="min-w-0 flex-1 border-transparent bg-transparent" label={m("replaceLabel")} placeholder={m("replacePlaceholder")} size="sm" fill value={text} onChange={setText} onKeyDown={onReplaceKey} />
            <Button size="sm" className={ACTION} isDisabled={total === 0} onPress={() => replace.onOne(text)}>{m("replaceOne")}</Button>
            <Button size="sm" className={ACTION} isDisabled={total === 0} onPress={() => replace.onAll(text)}>{m("replaceAll")}</Button>
          </div>
        )}
        closeLabel={m("close")}
        onClose={onClose}
      />
    </div>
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
