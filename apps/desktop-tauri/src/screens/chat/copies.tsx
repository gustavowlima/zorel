// Agents working in a copy of their own, above the message box: one quiet row each with whose copy and its branch, Merge
// into the project (a conflict leaves the project as it was) or Discard after a confirm. A refusal's words (git's own
// message) show under the row.
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog } from "@zorel/ui"
import { GitBranch } from "lucide-react"
import { useState } from "react"
import { engine } from "../../engine"
import { type Copy } from "./model/copies"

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
    <div className="chat-copy">
      <div className="chat-copy-line">
        <GitBranch size={16} strokeWidth={1.6} className="chat-tone-muted" aria-hidden />
        <div className="chat-copy-text">
          <span>{t("copies.line", { agent: copy.name })}</span>
          <code className="chat-small chat-tone-muted">{copy.branch}</code>
        </div>
        <Button variant="ghost" size="sm" isDisabled={busy} onPress={() => setAsking(true)}>{t("copies.discard")}</Button>
        <Button variant="primary" size="sm" isDisabled={busy} onPress={() => run(() => engine.panels.joinWorktree(chatId, copy.agentId))}>{t("copies.merge")}</Button>
      </div>
      {error ? <p className="chat-tone-danger" role="alert">{error}</p> : null}
      <ConfirmDialog
        title={t("copies.discardTitle", { agent: copy.name })}
        body={t("copies.discardBody")}
        action={t("copies.discard")}
        cancel={t("common.cancel")}
        isOpen={asking}
        onCancel={() => setAsking(false)}
        onConfirm={() => (setAsking(false), run(() => engine.panels.discardWorktree(chatId, copy.agentId)))}
      />
    </div>
  )
}

export function Copies({ chatId, copies }: { chatId: string; copies: ReadonlyArray<Copy> }) {
  if (copies.length === 0) return null
  return (
    <div className="chat-copies">
      {copies.map((copy) => <CopyRow key={copy.agentId} chatId={chatId} copy={copy} />)}
    </div>
  )
}
