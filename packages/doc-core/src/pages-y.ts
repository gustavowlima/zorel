// The pages of a document in its live Y.Doc (spec 044): a Y.Map `pages` (id -> {title}) and a Y.Array `pageOrder`, and one
// XmlFragment per page. The first page keeps the fragment `default` that single-page documents always used, so an
// existing document opens as one page with nothing to migrate. Reads are tolerant (no pages yet = the one first page; a
// repeated id in the order is shown once), because two clients may set the structure up at the same moment.
import * as Y from "yjs"
import { addPage, deletePage, duplicatePage, FIRST_PAGE, movePage, newPageId, type PageEntry, renamePage } from "./pages"

const MAP = "pages"
const ORDER = "pageOrder"

/** The fragment a page's text lives in. */
export const fieldOf = (id: string): string => (id === FIRST_PAGE ? "default" : `page-${id}`)

const record = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>(MAP)

/** The pages in order; always at least one. */
export function readPages(doc: Y.Doc): PageEntry[] {
  const map = record(doc)
  const seen = new Set<string>()
  const ordered = doc.getArray<string>(ORDER).toArray().filter((id) => map.has(id) && !seen.has(id) && (seen.add(id), true))
  const rest = [...map.keys()].filter((id) => !seen.has(id)).sort()
  const ids = [...ordered, ...rest]
  if (ids.length === 0) return [{ id: FIRST_PAGE, title: "" }]
  return ids.map((id) => {
    const parent = map.get(id)?.get("parent")
    return { id, title: String(map.get(id)?.get("title") ?? ""), ...(typeof parent === "string" ? { parent } : {}) }
  })
}

/** Makes the page structure explicit (a document that never had one gets its first page). Idempotent. */
export function ensurePages(doc: Y.Doc, origin?: unknown): void {
  if (record(doc).size > 0) return
  doc.transact(() => writePages(doc, [{ id: FIRST_PAGE, title: "" }]), origin)
}

const clear = (fragment: Y.XmlFragment) => fragment.length && fragment.delete(0, fragment.length)

/** Writes `next` as the list: new pages added, titles updated, removed pages emptied and dropped, the order set. One transaction. */
export function writePages(doc: Y.Doc, next: readonly PageEntry[], origin?: unknown): void {
  const apply = () => {
    const map = record(doc)
    for (const key of [...map.keys()]) {
      if (next.some((page) => page.id === key)) continue
      map.delete(key)
      clear(doc.getXmlFragment(fieldOf(key)))
    }
    for (const page of next) {
      let entry = map.get(page.id)
      if (!entry) {
        entry = new Y.Map()
        map.set(page.id, entry)
      }
      if (entry.get("title") !== page.title) entry.set("title", page.title)
      if (page.parent !== undefined && entry.get("parent") !== page.parent) entry.set("parent", page.parent)
    }
    const order = doc.getArray<string>(ORDER)
    const ids = next.map((page) => page.id)
    if (order.length !== ids.length || order.toArray().some((id, at) => id !== ids[at])) {
      order.delete(0, order.length)
      order.insert(0, ids)
    }
  }
  doc.transact(apply, origin)
}

// ponytail: a deleted page's id is not remembered; a fresh 6-character random id collides with one only by chance (36^5*26). Keep a `retired` array if ids must be provably unique.
const taken = (doc: Y.Doc) => [...readPages(doc).map((page) => page.id), ...record(doc).keys()]

type Edit<T> = (doc: Y.Doc, pages: PageEntry[]) => { pages: PageEntry[]; result: T }

function edit<T>(doc: Y.Doc, change: Edit<T>, origin?: unknown): T {
  let out!: T
  doc.transact(() => {
    ensurePages(doc, origin)
    const { pages, result } = change(doc, readPages(doc))
    writePages(doc, pages, origin)
    out = result
  }, origin)
  return out
}

/** The live editing actions of the page panel. Each throws `PageError` for what the rules refuse (the last page cannot go). */
export const livePages = {
  add: (doc: Y.Doc, title: string, after?: string, origin?: unknown): string =>
    edit(doc, (d, pages) => {
      const id = newPageId(taken(d))
      return { pages: addPage(pages, { id, title }, after), result: id }
    }, origin),
  rename: (doc: Y.Doc, id: string, title: string, origin?: unknown): void => edit(doc, (_d, pages) => ({ pages: renamePage(pages, id, title), result: undefined }), origin),
  remove: (doc: Y.Doc, id: string, origin?: unknown): void => edit(doc, (_d, pages) => ({ pages: deletePage(pages, id), result: undefined }), origin),
  move: (doc: Y.Doc, id: string, to: number, origin?: unknown): void => edit(doc, (_d, pages) => ({ pages: movePage(pages, id, to), result: undefined }), origin),
  /** The copy follows its original; the blocks are cloned (their ids are made new by the editor's id plugin on the first edit; links keep pointing at the original). */
  duplicate: (doc: Y.Doc, id: string, title: string, origin?: unknown): string =>
    edit(doc, (d, pages) => {
      const copy = newPageId(taken(d))
      const target = d.getXmlFragment(fieldOf(copy))
      target.insert(0, d.getXmlFragment(fieldOf(id)).toArray().map((node) => node.clone() as Y.XmlElement | Y.XmlText))
      return { pages: duplicatePage(pages, id, { id: copy, title }), result: copy }
    }, origin)
}

/** Calls `listener` whenever the page list changes; returns the stop function. */
export function observePages(doc: Y.Doc, listener: () => void): () => void {
  const map = record(doc)
  const order = doc.getArray<string>(ORDER)
  map.observeDeep(listener)
  order.observe(listener)
  return () => (map.unobserveDeep(listener), order.unobserve(listener))
}
