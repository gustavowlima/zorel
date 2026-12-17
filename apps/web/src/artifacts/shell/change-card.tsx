// "2 mudanças do agente · Desfazer tudo": what the agent's latest run changed in the artifact (run-change.ts). Undo restores
// the version the run started from; the server pushes it into the open room, so the editor shows it at once.
import type { ArtifactMeta, ArtifactVersion } from "@zorel/client"
import { Banner } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { m } from "./chat-panel-messages"
import { ShareError } from "./share-parts"
import { runChange } from "./run-change"

export function ChangeCard({ artifact, versions }: { artifact: ArtifactMeta; versions: readonly ArtifactVersion[] }) {
  const [failed, setFailed] = useState(false)
  const change = runChange(versions)
  if (!change) return null
  const undo = () => {
    setFailed(false)
    engine.artifacts.restoreVersion(artifact.id, change.startVersion).catch(() => setFailed(true))
  }
  return (
    <div className="flex-none border-b border-border">
      <Banner action={m("undoAll")} onAction={undo}>{change.count === 1 ? m("changesOne") : m("changes", { count: change.count })}</Banner>
      {failed && <ShareError>{m("undoFailed")}</ShareError>}
    </div>
  )
}
