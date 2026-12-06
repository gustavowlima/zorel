// The DOM overlay for typing in an element: the one place the board uses a real text field (everything else is canvas).
// It sits over the element at the viewport's zoom; Cmd/Ctrl+Enter, Escape or leaving the field keeps the text.
import { useEffect, useRef } from "react"
import type { Editing } from "./controller"
import { m } from "./messages"

export function TextEdit({ editing, zoom, onDone }: { editing: Editing; zoom: number; onDone: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)
  useEffect(() => { field.current?.focus(); field.current?.select() }, [editing.id])
  const finish = (text: string) => { if (done.current) return; done.current = true; onDone(text) }
  const { box } = editing
  return (
    <textarea
      ref={field}
      className={`brd-edit brd-edit-${editing.align}`}
      aria-label={m("editText")}
      defaultValue={editing.text}
      style={{ left: box.x, top: box.y, width: Math.max(box.w, 80), minHeight: Math.max(box.h, 32), fontSize: 14 * zoom }}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finish(e.currentTarget.value) }
      }}
    />
  )
}
