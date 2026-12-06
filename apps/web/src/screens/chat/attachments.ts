// What a message of yours carries (GPUI `attachments.rs`): the bytes of an attachment come from the engine behind its
// secret, which the page does not hold, so the shell fetches them. HACK: the Tauri commands `engine_download` ({ path }:
// the file's bytes) and `open_attachment` ({ id, name }: save a copy in the temporary folder, open it with the system's
// app) are the shell slice's to add (src-tauri is not this slice's); until then a picture reads as failed and shows as a
// chip, and Open original reports its failure.
import { kindOfFile } from "@zorel/client"
import { engine } from "../../engine"
import { platform } from "../../platform"

/** Images the thumbnail and the viewer can draw (the others are chips that open in their own app): the content-kind table decides. */
export const isImage = (a: { name: string; mime: string }): boolean => kindOfFile(a.name, a.mime).kind === "image"

// An attachment's bytes, fetched once and kept per attachment (as GPUI keeps its images); a failure is not kept.
const fetched = new Map<string, Promise<ArrayBuffer>>()
export function attachmentBytes(id: string): Promise<ArrayBuffer> {
  let known = fetched.get(id)
  if (!known) {
    known = platform.call<ArrayBuffer | number[]>("engine_download", { path: engine.chats.attachmentPath(id) }).then((raw) => new Uint8Array(raw as ArrayBuffer).buffer as ArrayBuffer)
    known.catch(() => fetched.delete(id))
    fetched.set(id, known)
  }
  return known
}

/** A picture's address once fetched: kept per attachment. */
const pictures = new Map<string, Promise<string>>()

export function pictureUrl(id: string): Promise<string> {
  let known = pictures.get(id)
  if (!known) {
    known = attachmentBytes(id).then((bytes) => URL.createObjectURL(new Blob([bytes])))
    known.catch(() => pictures.delete(id))
    pictures.set(id, known)
  }
  return known
}

/** Opens the attachment in the app the system picks for it. */
export const openAttachment = (a: { id: string; name: string }): Promise<void> => platform.call<void>("open_attachment", { id: a.id, name: a.name })

/** For tests: forgets the fetched pictures. */
export const forgetPictures = () => (pictures.clear(), fetched.clear())
