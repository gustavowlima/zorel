// An agent's file (parity 7.3 and 7.4): the profile without the account, as rules.ts writes and reads it. Export is an
// item of an agent's ⋯ (the list row and the page); Import is an item of "New agent" and creates the agent in the project
// it started from, then opens it. A file that doesn't work says why; the engine's words are shown when it refuses.
import { t } from "@zorel/i18n"
import { Button, Dialog } from "@zorel/ui"
import { useRef, useState } from "react"
import { useNavigate } from "react-router"
import { engine } from "../../engine"
import { placeInProject } from "./data.ts"
import { exportAgentFile, fileSlug, importAgentFile } from "./rules.ts"
import type { Agent } from "./types.ts"
import { refusal } from "./ui.tsx"

/** A file bigger than this is not an agent's: the cap keeps a wrong pick from being read whole. */
const MAX_BYTES = 1 << 20

/** Saves the agent's file as "<name>.agent.json". */
// HACK: a download through an anchor. The Tauri webview has no save dialog without the dialog plugin; the shell slice
// should route this through it (the file name and text are final).
export function exportAgent(agent: Agent): void {
  const text = `${JSON.stringify(exportAgentFile(agent), null, 2)}\n`
  const link = document.createElement("a")
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }))
  link.download = `${fileSlug(agent.name)}.agent.json`
  link.click()
  URL.revokeObjectURL(link.href)
}

/** Import from file: a hidden file input and the notice a refused file gets. `open()` asks for the file. */
export function useAgentImport(projectId: string | null) {
  const navigate = useNavigate()
  const input = useRef<HTMLInputElement>(null)
  const [notice, setNotice] = useState<{ title: string; reason?: string } | null>(null)
  const failed = (reason?: string) => setNotice({ title: t("agent.importFailed"), reason })

  const read = async (file: File) => {
    if (file.size > MAX_BYTES) return failed()
    const result = importAgentFile(await file.text().catch(() => ""))
    if (!result.ok) return failed(result.refusal === "not-an-agent" ? t("agent.importNotAgent") : undefined)
    try {
      const made = await engine.agents.create(result.payload)
      if (projectId) await placeInProject(projectId, made.id) // imported from a project's page: it works there
      navigate(`/agents/${made.id}`)
    } catch (error) {
      failed(refusal(error, ""))
    }
  }

  const element = (
    <>
      <input ref={input} type="file" accept=".json,application/json" hidden aria-hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void read(f) }} />
      <Dialog title={notice?.title ?? ""} isOpen={notice !== null} onClose={() => setNotice(null)}>
        {notice?.reason && <p className="ag-hint">{notice.reason}</p>}
        <div className="ag-actions"><Button onPress={() => setNotice(null)}>{t("common.close")}</Button></div>
      </Dialog>
    </>
  )
  return { open: () => input.current?.click(), element }
}
