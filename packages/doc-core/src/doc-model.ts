// A whole document artifact as plain data: its ordered pages, each with its ProseMirror tree (spec 044). The live room reads
// it from the Y.Doc and writes it back (server), the saved version is `encodeDoc`'s text, and agent ops apply to it as a
// batch (`applyDocOps`): all or nothing, because a failing op throws before anything is written back.
import type { DocOp } from "@zorel/contracts/doc"
import { ensureIds, linkedBlocks, pruneIds } from "./block-ids"
import { treeOf } from "./editor"
import { fromTree, type PMNode } from "./prose"
import { write } from "./markdown"
import { blocksFromMarkdown } from "./outline"
import { treeStep } from "./ops"
import { addPage, cleanTitle, deletePage, FIRST_PAGE, MAX_PAGES, newPageId, type PageEntry, PageError, renamePage, reorderPages } from "./pages"

export interface DocPage extends PageEntry {
  readonly tree: PMNode
}
export interface DocModel {
  readonly pages: readonly DocPage[]
}

export const EMPTY_TREE: PMNode = { type: "doc", content: [{ type: "paragraph" }] }
export const newModel = (): DocModel => ({ pages: [{ id: FIRST_PAGE, title: "", tree: EMPTY_TREE }] })

// ---------- the saved version ----------

export const DOC_FORMAT = "zorel-doc"
export const DOC_VERSION = 1
const PAGE_ID = /^[a-z0-9]{2,16}$/

/** One page's canonical Markdown: only the headings that a link (on any page) points at keep their id. */
export function pageMarkdown(model: DocModel, page: DocPage): string {
  const linked = new Set(model.pages.flatMap((each) => [...linkedBlocks(each.tree)]))
  return write(fromTree(pruneIds(page.tree, linked)))
}

/**
 * The saved version of a document. One page with no name: canonical Markdown, exactly what a single-page document always
 * saved. Anything else: JSON `{format,version,pages:[{id,title,markdown}]}` with a fixed key order, so equal documents give equal bytes.
 * Only the headings that a link points at keep their id in the Markdown (the others get theirs back, deterministically, on reading).
 */
export function encodeDoc(model: DocModel): { text: string; contentType: string } {
  const markdown = (page: DocPage) => pageMarkdown(model, page)
  const [only] = model.pages
  if (model.pages.length === 1 && only!.title === "") return { text: markdown(only!), contentType: "text/markdown" }
  const pages = model.pages.map((page) => ({ id: page.id, title: page.title, markdown: markdown(page) }))
  return { text: `${JSON.stringify({ format: DOC_FORMAT, version: DOC_VERSION, pages })}\n`, contentType: "application/json" }
}

const pageTree = (markdown: string, id: string): PMNode => ensureIds(treeOf(markdown, true), id)

/** The document a saved version says; throws when the JSON is a `zorel-doc` that is malformed. Anything else is Markdown (a single page). */
export function decodeDoc(text: string): DocModel {
  if (!text.trimStart().startsWith("{")) return { pages: [{ id: FIRST_PAGE, title: "", tree: pageTree(text, FIRST_PAGE) }] }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { pages: [{ id: FIRST_PAGE, title: "", tree: pageTree(text, FIRST_PAGE) }] }
  }
  const file = data as { format?: unknown; version?: unknown; pages?: unknown }
  if (file.format !== DOC_FORMAT) return { pages: [{ id: FIRST_PAGE, title: "", tree: pageTree(text, FIRST_PAGE) }] }
  if (file.version !== DOC_VERSION || !Array.isArray(file.pages) || file.pages.length < 1 || file.pages.length > MAX_PAGES) throw new Error("The saved document could not be read.")
  const seen = new Set<string>()
  const pages = (file.pages as Array<{ id?: unknown; title?: unknown; markdown?: unknown }>).map((page): DocPage => {
    const { id, title, markdown } = page
    if (typeof id !== "string" || !PAGE_ID.test(id) || seen.has(id) || typeof title !== "string" || typeof markdown !== "string") throw new Error("The saved document could not be read.")
    seen.add(id)
    return { id, title: cleanTitle(title), tree: pageTree(markdown, id) }
  })
  return { pages }
}

// ---------- agent ops ----------

export type DocResult = { ok: true; model: DocModel; summary: string } | { ok: false; error: string }

type PageOp = Extract<DocOp, { op: "add_page" | "rename_page" | "delete_page" | "reorder_pages" }>
type Of<N extends PageOp["op"]> = Extract<DocOp, { op: N }>
type PageSteps = { [N in PageOp["op"]]: (model: DocModel, op: Of<N>) => DocModel }

const entries = (model: DocModel): PageEntry[] => model.pages.map(({ id, title }) => ({ id, title }))
// The page list ops give the new order and titles; the trees follow their pages.
const rebuild = (model: DocModel, list: readonly PageEntry[], fresh: Record<string, PMNode> = {}): DocModel => ({
  pages: list.map((entry) => ({ ...entry, tree: fresh[entry.id] ?? model.pages.find((page) => page.id === entry.id)!.tree }))
})

// One row per page op, as with the content ops.
const PAGE_STEPS: PageSteps = {
  add_page: (model, op) => {
    const id = newPageId(model.pages.map((page) => page.id))
    const tree = op.markdown ? { type: "doc", content: blocksFromMarkdown(op.markdown) } : EMPTY_TREE
    return rebuild(model, addPage(entries(model), { id, title: op.title }, op.after), { [id]: ensureIds(tree.content?.length ? tree : EMPTY_TREE, id) })
  },
  rename_page: (model, op) => rebuild(model, renamePage(entries(model), op.page, op.title)),
  delete_page: (model, op) => rebuild(model, deletePage(entries(model), op.page)),
  reorder_pages: (model, op) => rebuild(model, reorderPages(entries(model), op.order))
}

const isPageOp = (op: DocOp): op is PageOp => op.op in PAGE_STEPS

const withTree = (model: DocModel, id: string | undefined, fn: (tree: PMNode) => PMNode): DocModel => {
  const target = id ?? model.pages[0]!.id
  if (!model.pages.some((page) => page.id === target)) throw new PageError(`No page "${target}". Pages: ${model.pages.map((page) => page.id).join(", ")}`)
  return { pages: model.pages.map((page) => (page.id === target ? { ...page, tree: ensureIds(fn(page.tree), page.id) } : page)) }
}

/** Applies the ops in order to a copy of the model; the first that fails fails the batch with a message naming what to read again. */
export function applyDocOps(model: DocModel, ops: ReadonlyArray<DocOp>): DocResult {
  try {
    const next = ops.reduce((current, op) => (isPageOp(op) ? (PAGE_STEPS[op.op] as (m: DocModel, o: DocOp) => DocModel)(current, op) : withTree(current, op.page, (tree) => treeStep(tree, op))), model)
    return { ok: true, model: next, summary: ops.map((op) => op.op).join(", ") }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
