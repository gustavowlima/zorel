// One memory over the chat where it was kept: the same row as the Memory page (its text whole, where it came from, edit,
// move, pin, forget), with its actions under the text.
import { t } from "@zorel/i18n"
import { Dialog } from "@zorel/ui"
import { useState } from "react"
import { useFactActions } from "./actions"
import { FactRow } from "./fact-row"
import type { Memory, Owners } from "./types"

/** The engine's `memories` notice reads the chat's list again. */
const reload = () => {}

export function FactDialog({ fact, memories, owners, onClose }: { fact: Memory; memories: readonly Memory[]; owners: Owners; onClose: () => void }) {
  const actions = useFactActions(reload)
  const [editing, setEditing] = useState(false)
  return (
    <Dialog title={fact.title.trim() || t("memory.title")} isOpen onClose={onClose} closeLabel={t("common.close")}>
      <div className="mem-fact-alone whitespace-pre-line">
        <FactRow
          fact={fact}
          memories={memories}
          owners={owners}
          now={Date.now()}
          showScope
          editing={editing}
          failed={actions.failed?.note ?? null}
          onEdit={() => setEditing(true)}
          onSaveEdit={(_, text) => {
            setEditing(false)
            if (text !== "" && text !== fact.text) void actions.patch(fact, { text })
          }}
          onCancelEdit={() => setEditing(false)}
          onPatch={(_, body) => void actions.patch(fact, body)}
          onForget={() => void actions.forget(fact)}
          onDelete={() => void actions.remove(fact.id)}
        />
      </div>
    </Dialog>
  )
}
