// The page editor (spec 036). Tiptap (ProseMirror), chosen over Lexical because the Zorel web editor already was Tiptap and
// write.rs promises the same Markdown as its output, and because its StarterKit covers exactly what the pages model
// (headings, quotes, lists, code, bold, italic, strike, links) with the Markdown shortcuts as input rules. Markdown goes in
// and out through markdown.ts, so what is saved is the canonical text of crates/zorel-markdown. Read-only, the same editor
// is how a page is shown.
import { t } from "@zorel/i18n"
import { Button, IconButton } from "@zorel/ui"
import { EditorContent, useEditor, useEditorState } from "@tiptap/react"
import type { Editor } from "@tiptap/core"
import { Bold, Code, Heading1, Heading2, Heading3, Italic, Link, List, ListOrdered, Quote } from "@zorel/icons"
import { useEffect, useState } from "react"
import { clipboardTextParser, clipboardTextSerializer, markdownOf, treeOf } from "./editor"
import { extensions } from "./extensions"
import { m } from "./messages"

interface PageEditorProps {
  /** The page's Markdown when it opens; the editor is made again for another page (use a key). */
  markdown: string
  /** Rich text received from a provider. The editor parses it through its schema. */
  html?: string
  label: string
  editable: boolean
  autoFocus?: boolean
  /** Disable to preserve the original source until the first edit. */
  emitInitialChange?: boolean
  onChange?: (markdown: string, editor: Editor) => void
}

export function PageEditor({ markdown, html, label, editable, autoFocus = false, onChange, emitInitialChange = true }: PageEditorProps) {
  const editor = useEditor({
    extensions,
    content: html ?? treeOf(markdown),
    editable,
    autofocus: autoFocus ? "end" : false,
    immediatelyRender: false,
    editorProps: {
      attributes: { class: "mem-prose", role: "textbox", "aria-multiline": "true", "aria-label": label },
      clipboardTextParser,
      clipboardTextSerializer
    },
    onUpdate: ({ editor: current }) => onChange?.(markdownOf(current), current)
  })
  // once, when the editor exists: the text a save sends if nothing is typed
  useEffect(() => {
    if (editor && emitInitialChange) onChange?.(markdownOf(editor), editor)
  }, [editor])
  useEffect(() => {
    editor?.setEditable(editable, false)
  }, [editor, editable])
  if (!editor) return null
  return (
    <div className="mem-editor">
      {editable && <Toolbar editor={editor} />}
      <EditorContent editor={editor} />
    </div>
  )
}

const TOOLS = [
  { id: "h1", icon: Heading1, label: "pages.tool.h1", active: (e: Editor) => e.isActive("heading", { level: 1 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 1 }).run() },
  { id: "h2", icon: Heading2, label: "pages.tool.h2", active: (e: Editor) => e.isActive("heading", { level: 2 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 2 }).run() },
  { id: "h3", icon: Heading3, label: "pages.tool.h3", active: (e: Editor) => e.isActive("heading", { level: 3 }), run: (e: Editor) => e.chain().focus().toggleHeading({ level: 3 }).run() },
  { id: "bold", icon: Bold, label: "pages.tool.bold", active: (e: Editor) => e.isActive("bold"), run: (e: Editor) => e.chain().focus().toggleBold().run() },
  { id: "italic", icon: Italic, label: "pages.tool.italic", active: (e: Editor) => e.isActive("italic"), run: (e: Editor) => e.chain().focus().toggleItalic().run() },
  { id: "code", icon: Code, label: "pages.tool.code", active: (e: Editor) => e.isActive("code"), run: (e: Editor) => e.chain().focus().toggleCode().run() },
  { id: "bullets", icon: List, label: "pages.tool.bullets", active: (e: Editor) => e.isActive("bulletList"), run: (e: Editor) => e.chain().focus().toggleBulletList().run() },
  { id: "numbers", icon: ListOrdered, label: "pages.tool.numbers", active: (e: Editor) => e.isActive("orderedList"), run: (e: Editor) => e.chain().focus().toggleOrderedList().run() },
  { id: "quote", icon: Quote, label: "pages.tool.quote", active: (e: Editor) => e.isActive("blockquote"), run: (e: Editor) => e.chain().focus().toggleBlockquote().run() },
  { id: "codeBlock", icon: Code, label: "pages.tool.codeBlock", active: (e: Editor) => e.isActive("codeBlock"), run: (e: Editor) => e.chain().focus().toggleCodeBlock().run() }
] as const

function Toolbar({ editor }: { editor: Editor }) {
  const [linking, setLinking] = useState(false)
  const [url, setUrl] = useState("")
  // The toolbar reads the block and marks at the caret.
  const pressed = useEditorState({ editor, selector: ({ editor: current }) => Object.fromEntries([...TOOLS.map((tool) => [tool.id, tool.active(current)]), ["link", current.isActive("link")]]) as Record<string, boolean> })
  const openLink = () => {
    setUrl((editor.getAttributes("link").href as string | undefined) ?? "")
    setLinking(true)
  }
  const apply = () => {
    const href = url.trim()
    const chain = editor.chain().focus().extendMarkRange("link")
    if (href) chain.setLink({ href }).run()
    else chain.unsetLink().run()
    setLinking(false)
  }
  return (
    <div className="mem-toolbar" role="toolbar" aria-label={m("toolbar")}>
      {TOOLS.map((tool) => (
        <IconButton key={tool.id} icon={tool.icon} label={t(tool.label)} aria-pressed={pressed[tool.id]} onPress={() => tool.run(editor)} />
      ))}
      <IconButton icon={Link} label={t("pages.tool.link")} aria-pressed={pressed.link} onPress={openLink} />
      {linking && (
        <div className="mem-link-form">
          {/* biome-ignore lint/a11y/noAutofocus: opening the link action moves focus to the URL field */}
          <input className="zr-input" aria-label={m("linkUrl")} value={url} autoFocus onChange={(event) => setUrl(event.target.value)} onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault()
              apply()
            }
          }} />
          <Button size="sm" variant="primary" onPress={apply}>{t("pages.linkApply")}</Button>
          <Button size="sm" variant="ghost" onPress={() => {
            editor.chain().focus().extendMarkRange("link").unsetLink().run()
            setLinking(false)
          }}>{t("pages.linkRemove")}</Button>
        </div>
      )}
    </div>
  )
}
