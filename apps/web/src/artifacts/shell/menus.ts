// Every context menu of the Artefatos screen and the shell, as data (plan 2b): pure functions of the artifact, rendered by
// the shared ContextMenu or Menu. Destructive rows are last and have no icons. The id is what the caller acts on.
import { type ArtifactMeta, kindOfFile, type MenuEntry } from "@zorel/client"
import { m } from "./messages"

type Row = { danger?: boolean; disabled?: boolean }
const item = (id: string, label: string, extra: Row = {}): MenuEntry => ({ type: "item", id, label, ...extra })
const SEPARATOR: MenuEntry = { type: "separator" }

const editable = (a: ArtifactMeta) => a.access === "edit"

/** "New" button and the empty area of the list: the same rows. */
export const newMenu = (): MenuEntry[] => [item("new:document", m("newDoc")), item("new:sheet", m("newSheet")), item("new:board", m("newBoard")), SEPARATOR, item("upload", m("upload"))]
export const emptyAreaMenu = newMenu

export const listItemMenu = (a: ArtifactMeta): MenuEntry[] => [
  item("open", m("open")),
  item("expand", m("openFull")),
  item("share", m("share"), { disabled: !editable(a) }),
  item("download", m("download")),
  SEPARATOR,
  item("trash", m("trash"), { danger: true, disabled: !editable(a) })
]

export const trashItemMenu = (a: ArtifactMeta): MenuEntry[] => [item("restore", m("restoreItem"), { disabled: !editable(a) }), SEPARATOR, item("delete", m("deleteForever"), { danger: true, disabled: !editable(a) })]

/** A csv or xlsx file can become a live sheet. */
export const opensAsSheet = (a: ArtifactMeta) => a.kind === "file" && ["csv", "sheet"].includes(kindOfFile(a.title).kind)

/** The "…" of the shell header. */
export const headerMenu = (a: ArtifactMeta): MenuEntry[] => [
  item("history", m("history")),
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
export const dropdownItems = (entries: readonly MenuEntry[]) =>
  entries.flatMap((entry) => (entry.type === "item" ? [{ id: entry.id, label: entry.label, ...(entry.danger && { danger: true }), ...(entry.disabled && { disabled: true }) }] : []))
