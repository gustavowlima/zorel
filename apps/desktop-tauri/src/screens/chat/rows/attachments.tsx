// The attachments of your message: images as thumbnails that open the viewer (its name, Open original, close), other files as
// chips that open in their own app. A picture that cannot be read is a chip like any file.
import { t } from "@zorel/i18n"
import { Button, Dialog, Spinner } from "@zorel/ui"
import { Paperclip } from "lucide-react"
import { useEffect, useState } from "react"
import { isImage, openAttachment, pictureUrl } from "../attachments"
import { m } from "../messages"
import type { Attachment } from "../types"

type Picture = { state: "loading" } | { state: "ready"; url: string } | { state: "failed" }

function usePicture(a: Attachment): Picture {
  const image = isImage(a.mime)
  const [picture, setPicture] = useState<Picture>(image ? { state: "loading" } : { state: "failed" })
  useEffect(() => {
    if (!image) return
    let live = true
    pictureUrl(a.id).then(
      (url) => live && setPicture({ state: "ready", url }),
      (error: unknown) => (console.error("attachment", error), live && setPicture({ state: "failed" }))
    )
    return () => {
      live = false
    }
  }, [a.id, image])
  return picture
}

function Chip({ attachment, onFail }: { attachment: Attachment; onFail: (error: unknown) => void }) {
  return (
    <button type="button" className="chat-attachment" title={m("attachment", { name: attachment.name })} onClick={() => openAttachment(attachment).catch(onFail)}>
      <Paperclip size={13} strokeWidth={1.6} aria-hidden />
      {attachment.name}
    </button>
  )
}

function Thumb({ attachment, onFail }: { attachment: Attachment; onFail: (error: unknown) => void }) {
  const picture = usePicture(attachment)
  const [viewing, setViewing] = useState(false)
  if (picture.state === "failed") return <Chip attachment={attachment} onFail={onFail} />
  return (
    <>
      <button type="button" className="chat-thumb" aria-label={m("attachment", { name: attachment.name })} onClick={() => setViewing(true)}>
        {picture.state === "ready" ? <img src={picture.url} alt="" /> : <Spinner label={t("common.loading")} />}
      </button>
      <Dialog title={attachment.name} isOpen={viewing} onClose={() => setViewing(false)} width={960}>
        <div className="chat-viewer">
          {picture.state === "ready" ? <img src={picture.url} alt={attachment.name} /> : <Spinner label={t("common.loading")} />}
        </div>
        <div className="chat-viewer-actions">
          <Button size="sm" onPress={() => openAttachment(attachment).catch(onFail)}>{t("chat.openOriginal")}</Button>
          <Button size="sm" onPress={() => setViewing(false)}>{t("common.close")}</Button>
        </div>
      </Dialog>
    </>
  )
}

export function Attachments({ attachments }: { attachments: ReadonlyArray<Attachment> }) {
  const [failed, setFailed] = useState(false)
  if (attachments.length === 0) return null
  const fail = (error: unknown) => (console.error("open attachment", error), setFailed(true))
  return (
    <>
      <ul className="chat-attachments">
        {attachments.map((a) => (
          <li key={a.id}>{isImage(a.mime) ? <Thumb attachment={a} onFail={fail} /> : <Chip attachment={a} onFail={fail} />}</li>
        ))}
      </ul>
      {failed ? <p className="chat-small chat-tone-danger" role="alert">{t("common.loadFailed")}</p> : null}
    </>
  )
}
