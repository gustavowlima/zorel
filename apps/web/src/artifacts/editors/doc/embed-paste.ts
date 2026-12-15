// Pasting a link to an artifact on a line of its own makes an embed block (the link text is not kept). A link inside text,
// several lines, or any other text is left to the normal paste.
import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"
import type { ArtifactRef } from "@zorel/client"
import { refOfLink } from "../../shared/embed"

export const pastedEmbed = (text: string, own?: string): ArtifactRef | null => {
  const line = text.trim()
  if (!line || /\s/.test(line)) return null
  const ref = refOfLink(line)
  return ref && ref.artifact !== own ? ref : null
}

export const EmbedPaste = Extension.create<{ artifactId: string }>({
  name: "embedPaste",
  addOptions: () => ({ artifactId: "" }),
  addProseMirrorPlugins() {
    const own = this.options.artifactId
    return [
      new Plugin({
        key: new PluginKey("embedPaste"),
        props: {
          handlePaste: (view, event) => {
            const ref = pastedEmbed(event.clipboardData?.getData("text/plain") ?? "", own)
            const { $from, empty } = view.state.selection
            const embed = view.state.schema.nodes.embed
            // Only into an empty paragraph: the link is on its own line.
            if (!ref || !embed || !empty || !view.editable || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0) return false
            view.dispatch(view.state.tr.replaceRangeWith($from.before(), $from.after(), embed.create({ ref })).scrollIntoView())
            return true
          }
        }
      })
    ]
  }
})
