// The DOM overlay for typing in an element: the one place the board uses a real text field (everything else is canvas).
// It sits over the element at the viewport's zoom and shows the element's own size, weight, alignment and colour; Cmd/Ctrl+Enter,
// Escape or leaving the field keeps the text.
import { resolveStyle } from "@zorel/board-core"
import { useEffect, useRef } from "react"
import type { Editing } from "./controller"
import { familyOf, fontPxOf, textInkOf, weightFor } from "./draw"
import { AUTHOR_STRIP } from "./draw-text"
import { m } from "./messages"
import { resolvePalette } from "./palette"
import { cx } from "@zorel/ui"

const FIELD = "absolute box-border resize-none rounded-item border-[1.5px] border-accent bg-raised p-3 leading-[1.3] font-medium text-fg outline-none [font-family:inherit] placeholder:text-current placeholder:opacity-45"
const ALIGN: Readonly<Record<string, string>> = { left: "text-left", center: "text-center", right: "text-right" }
/** A frame's title is the pill itself (one line, the drawn tab's surface); a connector's label is one centred line on its chip. Other types use FIELD as is. */
const SHAPE_FIELD = "rounded-none border-0 bg-transparent"
const SHAPES: ReadonlySet<string> = new Set(["rect", "ellipse", "diamond"])
const KIND: Readonly<Record<string, string>> = {
  frame: "overflow-hidden border bg-raised leading-[22px] whitespace-nowrap",
  // A shape is edited ON the shape the canvas draws (cylinder, ellipse, diamond...): the field is see-through, so the real outline stays and nothing turns into a rounded box.
  rect: SHAPE_FIELD,
  ellipse: SHAPE_FIELD,
  diamond: SHAPE_FIELD,
  arrow: "overflow-visible rounded-tag border-0 bg-canvas px-1.5 py-0 text-center leading-5 whitespace-nowrap shadow-none"
}

// A frame's text is its title pill (see `frameTab` in draw-shape.ts): the field takes the pill's size, so only the title turns editable.
const tabCh = (text: string): number => Math.max(text.length, 6) + 3
const tabStyle = (text: string, zoom: number, font: string) => { const k = Math.max(zoom, 1); return { fontFamily: font, width: `${tabCh(text)}ch`, height: 24 * k, minHeight: 0, fontSize: 13 * k, fontWeight: 600, padding: `0 ${10 * k}px`, borderRadius: 12 * k } }

export function TextEdit({ editing, zoom, onDone }: { editing: Editing; zoom: number; onDone: (text: string) => void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `editing.id` is the trigger, not read inside: focus and select once for each edited item.
  useEffect(() => { field.current?.focus(); field.current?.select() }, [editing.id])
  const finish = (text: string) => { if (done.current) return; done.current = true; onDone(text) }
  const { box } = editing
  // A note or shape is edited on its own colour, so the typed text looks like what it will be.
  const p = resolvePalette(document.body)
  const of = { type: editing.type, style: editing.style }
  const auto = editing.type === "text" ? p.stroke(editing.color) : undefined
  const ink = resolveStyle(of).textColor === "auto" ? auto : textInkOf(of, p, "")
  const onFill = editing.type !== "text" && editing.type !== "frame" && resolveStyle(of).fill === "solid"
  const note = editing.type === "note"
  const inkOnNote = onFill ? (ink ?? p.ink(editing.color)) : ink
  return (
    <>
    <textarea
      ref={field}
      className={cx(FIELD, ALIGN[editing.align], KIND[editing.type])}
      aria-label={m("editText")}
      defaultValue={editing.text}
      placeholder={note ? m("notePlaceholder") : undefined}
      style={{ left: box.x, top: box.y, ...(editing.type === "frame" ? tabStyle(editing.text, zoom, p.font) : editing.type === "arrow" ? { width: `${tabCh(editing.text)}ch`, height: box.h, minHeight: 0, fontSize: 12, fontFamily: p.font, transform: "translateX(-50%)" } : { width: Math.max(box.w, 80), minHeight: Math.max(box.h, 32), fontSize: fontPxOf(of) * zoom, ...(SHAPES.has(editing.type) ? { paddingTop: Math.max(12, (box.h - fontPxOf(of) * zoom * 1.3) / 2) } : {}), ...(note && editing.author ? { paddingBottom: AUTHOR_STRIP } : {}) }), fontWeight: weightFor(of), ...(editing.type === "frame" ? {} : { fontFamily: familyOf(of, p) }), ...(onFill ? { ...(SHAPES.has(editing.type) ? {} : { background: p.fill(editing.color) }), color: ink ?? p.ink(editing.color) } : ink ? { color: ink } : {}) }}
      onInput={editing.type === "frame" || editing.type === "arrow" ? (e) => { e.currentTarget.style.width = `${tabCh(e.currentTarget.value)}ch` } : undefined}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); finish(e.currentTarget.value) }
      }}
    />
    {note && editing.author ? <span className="pointer-events-none absolute max-w-3/5 truncate text-label font-medium opacity-60" style={{ left: box.x + 14, top: box.y + Math.max(box.h, 32) - 26, ...(inkOnNote ? { color: inkOnNote } : {}) }}>{editing.author}</span> : null}
    </>
  )
}
