// Every source drawing by object name (the candidates are drawn for the preview only and never shipped).
import type { Draw } from "./pipeline"
import { SHELL } from "./icons-shell"
import { KINDS } from "./icons-kinds"
import { DOC } from "./icons-doc"
import { BOARD } from "./icons-board"
import { OBJECTS } from "./icons-objects"
import { OWNER } from "./icons-owner"

// candidates are drawn for the preview only (see ICONS.md, Decisions) and never shipped
export const CANDIDATES = ["comment-plus-inside"]
export const SOURCES: Record<string, Draw> = { ...SHELL, ...KINDS, ...DOC, ...BOARD, ...OBJECTS, ...OWNER }
