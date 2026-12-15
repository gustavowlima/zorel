// The editor of the types whose value is typed text: text (a textarea that grows with its content, Shift+Enter for a line),
// number and date (one line). Enter and Tab commit and move, Escape cancels, leaving the cell commits. A draft that does not
// parse for the type stays open and says so; leaving with a bad draft cancels instead of storing it.
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react"
import type { CellEditorProps } from "./cells"
import { draftOf, valueOfDraft } from "./draft"

interface Props extends CellEditorProps {
  readonly control: "textarea" | "input"
  readonly type?: "text" | "date"
  readonly inputMode?: "decimal"
  /** A date commits as soon as a day is chosen. */
  readonly commitOnChange?: boolean
}

export function DraftEditor({ field, value, seed, control, type = "text", inputMode, commitOnChange, onCommit, onCancel }: Props) {
  const [draft, setDraft] = useState(seed ?? draftOf(field, value))
  const [invalid, setInvalid] = useState(false)
  const el = useRef<HTMLTextAreaElement & HTMLInputElement>(null)
  const done = useRef(false)

  // biome-ignore lint/correctness/useExhaustiveDependencies: focus and caret placement happen once on mount; later prop changes must not steal focus
  useLayoutEffect(() => {
    const node = el.current
    if (!node) return
    node.focus({ preventScroll: true })
    if (control === "textarea" || type === "text") node.setSelectionRange(node.value.length, node.value.length)
  }, [])
  // The textarea is as tall as its text, so the row grows with it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: draft is the trigger that re-measures the textarea height; the body reads the DOM node, not the state
  useLayoutEffect(() => {
    const node = el.current
    if (control !== "textarea" || !node) return
    node.style.height = "auto"
    node.style.height = `${node.scrollHeight}px`
  }, [draft, control])

  const finish = (text: string, key?: "Enter" | "Tab") => {
    if (done.current) return
    const parsed = valueOfDraft(field, text)
    if (!parsed.ok) return setInvalid(true)
    done.current = true
    onCommit(parsed.value, key)
  }
  const leave = () => {
    if (done.current) return
    if (valueOfDraft(field, draft).ok) finish(draft)
    else {
      done.current = true
      onCancel()
    }
  }
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation() // the grid's keys (arrows, Delete) are the text's own while typing
    if (e.key === "Escape") {
      done.current = true
      onCancel()
    } else if (e.key === "Enter" && !(control === "textarea" && e.shiftKey)) {
      e.preventDefault()
      finish(draft, "Enter")
    } else if (e.key === "Tab") {
      e.preventDefault()
      finish(draft, "Tab")
    }
  }
  const common = {
    ref: el as never,
    className: "m-0 block w-full min-w-0 resize-none overflow-hidden bg-transparent p-0 text-fg outline-none [font:inherit] [&[type=date]]:scheme-dark aria-invalid:text-danger",
    value: draft,
    "aria-label": field.name,
    "aria-invalid": invalid || undefined,
    onKeyDown,
    onBlur: leave,
    onChange: (e: { target: { value: string } }) => {
      setDraft(e.target.value)
      setInvalid(false)
      // A day typed digit by digit passes through years like 0002: only a four-digit year counts as chosen (a pick from the calendar gives one at once).
      if (commitOnChange && /^\d{4}-/.test(e.target.value) && Number(e.target.value.slice(0, 4)) >= 1000) finish(e.target.value)
    }
  }
  return control === "textarea" ? <textarea {...common} rows={1} /> : <input {...common} type={type} {...(inputMode ? { inputMode } : {})} />
}
