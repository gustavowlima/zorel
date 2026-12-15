// The document editor's side of the comments (spec 044): what the marks read from the host, and the handle the panel and the
// shell use to read the selection, find a thread's text and sort by position. A thread on another page switches the page, then
// goes to the text once that page's editor is there.
import type { Editor } from "@tiptap/core"
import { TextSelection } from "@tiptap/pm/state"
import type { Thread } from "@zorel/client"
import { fieldOf } from "@zorel/doc-core"
import { useEffect, useMemo, useRef } from "react"
import type { CommentHandle } from "../../comments/anchor-ui"
import type { CommentsHost } from "../../comments/use-comments"
import { isRange, placeOf, rangeAnchor, rankOf } from "./comment-anchors"
import { type MarkSource, REFRESH } from "./comment-marks"

/** The marks' source: stable for the editor's life, reads the host through a ref so a new snapshot never rebuilds the editor. */
export function useMarkSource(host: CommentsHost | null): MarkSource {
  const ref = useRef(host)
  ref.current = host
  return useMemo<MarkSource>(
    () => ({
      threads: () => (ref.current?.frozen ? [] : (ref.current?.snapshot.all ?? [])), // an old version draws no marks
      active: () => ref.current?.active ?? null,
      open: (id) => ref.current?.openThread(id),
      gone: (ids) => ref.current?.orphans(ids)
    }),
    []
  )
}

interface Pages {
  readonly pages: ReadonlyArray<{ readonly id: string }>
  setActive(id: string): void
}

export function useDocComments(editor: Editor | null, host: CommentsHost | null, pages: Pages) {
  const pagesRef = useRef(pages)
  pagesRef.current = pages
  const pending = useRef<Thread | null>(null)
  const all = host?.snapshot.all
  const active = host?.active ?? null

  // The threads or the active one changed: redraw the marks.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `all`, `active` and `host?.frozen` are triggers, not read inside: the marks are redrawn when any of them changes.
  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr.setMeta(REFRESH, true))
  }, [editor, all, active, host?.frozen])

  const handle = useMemo<CommentHandle | null>(() => {
    if (!editor) return null
    const reveal = (thread: Thread): boolean => {
      if (editor.isDestroyed) return false
      const place = placeOf(editor.state, thread.anchor)
      if (isRange(place)) {
        const selection = TextSelection.create(editor.state.doc, place.from, place.to)
        editor.view.dispatch(editor.state.tr.setSelection(selection).scrollIntoView())
        return true
      }
      if (typeof place === "object" && "field" in place) {
        const page = pagesRef.current.pages.find((p) => fieldOf(p.id) === place.field)
        if (!page) return false
        pending.current = thread
        pagesRef.current.setActive(page.id)
        return true
      }
      return false
    }
    return {
      selection: () => rangeAnchor(editor.state),
      locate: reveal,
      rank: (anchor) => (editor.isDestroyed ? undefined : rankOf(editor.state, anchor)),
      focus: () => void editor.commands.focus()
    }
  }, [editor])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `host` is a new object on every render; only its stable `register` callback and the handle should re-run the registration.
  useEffect(() => {
    if (!host || !handle) return
    host.register(handle)
    // After a page switch the editor is a new one: go to the text the switch was for.
    const to = pending.current
    let timer: ReturnType<typeof setTimeout> | undefined
    if (to) {
      pending.current = null
      timer = setTimeout(() => handle.locate?.(to), 80)
    }
    return () => {
      clearTimeout(timer)
      if (host.editor() === handle) host.register(null)
    }
  }, [host?.register, handle])
}
