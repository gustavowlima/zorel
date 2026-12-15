// The icon of each artifact kind: on a type chip and where a thumbnail has nothing to show.
import type { ArtifactKind } from "@zorel/client"
import type { Chip } from "./rules"
import { Folder, FileIcon, FileImage, DocumentIcon, Board, Sheet, Table, type ZIcon } from "@zorel/icons"

export const KIND_ICON: Readonly<Record<ArtifactKind, ZIcon>> = { document: DocumentIcon, sheet: Sheet, board: Board, table: Table, image: FileImage, pdf: DocumentIcon, html: DocumentIcon, diagram: Board, file: FileIcon }

/** The icon of each type chip: the kinds' own, and the folder. */
export const CHIP_ICON: Readonly<Record<Chip, ZIcon>> = { folder: Folder, document: DocumentIcon, sheet: Sheet, board: Board, image: FileImage, pdf: DocumentIcon, file: FileIcon }
