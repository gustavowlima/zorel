// The document toolbar: undo/redo, text style, font, marks, lists, quote, code, link, image, table. Tools come from the COMMANDS table.
import type { Editor } from "@tiptap/core"
import { useEditorState } from "@tiptap/react"
import { Button, ToolButton, ToolSeparator, Toolbar } from "@zorel/ui"
import { Image as ImageIcon, Link as LinkIcon, Redo2, Table as TableIcon, Undo2 } from "lucide-react"
import { Fragment, useState } from "react"
import { COMMANDS, type CommandId, GROUPS, insertTable } from "./commands"
import { FontTools, fontOf } from "./font-tools"
import { AltForm, ImageForm } from "./image-form"
import { m } from "./messages"

/** The form open under the toolbar, if any. */
export type Panel = "link" | "image" | "alt" | null

export function DocToolbar({ editor, panel, onPanel }: { editor: Editor; panel: Panel; onPanel: (panel: Panel) => void }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      pressed: Object.fromEntries(Object.entries(COMMANDS).map(([id, command]) => [id, command.active(current)])) as Record<CommandId, boolean>,
      link: current.isActive("link"),
      ...fontOf(current),
      canUndo: current.can().undo(),
      canRedo: current.can().redo()
    })
  })
  return (
    <>
      <Toolbar label={m("toolbar")}>
        <ToolButton icon={Undo2} label={m("undo")} disabled={!state.canUndo} onPress={() => editor.chain().focus().undo().run()} />
        <ToolButton icon={Redo2} label={m("redo")} disabled={!state.canRedo} onPress={() => editor.chain().focus().redo().run()} />
        {GROUPS.map((group, at) => (
          <Fragment key={group[0]}>
            <ToolSeparator />
            {at === 1 && <FontTools editor={editor} family={state.family} size={state.size} />}
            {group.map((id) => (
              <ToolButton key={id} icon={COMMANDS[id].icon} label={m(id)} pressed={state.pressed[id]} onPress={() => COMMANDS[id].run(editor)} />
            ))}
          </Fragment>
        ))}
        <ToolSeparator />
        <ToolButton icon={LinkIcon} label={m("link")} pressed={state.link} onPress={() => onPanel(panel === "link" ? null : "link")} />
        <ToolButton icon={ImageIcon} label={m("image")} pressed={panel === "image"} onPress={() => onPanel(panel === "image" ? null : "image")} />
        <ToolButton icon={TableIcon} label={m("table")} onPress={() => insertTable(editor)} />
      </Toolbar>
      {panel === "link" && <LinkForm editor={editor} onDone={() => onPanel(null)} />}
      {panel === "image" && <ImageForm editor={editor} onDone={() => onPanel(null)} />}
      {panel === "alt" && <AltForm editor={editor} onDone={() => onPanel(null)} />}
    </>
  )
}

/** A link goes to http(s), mailto or a relative target; anything else with a scheme (javascript:, data:) is refused. */
export const safeHref = (href: string) => /^(https?:|mailto:)/i.test(href) || !/^[a-z][a-z0-9+.-]*:/i.test(href)

function LinkForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [url, setUrl] = useState(() => (editor.getAttributes("link").href as string | undefined) ?? "")
  const apply = () => {
    const href = url.trim()
    const chain = editor.chain().focus().extendMarkRange("link")
    if (!href) chain.unsetLink().run()
    else if (safeHref(href)) chain.setLink({ href }).run()
    onDone()
  }
  return (
    <form
      className="mem-link-form"
      onSubmit={(event) => {
        event.preventDefault()
        apply()
      }}
    >
      <input className="zr-input" aria-label={m("linkUrl")} value={url} autoFocus onChange={(event) => setUrl(event.target.value)} />
      <Button type="submit" size="sm" variant="primary">
        {m("linkApply")}
      </Button>
      <Button
        size="sm"
        variant="ghost"
        onPress={() => {
          editor.chain().focus().extendMarkRange("link").unsetLink().run()
          onDone()
        }}
      >
        {m("linkRemove")}
      </Button>
    </form>
  )
}
