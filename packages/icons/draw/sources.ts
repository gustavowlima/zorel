// Every source drawing by object name (the candidates are drawn for the preview only and never shipped).
import type { Draw } from "./pipeline.ts"
import { SHELL } from "./icons-shell.ts"
import { KINDS } from "./icons-kinds.ts"
import { DOC } from "./icons-doc.ts"
import { BOARD } from "./icons-board.ts"
import { OBJECTS } from "./icons-objects.ts"
import { OWNER } from "./icons-owner.ts"

// candidates are drawn for the preview only (see ICONS.md, Decisions) and never shipped
export const CANDIDATES = ["comment-plus-inside"]
export const SOURCES: Record<string, Draw> = { ...SHELL, ...KINDS, ...DOC, ...BOARD, ...OBJECTS, ...OWNER }
