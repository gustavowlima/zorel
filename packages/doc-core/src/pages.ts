// The pages of one document artifact (spec 044): a flat, ordered list. Pure operations on the list (the live document and the
// agent tools both go through them), so the rules live once: ids are short and never reused, a document always keeps one
// page, and a page may later get a parent (the optional `parent` field is the room left for subpages; nothing writes it yet).
export interface PageEntry {
  readonly id: string
  /** Empty: the page has no name yet (the UI shows "Sem título"). */
  readonly title: string
  readonly parent?: string
}

/** The id of the first page of every document: its text lives in the fragment the editor always used (`default`). */
export const FIRST_PAGE = "p1"
export const MAX_PAGES = 100
export const MAX_TITLE = 120

export class PageError extends Error {}

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

/** A new page id: 6 random characters starting with a letter, not in `taken`. A deleted page's id stays in `taken` (the caller passes it) so it is never reused. */
export function newPageId(taken: Iterable<string>, rand: () => number = Math.random): string {
  const used = new Set(taken)
  for (;;) {
    const id = Array.from({ length: 6 }, (_, at) => ALPHABET[Math.floor(rand() * (at === 0 ? 26 : 36))]).join("")
    if (!used.has(id) && id !== FIRST_PAGE) return id
  }
}

export const cleanTitle = (title: string): string => title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE)

const indexOf = (pages: readonly PageEntry[], id: string): number => {
  const at = pages.findIndex((page) => page.id === id)
  if (at < 0) throw new PageError(`No page "${id}". Pages: ${pages.map((page) => page.id).join(", ")}`)
  return at
}

export const hasPage = (pages: readonly PageEntry[], id: string): boolean => pages.some((page) => page.id === id)

/** Adds a page after `after` (the end by default). */
export function addPage(pages: readonly PageEntry[], page: PageEntry, after?: string): PageEntry[] {
  if (pages.length >= MAX_PAGES) throw new PageError(`A document holds at most ${MAX_PAGES} pages.`)
  if (hasPage(pages, page.id)) throw new PageError(`Page "${page.id}" exists.`)
  const at = after === undefined ? pages.length : indexOf(pages, after) + 1
  return [...pages.slice(0, at), { ...page, title: cleanTitle(page.title) }, ...pages.slice(at)]
}

export function renamePage(pages: readonly PageEntry[], id: string, title: string): PageEntry[] {
  const at = indexOf(pages, id)
  return pages.map((page, index) => (index === at ? { ...page, title: cleanTitle(title) } : page))
}

/** The copy goes right after the original; the caller copies the text. */
export const duplicatePage = (pages: readonly PageEntry[], id: string, copy: PageEntry): PageEntry[] => addPage(pages, copy, id)

/** Removes a page; the last page cannot be removed. */
export function deletePage(pages: readonly PageEntry[], id: string): PageEntry[] {
  const at = indexOf(pages, id)
  if (pages.length === 1) throw new PageError("A document keeps at least one page.")
  return pages.filter((_, index) => index !== at)
}

/** Moves a page so it ends at position `to` (0-based, in the list without it). */
export function movePage(pages: readonly PageEntry[], id: string, to: number): PageEntry[] {
  const at = indexOf(pages, id)
  const rest = pages.filter((_, index) => index !== at)
  const target = Math.max(0, Math.min(rest.length, to))
  return [...rest.slice(0, target), pages[at]!, ...rest.slice(target)]
}

/** The list in the order `ids` says: it must name every page exactly once. */
export function reorderPages(pages: readonly PageEntry[], ids: readonly string[]): PageEntry[] {
  if (ids.length !== pages.length || new Set(ids).size !== ids.length) throw new PageError(`Name every page exactly once: ${pages.map((page) => page.id).join(", ")}`)
  return ids.map((id) => pages[indexOf(pages, id)]!)
}
