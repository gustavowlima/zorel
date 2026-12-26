// What a viewer is given (spec 043 §2). A source says how to fetch its content; the viewers never know where it lives
// (a chat's folder, an attachment, later an artifact version), so each host builds one and the table does the rest.
import type { SheetPreview } from "@zorel/client"
import type { ReactNode } from "react"

export interface ViewerSource {
  /** Changes when the content may differ: a viewer is mounted afresh for a new key. */
  key: string
  name: string
  /** The type of the bytes (from the content-kind table), for a Blob. */
  mime: string
  bytes: () => Promise<ArrayBuffer>
  /** Text kinds: null when the content is not text. Absent: the viewer cannot read it as text. */
  text?: () => Promise<string | null>
  /** csv / xlsx: the server's parsed rows. */
  sheet?: () => Promise<SheetPreview>
  /** A drawing made for a white page: shown on one, or its black lines vanish on the dark canvas. */
  paper?: boolean
  /** Only where the file lives on this computer. */
  openInApp?: () => void
}

export interface ViewerProps {
  source: ViewerSource
  /** The text the host already holds (its editor's current text); the viewer reads `source.text()` when absent. */
  text?: string | undefined
  /** The file's size in bytes, when the host knows it. */
  size?: number | undefined
  /** The host's own editor for text kinds (the Files panel's): shown instead of a read-only view. */
  editor?: ReactNode
}
