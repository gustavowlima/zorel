// Find in the document: a ProseMirror plugin that keeps the matches of the query, draws them as decorations (all of them, the
// current one stronger) and scrolls the current one into view. The matches are read per text block, so they run across inline
// marks (bold in the middle of a word); an inline object (an image, a field) counts as one character no query can match.
// Decorations are the editor's own layer: the other people's carets (CollaborationCaret) are a separate plugin and untouched.
import { Extension, type Editor } from "@tiptap/core"
import type { Node as PMNode } from "@tiptap/pm/model"
import { Plugin, PluginKey, type EditorState } from "@tiptap/pm/state"
import { Decoration, DecorationSet } from "@tiptap/pm/view"
import { findAll, stepIndex, type Range } from "../../shared/find/match"

export interface FindState {
  readonly query: string
  readonly matchCase: boolean
  readonly matches: readonly Range[]
  /** The current match, from 0. */
  readonly at: number
  /** Set by an action that moves the person's eye (typing, stepping): the view scrolls to the current match. */
  readonly scroll: boolean
  readonly decorations: DecorationSet
}

type Action = { readonly type: "query"; readonly query: string; readonly matchCase: boolean } | { readonly type: "step"; readonly by: number }

export const findKey = new PluginKey<FindState>("docFind")
const OBJECT = "￼"
const EMPTY: FindState = { query: "", matchCase: false, matches: [], at: 0, scroll: false, decorations: DecorationSet.empty }

/** Every match in the document, in reading order, as document positions. */
export function scan(doc: PMNode, query: string, matchCase: boolean): Range[] {
  const out: Range[] = []
  if (query === "") return out
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const base = pos + 1
    for (const hit of findAll(node.textBetween(0, node.content.size, undefined, OBJECT), query, { matchCase })) out.push({ from: base + hit.from, to: base + hit.to })
    return false
  })
  return out
}

const drawn = (doc: PMNode, matches: readonly Range[], at: number): DecorationSet =>
  matches.length === 0 ? DecorationSet.empty : DecorationSet.create(doc, matches.map((hit, i) => Decoration.inline(hit.from, hit.to, { class: i === at ? "doc-find-hit doc-find-current" : "doc-find-hit" })))

const next = (prev: FindState, state: EditorState, action: Action | undefined, changed: boolean): FindState => {
  const query = action?.type === "query" ? action.query : prev.query
  const matchCase = action?.type === "query" ? action.matchCase : prev.matchCase
  const matches = action?.type === "query" || changed ? scan(state.doc, query, matchCase) : prev.matches
  const wanted = action?.type === "query" ? 0 : action?.type === "step" ? stepIndex(prev.at, matches.length, action.by) : prev.at
  const at = matches.length === 0 ? 0 : Math.min(wanted, matches.length - 1)
  return { query, matchCase, matches, at, scroll: action !== undefined, decorations: drawn(state.doc, matches, at) }
}

export const DocFind = Extension.create({
  name: "docFind",
  addProseMirrorPlugins() {
    return [
      new Plugin<FindState>({
        key: findKey,
        state: {
          init: () => EMPTY,
          apply: (tr, prev, _old, state) => {
            const action = tr.getMeta(findKey) as Action | undefined
            if (!action && !(tr.docChanged && prev.query !== "")) return prev.scroll ? { ...prev, scroll: false } : prev
            return next(prev, state, action, tr.docChanged)
          }
        },
        props: { decorations: (state) => findKey.getState(state)?.decorations ?? DecorationSet.empty },
        view: () => ({
          update: (view) => {
            if (!findKey.getState(view.state)?.scroll) return
            view.dom.querySelector(".doc-find-current")?.scrollIntoView?.({ block: "center" })
          }
        })
      })
    ]
  }
})

export const findState = (state: EditorState): FindState => findKey.getState(state) ?? EMPTY

const send = (editor: Editor, action: Action) => editor.view.dispatch(editor.state.tr.setMeta(findKey, action))
export const setFind = (editor: Editor, query: string, matchCase: boolean) => send(editor, { type: "query", query, matchCase })
export const stepFind = (editor: Editor, by: 1 | -1) => send(editor, { type: "step", by })

/** Replaces the current match, then moves to the next (unless the replacement itself matches: it would be found again). */
export function replaceCurrent(editor: Editor, text: string) {
  const { matches, at, query, matchCase } = findState(editor.state)
  const hit = matches[at]
  if (!hit) return
  const again = findAll(text, query, { matchCase }, 1).length > 0
  editor.view.dispatch(editor.state.tr.insertText(text, hit.from, hit.to).setMeta(findKey, { type: "step", by: again ? 1 : 0 } satisfies Action))
}

/** Replaces every match in one step (one undo). */
export function replaceEvery(editor: Editor, text: string) {
  const { matches } = findState(editor.state)
  if (matches.length === 0) return
  const tr = editor.state.tr
  for (const hit of [...matches].reverse()) tr.insertText(text, hit.from, hit.to)
  editor.view.dispatch(tr)
}
