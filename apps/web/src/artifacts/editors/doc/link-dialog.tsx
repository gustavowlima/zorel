// The link dialog: the text and the address of a link in one place. It opens from the bubble, the dock, "/" and the context menu.
// The address field takes a pasted link or "/" plus a title: the pages and sections of this document come up as a list to pick.
import { getMarkRange } from "@tiptap/core"
import type { Editor } from "@tiptap/core"
import { Button, Dialog, MenuList, MenuRow, MenuSection } from "@zorel/ui"
import { DocumentIcon, Hash } from "@zorel/icons"
import { useMemo, useState } from "react"
import { filterTargets, type LinkTarget } from "./link-picker"
import { m } from "./messages"
import { safeHref } from "./panels"

/** The range the dialog edits: the link under the caret, else the selection. */
const rangeOf = (editor: Editor) => {
  const { state } = editor
  const link = state.schema.marks.link
  return (link && editor.isActive("link") && getMarkRange(state.selection.$from, link)) || { from: state.selection.from, to: state.selection.to }
}

export function LinkDialog({ editor, targets, onClose }: { editor: Editor; targets: () => LinkTarget[]; onClose: () => void }) {
  const range = useMemo(() => rangeOf(editor), [editor])
  const existing = editor.isActive("link")
  const [text, setText] = useState(() => editor.state.doc.textBetween(range.from, range.to, " "))
  const [url, setUrl] = useState(() => (editor.getAttributes("link").href as string | undefined) ?? "")
  const [active, setActive] = useState(0)
  const picking = url.startsWith("/")
  const options = useMemo(() => (picking ? filterTargets(targets(), url.slice(1)) : []), [picking, url, targets])
  const href = url.trim()
  const valid = href !== "" && !picking && safeHref(href)

  const pick = (target: LinkTarget) => {
    setUrl(target.href)
    if (!text.trim()) setText(target.text)
    setActive(0)
  }
  const save = () => {
    if (!valid) return
    const label = text.trim() || href
    editor.chain().focus().insertContentAt(range, { type: "text", text: label, marks: [{ type: "link", attrs: { href } }] }).run()
    onClose()
  }
  const remove = () => {
    editor.chain().focus().setTextSelection(range).unsetLink().run()
    onClose()
  }
  const onUrlKey = (event: React.KeyboardEvent) => {
    if (!picking || options.length === 0) return
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (step) { event.preventDefault(); setActive((active + step + options.length) % options.length) }
    else if (event.key === "Enter") { event.preventDefault(); pick(options[Math.min(active, options.length - 1)]!) }
  }

  return (
    <Dialog title={m("linkTitle")} isOpen onClose={onClose} header={(title) => <span className="zr-visually-hidden">{title}</span>}>
      <form className="flex flex-col gap-4" onSubmit={(event) => { event.preventDefault(); save() }}>
        <label className="flex flex-col gap-2">
          <span className="zr-field-label">{m("linkText")}</span>
          <input className="zr-input" value={text} onChange={(event) => setText(event.target.value)} />
        </label>
        <label className="flex flex-col gap-2">
          <span className="zr-field-label">{m("linkField")}</span>
          <input className="zr-input" value={url} autoFocus placeholder={m("linkFieldHint")} onChange={(event) => { setUrl(event.target.value); setActive(0) }} onKeyDown={onUrlKey} />
        </label>
        {picking && (
          <div className="max-h-55 overflow-y-auto">
          <MenuList label={m("linkPicker")} role="listbox">
            {options.length === 0 && <MenuSection>{m("linkPickerEmpty")}</MenuSection>}
            {options.map((item, at) => (
              <MenuRow key={item.key} role="option" label={item.text} {...(item.where && { description: item.where })} icon={item.kind === "page" ? DocumentIcon : Hash} active={at === active} onHover={() => setActive(at)} onPress={() => pick(item)} />
            ))}
          </MenuList>
          </div>
        )}
        <div className="flex items-center gap-2">
          {existing && <Button variant="ghost" onPress={remove}>{m("linkRemove")}</Button>}
          <span className="flex-1" />
          <Button variant="secondary" onPress={onClose}>{m("linkCancel")}</Button>
          <Button type="submit" variant="primary" isDisabled={!valid}>{m("linkSave")}</Button>
        </div>
      </form>
    </Dialog>
  )
}
