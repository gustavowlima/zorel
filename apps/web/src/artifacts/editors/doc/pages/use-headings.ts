// The headings of the page being edited (those with an id), kept current as the text changes, and the one the reader is in.
import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { type Heading, headingsOf, type PMNode } from "@zorel/doc-core"
import { useEffect, useMemo, useState } from "react"
import { activeHeading } from "./page-model"

export const headingElement = (editor: Editor, id: string): HTMLElement | null => editor.view.dom.querySelector<HTMLElement>(`[data-bid="${id}"]`)

export function useHeadings(editor: Editor | null): Heading[] {
  const json = useEditorState({ editor, selector: ({ editor: current }) => (current ? JSON.stringify(headingsOf(current.getJSON() as PMNode).filter((each) => each.text.trim() !== "")) : "[]") }) ?? "[]"
  return useMemo(() => JSON.parse(json) as Heading[], [json])
}

/** The id of the heading the reading position is in, as the page scrolls (`scroller`: the element that scrolls). */
export function useActiveHeading(editor: Editor | null, headings: readonly Heading[], scroller: HTMLElement | null): string | null {
  const [active, setActive] = useState<string | null>(null)
  useEffect(() => {
    if (!editor || !scroller) return
    const measure = () => {
      const base = scroller.getBoundingClientRect().top
      const tops = headings.flatMap((each) => {
        const el = headingElement(editor, each.id)
        return el ? [{ id: each.id, top: el.getBoundingClientRect().top - base }] : []
      })
      setActive(activeHeading(tops, 96))
    }
    measure()
    scroller.addEventListener("scroll", measure, { passive: true })
    return () => scroller.removeEventListener("scroll", measure)
  }, [editor, headings, scroller])
  return active
}

/** Scrolls the heading to the top third of the reading area and flashes it, so the eye finds it. */
export function revealHeading(editor: Editor, id: string): void {
  const el = headingElement(editor, id)
  if (!el) return
  el.scrollIntoView({ block: "start", behavior: "smooth" })
  el.classList.add("doc-flash")
  setTimeout(() => el.classList.remove("doc-flash"), 1600)
}
