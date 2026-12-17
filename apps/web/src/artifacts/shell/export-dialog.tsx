// Export of a board as a picture: file type (PNG or SVG) and background (solid or transparent). The picture is drawn from the
// board on screen (else the saved one) by board-core `toSvg`, the same drawing as the previews; a PNG is that SVG painted on a canvas.
import type { ArtifactMeta } from "@zorel/client"
import { parseBoard, toSvg } from "@zorel/board-core"
import { t } from "@zorel/i18n"
import { Button, Dialog, Select } from "@zorel/ui"
import { useState } from "react"
import { saveBlob, selectionSvg, svgToPng } from "../editors/board/export-image"
import { liveBoard, liveSelection } from "../shared/live-boards"
import { artifactBytes } from "./bytes"
import { m } from "./messages"
import { ShareError, ShareName, ShareRow } from "./share-parts"

type Kind = "png" | "svg"
type Background = "solid" | "transparent"
type Area = "all" | "selection"

/** `toSvg` paints the board's background as its first rect; a transparent picture drops it. */
const withBackground = (svg: string, background: Background): string => (background === "solid" ? svg : svg.replace(/<rect [^>]*\/>/, ""))

export function ExportDialog({ artifact, onClose }: { artifact: ArtifactMeta; onClose: () => void }) {
  const [kind, setKind] = useState<Kind>("png")
  const [background, setBackground] = useState<Background>("solid")
  const hasSelection = liveSelection(artifact.id).size > 0
  const [area, setArea] = useState<Area>(hasSelection ? "selection" : "all")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)

  const save = async () => {
    setBusy(true)
    setError(false)
    try {
      const board = liveBoard(artifact.id) ?? parseBoard(new TextDecoder().decode(await artifactBytes(artifact.id))).board
      const ids = liveSelection(artifact.id)
      const picked = hasSelection && area === "selection" ? selectionSvg(board, ids) : null
      const svg = withBackground(picked ?? toSvg(board), background)
      saveBlob(kind === "svg" ? new Blob([svg], { type: "image/svg+xml" }) : await svgToPng(svg, 2), `${artifact.title || "board"}.${kind}`)
      onClose()
    } catch {
      setError(true)
      setBusy(false)
    }
  }

  return (
    <Dialog title={m("exportTitle")} isOpen onClose={onClose} size="sm">
      <ShareRow>
        <ShareName>{m("exportKind")}</ShareName>
        <Select label={m("exportKind")} options={[{ id: "png", label: "PNG" }, { id: "svg", label: "SVG" }]} value={kind} onChange={(id) => setKind(id as Kind)} />
      </ShareRow>
      {hasSelection && (
        <ShareRow>
          <ShareName>{m("exportArea")}</ShareName>
          <Select label={m("exportArea")} options={[{ id: "all", label: m("exportAll") }, { id: "selection", label: m("exportSelection") }]} value={area} onChange={(id) => setArea(id as Area)} />
        </ShareRow>
      )}
      <ShareRow>
        <ShareName>{m("exportBackground")}</ShareName>
        <Select label={m("exportBackground")} options={[{ id: "solid", label: m("exportSolid") }, { id: "transparent", label: m("exportTransparent") }]} value={background} onChange={(id) => setBackground(id as Background)} />
      </ShareRow>
      {error && <ShareError>{m("exportFailed")}</ShareError>}
      <div className="zr-dialog-actions">
        <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={busy} onPress={() => void save()}>{m("exportAction")}</Button>
      </div>
    </Dialog>
  )
}
