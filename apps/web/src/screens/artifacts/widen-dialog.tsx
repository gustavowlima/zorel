// "Give more people access?": shown when a move would let people (or agents) read what they cannot today. Lists who gains and at
// what level; Move and share confirms (the engine takes `confirm` from a person only).
import type { AccessGain } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Dialog, DialogActions } from "@zorel/ui"
import { m as shell } from "../../artifacts/shell/messages"
import { useWho } from "../../artifacts/shell/use-who"
import { m } from "./messages"

const LEVEL: Readonly<Record<AccessGain["level"], "gainView" | "gainComment" | "gainEdit">> = { view: "gainView", comment: "gainComment", edit: "gainEdit" }

export function WidenDialog({ name, gains, onConfirm, onCancel }: { name: string; gains: readonly AccessGain[]; onConfirm: () => void; onCancel: () => void }) {
  const who = useWho()
  const nameOf = (g: AccessGain) => (g.subject === "workspace" ? shell("shareWorkspace") : g.subject === "agents" ? shell("shareAgents") : who.find(g.subject, g.id ?? "").name)
  return (
    <Dialog title={m("widenTitle")} isOpen onClose={onCancel} size="sm">
      <p className="m-0 text-body-sm text-fg-muted">{m("widenBody", { name })}</p>
      <ul className="m-0 flex list-none flex-col gap-1 rounded-block bg-field p-3">
        {gains.map((g) => (
          <li key={`${g.subject}:${g.id ?? ""}`} className="flex items-baseline justify-between gap-3 text-body-sm">
            <span className="truncate">{nameOf(g)}</span>
            <span className="flex-none text-small text-fg-muted">{m(LEVEL[g.level])}</span>
          </li>
        ))}
      </ul>
      <DialogActions>
        <Button variant="ghost" onPress={onCancel}>{t("common.cancel")}</Button>
        <Button variant="primary" onPress={onConfirm}>{m("widenAction")}</Button>
      </DialogActions>
    </Dialog>
  )
}
