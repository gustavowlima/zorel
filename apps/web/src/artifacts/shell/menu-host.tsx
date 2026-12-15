// Draws the one context menu an editor asked for (`EditorProps.onMenu`): the entries come from the module's `menus`
// table, so an editor only says where, which menu and what to do on a choice. Closes after a choice or on dismiss.
import { ContextMenu } from "@zorel/ui"
import { menuIcon } from "../shared/menu-icons"
import { type ReactNode, useCallback, useState } from "react"
import type { EditorModule, MenuRequest } from "./types"

interface Props {
  readonly menus: EditorModule["menus"]
  readonly readOnly: boolean
  /** An entry that asks the agent (see ASK_ENTRIES) was chosen; the editor has already reported its selection. */
  readonly onAsk?: (mode: "open" | "toggle") => void
  readonly children: (onMenu: (request: MenuRequest) => void) => ReactNode
}

/** The entry ids that mean "Pedir ao agente" in the editors' menus (doc and board: "ask", sheet: "ask-agent"). */
const ASK_ENTRIES: ReadonlySet<string> = new Set(["ask", "ask-agent"])

export function MenuHost({ menus, readOnly, onAsk, children }: Props) {
  const [open, setOpen] = useState<MenuRequest | null>(null)
  const onMenu = useCallback((request: MenuRequest) => setOpen(request), [])
  const build = open && menus[open.menu]
  return (
    <>
      {children(onMenu)}
      {open && build && (
        <ContextMenu
          at={open}
          iconOf={menuIcon}
          label={open.label}
          entries={build({ readOnly, target: open.target })}
          onAction={(id) => {
            setOpen(null)
            open.onAction(id)
            if (ASK_ENTRIES.has(id)) onAsk?.("open")
          }}
          onClose={() => {
            setOpen(null)
            open.onClose?.()
          }}
        />
      )}
    </>
  )
}
