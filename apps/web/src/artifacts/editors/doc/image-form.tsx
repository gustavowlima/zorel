// The image panels under the toolbar: insert one (an https address or an upload to Artefatos) or describe the selected one.
import type { Editor } from "@tiptap/core"
import { artifactBytesPath } from "@zorel/client"
import { safeImageUrl } from "@zorel/doc-core"
import { Button } from "@zorel/ui"
import { useRef, useState } from "react"
import { uploadArtifact } from "../../../screens/artifacts/upload"
import { m } from "./messages"

const baseName = (name: string) => name.replace(/\.[^.]+$/, "")

/** `owner` is the document the picture is placed in: it owns the upload (kept out of the library, follows the document). */
export function ImageForm({ editor, owner, onDone }: { editor: Editor; owner: string; onDone: () => void }) {
  const [url, setUrl] = useState("")
  const [error, setError] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const insert = (src: string, alt: string) => {
    editor.chain().focus().setImage({ src, alt }).run()
    onDone()
  }
  const upload = async (picked: File) => {
    try {
      insert(artifactBytesPath((await uploadArtifact(picked, { parent: owner })).id), baseName(picked.name))
    } catch (cause) {
      console.error("image upload:", cause)
      setError(m("imageFailed"))
    }
  }
  return (
    <form
      className="mem-link-form"
      onSubmit={(event) => {
        event.preventDefault()
        const src = url.trim()
        if (!src) return
        if (safeImageUrl(src)) insert(src, "")
        else setError(m("imageUnsafe"))
      }}
    >
      <input className="zr-input" data-size="sm" aria-label={m("imageUrl")} value={url}
        // biome-ignore lint/a11y/noAutofocus: the form opens from the user's own action and its first field takes the typing.
        autoFocus
        onChange={(event) => (setUrl(event.target.value), setError(null))} />
      <Button type="submit" size="sm" variant="primary">
        {m("imageInsert")}
      </Button>
      <Button size="sm" variant="ghost" onPress={() => file.current?.click()}>
        {m("imageUpload")}
      </Button>
      <input ref={file} type="file" accept="image/*" hidden aria-label={m("imageUpload")} onChange={(event) => event.target.files?.[0] && void upload(event.target.files[0])} />
      {error && <span role="alert">{error}</span>}
    </form>
  )
}

/** The description (alt text) of the selected image. */
export function AltForm({ editor, onDone }: { editor: Editor; onDone: () => void }) {
  const [alt, setAlt] = useState(() => String(editor.getAttributes("image").alt ?? ""))
  return (
    <form
      className="mem-link-form"
      onSubmit={(event) => {
        event.preventDefault()
        editor.chain().focus().updateAttributes("image", { alt: alt.trim() }).run()
        onDone()
      }}
    >
      <input className="zr-input" data-size="sm" aria-label={m("imageAlt")} value={alt}
        // biome-ignore lint/a11y/noAutofocus: the form opens from the user's own action and its first field takes the typing.
        autoFocus
        onChange={(event) => setAlt(event.target.value)} />
      <Button type="submit" size="sm" variant="primary">
        {m("linkApply")}
      </Button>
    </form>
  )
}
