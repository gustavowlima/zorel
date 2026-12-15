// The attachments of your message: images as thumbnails that open the viewer (its name, Open original, close), other files as
// chips that open in their own app. A picture that cannot be read is a chip like any file.
import { t } from "@zorel/i18n"
import { Button, Dialog, Spinner } from "@zorel/ui"
import { Paperclip } from "@zorel/icons"
import { useEffect, useState } from "react"
import { ContentView, type ViewerSource } from "../../../components/viewers"
import { attachmentBytes, isImage, openAttachment, pictureUrl } from "../attachments"
import { m } from "../messages"
import type { Attachment } from "../types"

type Picture = { state: "loading" } | { state: "ready"; url: string } | { state: "failed" }

function usePicture(a: Attachment): Picture {
  const image = isImage(a)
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

// The dialog shows the attachment through the viewer table, from the bytes the thumbnail already fetched.
const attachmentSource = (a: Attachment, open: () => void): ViewerSource => ({ key: a.id, name: a.name, mime: a.mime, bytes: () => attachmentBytes(a.id), openInApp: open })

function Chip({ attachment, onFail }: { attachment: Attachment; onFail: (error: unknown) => void }) {
  return (
    <button type="button" className="inline-flex h-(--control-h-xs) cursor-pointer items-center gap-1.5 rounded-control bg-control px-2.5 text-small text-fg-secondary [font:inherit] hover:bg-bg-control-hover" title={m("attachment", { name: attachment.name })} onClick={() => openAttachment(attachment).catch(onFail)}>
      <Paperclip size={16} aria-hidden />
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
      <button type="button" className="flex h-28 max-w-60 min-w-28 cursor-pointer items-center justify-center overflow-hidden rounded-card border border-border bg-control p-0" aria-label={m("attachment", { name: attachment.name })} onClick={() => setViewing(true)}>
        {picture.state === "ready" ? <img src={picture.url} alt="" className="h-full object-cover" /> : <Spinner label={t("common.loading")} />}
      </button>
      <Dialog title={attachment.name} isOpen={viewing} onClose={() => setViewing(false)} width={960}>
        <div className="flex max-h-[70vh] items-center justify-center [&_img]:max-h-[70vh] [&_img]:max-w-full [&_img]:rounded-card [&_img]:object-contain">
          <ContentView source={attachmentSource(attachment, () => openAttachment(attachment).catch(onFail))} />
        </div>
        <div className="mt-3 flex justify-end gap-2">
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
      <ul className="m-0 flex list-none flex-wrap justify-end gap-1.5 p-0">
        {attachments.map((a) => (
          <li key={a.id}>{isImage(a) ? <Thumb attachment={a} onFail={fail} /> : <Chip attachment={a} onFail={fail} />}</li>
        ))}
      </ul>
      {failed ? <p className="text-small leading-small text-danger" role="alert">{t("common.loadFailed")}</p> : null}
    </>
  )
}
