// The small forms that open at the top of the page: an image's address or file, an image's description.
// They are opened by the floating bar, the "/" menu and the context menus (there is no fixed toolbar).
import type { Editor } from "@tiptap/core"
import { AltForm, ImageForm } from "./image-form"
import { m } from "./messages"

/** The form open under the top of the page, if any; "link" and "embed" are dialogs (doc-editor.tsx draws them), not a form under the toolbar. */
export type Panel = "link" | "image" | "alt" | "embed" | null

/** The form for the open panel, in a strip above the page. */
export function PanelForms({ editor, panel, onPanel }: { editor: Editor; panel: Panel; onPanel: (panel: Panel) => void }) {
  const done = () => onPanel(null)
  return (
    <>
      {panel === "image" && <ImageForm editor={editor} onDone={done} />}
      {panel === "alt" && <AltForm editor={editor} onDone={done} />}
    </>
  )
}

/** A link goes to http(s), mailto or a relative target; anything else with a scheme (javascript:, data:) is refused. Browsers
 * skip leading spaces and control characters and drop tabs and line breaks inside a scheme ("\tjavascript:", "java\nscript:"),
 * so the test is on the text without them. */
export const safeHref = (href: string) => {
  // eslint-disable-next-line no-control-regex
  const seen = href.replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
  return /^(https?:|mailto:)/i.test(seen) || !/^[a-z][a-z0-9+.-]*:/i.test(seen)
}

