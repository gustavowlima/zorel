// The page list of the open document as React state: the pages in order, the one being edited, and the editing actions.
// The list lives in the Y.Doc (doc-core's pages-y), so every client sees the same pages; "which page is open" is local.
import { headingsOfPage, livePages, observePages, PageError, readPages } from "@zorel/doc-core"
import { useCallback, useEffect, useMemo, useReducer, useState } from "react"
import type * as Y from "yjs"

export function usePages(doc: Y.Doc | null) {
  const [version, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => (doc ? observePages(doc, bump) : undefined), [doc])
  // biome-ignore lint/correctness/useExhaustiveDependencies: `version` is not read inside; the observer bumps it to re-read the pages from the Y.Doc, which mutates in place.
  const pages = useMemo(() => (doc ? readPages(doc) : []), [doc, version])
  const [wanted, setActive] = useState<string | null>(null)
  // A page that is gone (deleted here or by someone else) falls back to the first.
  const active = pages.find((page) => page.id === wanted) ?? pages[0] ?? null
  const act = useCallback(
    <T,>(run: (doc: Y.Doc) => T): T | null => {
      if (!doc) return null
      try {
        return run(doc)
      } catch (error) {
        if (error instanceof PageError) return null
        throw error
      }
    },
    [doc]
  )
  return {
    pages,
    active,
    setActive,
    /** The headings of any page, read from the document (the open page has a live list in the editor). */
    outline: (id: string) => (doc ? headingsOfPage(doc, id).filter((each) => each.text.trim() !== "") : []),
    add: (title: string) => {
      const id = act((d) => livePages.add(d, title, active?.id))
      if (id) setActive(id)
      return id
    },
    rename: (id: string, title: string) => act((d) => livePages.rename(d, id, title)),
    remove: (id: string) => act((d) => livePages.remove(d, id)),
    move: (id: string, to: number) => act((d) => livePages.move(d, id, to)),
    duplicate: (id: string, title: string) => {
      const copy = act((d) => livePages.duplicate(d, id, title))
      if (copy) setActive(copy)
      return copy
    }
  }
}

export type Pages = ReturnType<typeof usePages>
