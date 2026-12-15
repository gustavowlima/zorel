// Agents working in a copy of their own, above the message box: one quiet row each with whose copy and its branch, Merge
// into the project (a conflict leaves the project as it was) or Discard after a confirm. A refusal's words (git's own
// message) show under the row.
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog } from "@zorel/ui"
import { Branch } from "@zorel/icons"
import { useState } from "react"
import { engine } from "../../engine"
import { type Copy } from "./model/copies"
import { RowCard } from "./rows/parts"

function CopyRow({ chatId, copy }: { chatId: string; copy: Copy }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [asking, setAsking] = useState(false)
  const run = (call: () => Promise<unknown>) => {
    setBusy(true)
    setError(undefined)
    call().then(
      () => setBusy(false),
      (failure: unknown) => {
        console.error("agent copy", failure)
        setError(engine.panels.refusalOf(failure) ?? t("copies.failed"))
        setBusy(false)
      }
    )
  }
  return (
    <RowCard surface className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <Branch size={16} className="text-fg-muted" aria-hidden />
        <div className="flex min-w-0 flex-1 flex-col">
          <span>{t("copies.line", { agent: copy.name })}</span>
          <code className="text-small leading-small text-fg-muted">{copy.branch}</code>
        </div>
        <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => setAsking(true)}>{t("copies.discard")}</Button>
        <Button variant="primary" size="sm" isDisabled={busy} onPress={() => run(() => engine.panels.joinWorktree(chatId, copy.agentId))}>{t("copies.merge")}</Button>
      </div>
      {error ? <p className="m-0 text-danger" role="alert">{error}</p> : null}
      <ConfirmDialog
        title={t("copies.discardTitle", { agent: copy.name })}
        body={t("copies.discardBody")}
        action={t("copies.discard")}
        cancel={t("common.cancel")}
        isOpen={asking}
        onCancel={() => setAsking(false)}
        onConfirm={() => (setAsking(false), run(() => engine.panels.discardWorktree(chatId, copy.agentId)))}
      />
    </RowCard>
  )
}

export function Copies({ chatId, copies }: { chatId: string; copies: ReadonlyArray<Copy> }) {
  if (copies.length === 0) return null
  return (
    <div className="mb-2 flex flex-col gap-2">
      {copies.map((copy) => <CopyRow key={copy.agentId} chatId={chatId} copy={copy} />)}
    </div>
  )
}
