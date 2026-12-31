// The icon of each artifact kind: where a thumbnail has nothing to show.
import type { ArtifactKind } from "@zorel/client"
import { FileIcon, FileImage, DocumentIcon, Board, Sheet, type ZIcon } from "@zorel/icons"

export const KIND_ICON: Readonly<Record<ArtifactKind, ZIcon>> = { document: DocumentIcon, sheet: Sheet, board: Board, image: FileImage, pdf: DocumentIcon, html: DocumentIcon, diagram: Board, file: FileIcon }
