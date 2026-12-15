// Every context menu of the Artefatos screen and the shell, as data (plan 2b): pure functions of the artifact, rendered by
// the shared ContextMenu or Menu. Destructive rows are last; every row's icon comes from shared/menu-icons. The id is what the caller acts on.
import { type ArtifactFolder, type ArtifactMeta, kindOfFile, type MenuEntry } from "@zorel/client"
import type { ZIcon } from "@zorel/icons"
import { m } from "./messages"

type Row = { danger?: boolean; disabled?: boolean }
const item = (id: string, label: string, extra: Row = {}): MenuEntry => ({ type: "item", id, label, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }

const editable = (a: ArtifactMeta) => a.access === "edit"

/** "New" button and the empty area of the list: the same rows. */
export const newMenu = (): MenuEntry[] => [item("new:folder", m("newFolder")), SEPARATOR, item("new:document", m("newDoc")), item("new:sheet", m("newSheet")), item("new:board", m("newBoard")), SEPARATOR, item("upload", m("upload"))]
export const emptyAreaMenu = newMenu

export const listItemMenu = (a: ArtifactMeta): MenuEntry[] => [
  item("open", m("open")),
  item("side", m("openSide")),
  SEPARATOR,
  item("share", m("share"), { disabled: !editable(a) }),
  item("download", m("download")),
  item("move", m("moveTo"), { disabled: !editable(a) }),
  SEPARATOR,
  item("trash", m("trash"), { danger: true, disabled: !editable(a) })
]

/** A folder's menu: open, rename, move, share, delete (all but open are for its creator or an admin). Destructive last. */
export const folderMenu = (f: ArtifactFolder): MenuEntry[] => [
  item("open", m("open")),
  SEPARATOR,
  item("rename", m("rename"), { disabled: !f.canManage }),
  item("move", m("moveTo"), { disabled: !f.canManage }),
  item("share", m("share"), { disabled: !f.canManage }),
  SEPARATOR,
  item("delete", m("deleteFolder"), { danger: true, disabled: !f.canManage })
]

export const trashItemMenu = (a: ArtifactMeta): MenuEntry[] => [item("restore", m("restoreItem"), { disabled: !editable(a) }), SEPARATOR, item("delete", m("deleteForever"), { danger: true, disabled: !editable(a) })]

/** A csv or xlsx file can become a live sheet. */
export const opensAsSheet = (a: ArtifactMeta) => a.kind === "file" && ["csv", "sheet"].includes(kindOfFile(a.title).kind)

/** What the "…" also carries because the header does not: the chat toggle and, beside the list, the full view. */
export interface HeaderExtras { chat?: boolean; expand?: boolean }
/** The "…" of the shell header. */
export const headerMenu = (a: ArtifactMeta, extras: HeaderExtras = {}): MenuEntry[] => [
  item("history", m("history")),
  ...(a.kind === "document" ? [item("pages", m("pages"))] : []),
  ...(extras.chat ? [item("chat", m("chat"))] : []),
  ...(extras.expand ? [item("expand", m("expand"))] : []),
  SEPARATOR,
  item("share", m("share"), { disabled: !editable(a) }),
  item("copy", m("makeCopy"), { disabled: !editable(a) }),
  ...(opensAsSheet(a) ? [item("as-sheet", m("openAsSheet"))] : []),
  item("download", m("download")),
  SEPARATOR,
  item("trash", m("trash"), { danger: true, disabled: !editable(a) })
]

/** The header's avatars: one row per agent that is here. */
export const agentAvatarMenu = (agents: ReadonlyArray<{ id: string; name: string }>): MenuEntry[] => agents.map((agent) => item(`agent:${agent.id}`, m("viewAgent", { name: agent.name })))

/** The rows of the dropdown `Menu` (it has its own simpler entry shape): items only. */
export const dropdownItems = (entries: readonly MenuEntry[], iconOf: (id: string) => ZIcon | undefined) =>
  entries.flatMap((entry) => (entry.type === "item" ? [{ id: entry.id, label: entry.label, icon: iconOf(entry.id), ...(entry.danger && { danger: true }), ...(entry.disabled && { disabled: true }) }] : []))
