// The small forms that open at the top of the page: an image's address or file, an image's description.
// They are opened by the floating bar, the "/" menu and the context menus (there is no fixed toolbar).
import type { Editor } from "@tiptap/core"
import { AltForm, ImageForm } from "./image-form"
import { m } from "./messages"

/** The form open under the top of the page, if any; "link" and "embed" are dialogs (doc-editor.tsx draws them), not a form under the toolbar. */
export type Panel = "link" | "image" | "alt" | "embed" | null

/** The form for the open panel, in a strip above the page. */
export function PanelForms({ editor, owner, panel, onPanel }: { editor: Editor; owner: string; panel: Panel; onPanel: (panel: Panel) => void }) {
  const done = () => onPanel(null)
  return (
    <>
      {panel === "image" && <ImageForm editor={editor} owner={owner} onDone={done} />}
      {panel === "alt" && <AltForm editor={editor} onDone={done} />}
    </>
  )
}

/** A link goes to http(s), mailto or a relative target; anything else with a scheme (javascript:, data:) is refused. Browsers
 * skip leading spaces and control characters and drop tabs and line breaks inside a scheme ("\tjavascript:", "java\nscript:"),
 * so the test is on the text without them. */
export const safeHref = (href: string) => {
  // Char codes instead of a control-character regex: drops U+0000-U+0020 and U+007F-U+009F.
  const seen = [...href].filter((c) => {
    const code = c.charCodeAt(0)
    return code > 0x20 && (code < 0x7f || code > 0x9f)
  }).join("")
  return /^(https?:|mailto:)/i.test(seen) || !/^[a-z][a-z0-9+.-]*:/i.test(seen)
}

