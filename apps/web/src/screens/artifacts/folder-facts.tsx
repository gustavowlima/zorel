// The facts a folder card or row needs: who made it, its count in words, and its drop target (an artifact dragged from the list
// lands in it; the drag payload is `ARTIFACT_DRAG`). The listing draws folders and artifacts in one list; this only builds the props.
import type { ArtifactFolder } from "@zorel/client"
import { formatAge } from "@zorel/i18n"
import { PersonAvatar, type FolderItemProps } from "@zorel/ui"
import { useState } from "react"
import type { Who } from "../../artifacts/shell/use-who"
import { ARTIFACT_DRAG, isArtifactDrag, isFileDrag } from "./folder-rules"
import { m } from "./messages"

export interface FolderHandlers {
  whoOf: (kind: "person" | "agent", id: string) => Who
  /** An artifact is being dragged: every folder it can go to says so. */
  moving: boolean
  onOpen: (f: ArtifactFolder) => void
  onMenu: (f: ArtifactFolder, x: number, y: number) => void
  /** An artifact (by id) was dropped on a folder. */
  onDropArtifact: (f: ArtifactFolder, artifactId: string) => void
  /** Files dragged in from the desktop were dropped on a folder. */
  onDropFiles: (f: ArtifactFolder, files: readonly File[]) => void
}

/** "1 item" / "N items"; a folder the caller only sees because of something inside it has no count. */
export const countText = (f: ArtifactFolder) =>
  f.access === "none" || f.count === undefined ? m("folderMetaRestricted") : m(f.count === 1 ? "folderItemsOne" : "folderItemsMany", { n: f.count })

export function useFolderFacts({ whoOf, moving, onOpen, onMenu, onDropArtifact, onDropFiles }: FolderHandlers) {
  const [over, setOver] = useState<string | null>(null)
  return (f: ArtifactFolder): FolderItemProps => {
    const who = whoOf("person", f.createdBy)
    const takes = f.access === "edit"
    const here = over === f.id
    return {
      id: f.id,
      name: f.name,
      kind: m("folderMeta"),
      summary: here ? m("dropInFolder") : countText(f),
      time: formatAge(f.updatedAt),
      avatar: <PersonAvatar name={who.name} color={who.color} size={18} />,
      owner: who.name,
      sharedLabel: f.shared ? m("folderShared") : undefined,
      locked: f.access === "none",
      drop: here ? "over" : moving && takes ? "ready" : undefined,
      onOpen: () => onOpen(f),
      onMenu: (x, y) => onMenu(f, x, y),
      dropProps: {
        onDragOver: (e) => {
          const files = isFileDrag(e.dataTransfer.types)
          if (!takes || (!files && !isArtifactDrag(e.dataTransfer.types))) return
          e.preventDefault()
          e.dataTransfer.dropEffect = files ? "copy" : "move"
          setOver(f.id)
        },
        onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) },
        onDrop: (e) => {
          const files = isFileDrag(e.dataTransfer.types)
          if (!takes || (!files && !isArtifactDrag(e.dataTransfer.types))) return
          e.preventDefault()
          setOver(null)
          if (files) return onDropFiles(f, [...e.dataTransfer.files])
          const id = e.dataTransfer.getData(ARTIFACT_DRAG)
          if (id) onDropArtifact(f, id)
        }
      }
    }
  }
}
