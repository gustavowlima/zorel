// The Files panel's code editor (Pierre's, the one t3code uses): colours by language, line numbers, several cursors,
// matching brackets, find and replace. Loaded only when a file opens; each language's colours load on their own.
import type { FileContents } from "@pierre/diffs"
import { type Editor, EditStateManager, Editor as FileEditor, type EditorFactory, type EditorOptions } from "@pierre/diffs/edit"
import { EditProvider, File, type FileOptions, Virtualizer } from "@pierre/diffs/react"
import { useEffect, useMemo, useRef, useState } from "react"
import { CODE_OPTIONS, LOOK, speak } from "./code-look"
import { lineRange } from "./files-tree"

/** What the tabs of one panel keep: whose drafts they are, and each file's text when its tab was left. */
export interface EditorMemory {
  id: string
  texts: Map<string, string>
}

interface CodeEditorProps {
  path: string
  value: string
  onChange: (text: string) => void
  wrap: boolean
  memory: EditorMemory
  /** A match to select: its line (from 1) and its UTF-8 columns. */
  reveal: { line: number; start: number; end: number } | null
  onRevealed: () => void
}

const createEditor: EditorFactory<undefined, undefined> = (type, options, key) => new FileEditor(type, options, key)
const sameLines = (a: string, b: string) => a.replace(/\r\n?/g, "\n") === b.replace(/\r\n?/g, "\n")

/** Mount one per file (`key={path}`). */
export default function CodeEditor({ path, value, onChange, wrap, memory, reveal, onRevealed }: CodeEditorProps) {
  const draft = `${memory.id}:${path}`
  const [editor, setEditor] = useState<Editor<"file"> | null>(null)
  useState(() => {
    speak()
    // Coming back to a tab resumes its undo history, unless the file changed meanwhile.
    if (memory.texts.get(path) !== value) EditStateManager.clear("file", draft)
  })
  const latest = useRef({ value, onChange })
  latest.current = { value, onChange }
  useEffect(() => () => void memory.texts.set(path, latest.current.value), [memory, path])

  // The editor owns the text while it is typed; it gets a new file only when the text changed somewhere else.
  const [file, setFile] = useState<FileContents>({ name: path, contents: value })
  const [typed, setTyped] = useState<string | null>(null)
  if (value !== (typed ?? file.contents)) {
    setFile({ name: path, contents: value })
    setTyped(null)
  }

  const options = useMemo<FileOptions<undefined, undefined>>(
    () => ({ ...CODE_OPTIONS, useTokenTransformer: true, overflow: wrap ? "wrap" : "scroll" }),
    [wrap]
  )
  const [editorOptions] = useState<EditorOptions<"file", undefined, undefined>>(() => ({ ownsVerticalViewport: true, onAttach: setEditor }))

  useEffect(() => {
    if (!editor || !reveal) return
    const line = reveal.line - 1
    const [from, to] = lineRange(latest.current.value.split(/\r\n?|\n/)[line] ?? "", 1, reveal.start, reveal.end)
    editor.setSelections([{ start: { line, character: from }, end: { line, character: to }, direction: "forward" }], { align: "center" })
    onRevealed()
  }, [editor, reveal, onRevealed])

  return (
    <EditProvider createEditor={createEditor}>
      <Virtualizer className="min-h-0 min-w-0 flex-1 overflow-auto" style={LOOK}>
        <File
          file={file}
          edit
          editStateKey={draft}
          editorOptions={editorOptions}
          options={options}
          onEditChange={(event) => {
            // Undone back to the file as it was read: its own line endings return too, even mixed ones.
            const text = sameLines(event.file.contents, file.contents) ? file.contents : event.file.contents
            if (text === latest.current.value) return
            setTyped(text)
            latest.current.onChange(text)
          }}
          className="block min-h-full"
          style={LOOK}
        />
      </Virtualizer>
    </EditProvider>
  )
}
