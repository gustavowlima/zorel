// The "@" picker: type "@" and a name to link to a page or a section of this document. The candidates are data (pages first,
// then the headings of each page), filtered as the query grows; picking one writes a normal Markdown link
// (`zorel://artifact/<id>#page=…&block=…`) whose text is the target's name at that moment. Renaming the target later never
// breaks the link, because it holds ids.
import { type Editor, Extension, type Range } from "@tiptap/core"
import { PluginKey } from "@tiptap/pm/state"
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion"
import { formatRef, type Heading, type PageEntry } from "@zorel/doc-core"
import { stepIndex } from "@zorel/ui"
import { m } from "./messages"
import { settled } from "./suggestion-menu"
import { pageLabel } from "./pages/page-model"

export interface LinkTarget {
  readonly key: string
  readonly kind: "page" | "heading"
  readonly text: string
  /** The page that holds a heading (shown under it). */
  readonly where?: string
  readonly href: string
}

/** Every page and every heading of the document as targets, in reading order. */
export function linkTargets(artifactId: string, pages: readonly PageEntry[], headingsOf: (pageId: string) => readonly Heading[]): LinkTarget[] {
  const out: LinkTarget[] = []
  for (const page of pages) out.push({ key: `p:${page.id}`, kind: "page", text: pageLabel(page), href: formatRef({ artifact: artifactId, page: page.id }) })
  for (const page of pages) {
    for (const heading of headingsOf(page.id)) out.push({ key: `h:${heading.id}`, kind: "heading", text: heading.text || m("pageUntitled"), where: pageLabel(page), href: formatRef({ artifact: artifactId, page: page.id, block: heading.id }) })
  }
  return out
}

const plain = (text: string) => text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()

/** The targets whose name contains the query (accents and case ignored). */
export const filterTargets = (targets: readonly LinkTarget[], query: string): LinkTarget[] => {
  const q = plain(query.trim())
  return targets.filter((target) => plain(`${target.text} ${target.where ?? ""}`).includes(q))
}

export const linkPickerKey = new PluginKey("docLinkPicker")

export interface PickerView {
  update: (props: SuggestionProps<LinkTarget> | null, selected: number) => void
}

export interface PickerOptions {
  targets: () => LinkTarget[]
  view: (onActive: (index: number) => void) => PickerView
}

/** Writes the link at the range the "@query" took. */
export const insertLink = (editor: Editor, range: Range, target: LinkTarget): void =>
  void editor.chain().focus().deleteRange(range).insertContent([{ type: "text", text: target.text, marks: [{ type: "link", attrs: { href: target.href } }] }, { type: "text", text: " " }]).run()

export const LinkPicker = Extension.create<PickerOptions>({
  name: "docLinkPicker",
  addProseMirrorPlugins() {
    const { targets, view: makeView } = this.options
    return [
      Suggestion<LinkTarget, LinkTarget>({
        editor: this.editor,
        pluginKey: linkPickerKey,
        char: "@",
        allowedPrefixes: [" "],
        allow: ({ editor }) => editor.isEditable && !editor.view.composing && !editor.isActive("codeBlock") && !editor.isActive("code"),
        items: ({ query }) => filterTargets(targets(), query).slice(0, 30),
        command: ({ editor, range, props }) => insertLink(editor, range, props),
        render: () => {
          let props: SuggestionProps<LinkTarget> | null = null
          let at = 0
          const view = makeView((index) => {
            at = index
            show()
          })
          const show = () => view.update(props, at)
          return {
            onStart: (next) => {
              props = next
              at = 0
              if (!next.loading) show() // the items come right after, in onUpdate
            },
            onUpdate: (next) => {
              props = settled(next, props)
              at = Math.min(at, Math.max(0, props.items.length - 1))
              show()
            },
            onExit: () => {
              props = null
              view.update(null, 0)
            },
            onKeyDown: ({ event }) => {
              if (!props) return false
              if (event.key === "Enter") {
                const item = props.items[at]
                if (item) props.command(item)
                return item !== undefined
              }
              const next = stepIndex(event.key, at, props.items.map((item) => item.key))
              if (next < 0) return false
              at = next
              show()
              return true
            }
          }
        }
      })
    ]
  }
})
