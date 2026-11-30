// Build with AI: the direct chat with Zorel, the built-in teammate (it persists: each visit opens the same one), on the best
// model at hand while the person hasn't picked Zorel's. Above it: where the new agents live (every project, or one:
// picking one starts the conversation over in it) and "Build it myself" (the blank form). No model, or the engine
// failing, says so with two ways out: Open Providers and Try again. The conversation itself is the chat screen's, in its
// Builder mode: this page asks the engine for it and opens it.
import { t } from "@zorel/i18n"
import { AgentFace, Button, Select, Spinner } from "@zorel/ui"
import { Pencil } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { useNavigate, useSearchParams } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { newAgentPath, builderPath } from "./new-agent-menu.tsx"
import { builderModel } from "./rules.ts"

type Phase = "starting" | "no-model" | "failed"

export function Builder() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const project = params.get("project")
  const projects = useResource(() => engine.agents.projects(), ["projects"])
  const [phase, setPhase] = useState<Phase>("starting")

  const start = useCallback(() => {
    setPhase("starting")
    let cancelled = false
    engine.agents.models().then(
      async (models) => {
        const model = builderModel(models)
        if (!model) return !cancelled && setPhase("no-model")
        try {
          const chat = await engine.agents.builder(project, model)
          // The chat is the conversation with Zorel; this page leaves it there (replacing itself, so Back goes to the list).
          if (!cancelled) navigate(`/chat/${chat.id}`, { replace: true })
        } catch {
          if (!cancelled) setPhase("failed")
        }
      },
      () => !cancelled && setPhase("failed")
    )
    return () => { cancelled = true }
  }, [project, navigate])
  useEffect(() => start(), [start])

  const list = projects.state.kind === "ready" ? projects.state.data : []
  return (
    <div className="ag-page" style={{ height: "100%" }}>
      <div className="ag-head">
        <Select
          label={t("home.project")}
          value={project ?? ""}
          onChange={(id) => navigate(builderPath(id === "" ? null : id), { replace: true })}
          options={[{ id: "", label: t("builder.everyProject") }, ...list.map((p) => ({ id: p.id, label: p.name }))]}
        />
        <span style={{ flex: 1 }} />
        <Button variant="ghost" size="sm" onPress={() => navigate(newAgentPath(project))}><Pencil size={14} aria-hidden />{t("builder.manual")}</Button>
      </div>
      {phase === "starting" ? (
        <div className="ag-center"><Spinner label={t("builder.conversation")} /></div>
      ) : (
        <div className="ag-center" role="alert">
          <AgentFace color="lavender" size={64} />
          <strong>{t(phase === "no-model" ? "builder.noModelTitle" : "builder.failedTitle")}</strong>
          <p>{t(phase === "no-model" ? "builder.noModel" : "builder.failed")}</p>
          <div className="ag-actions">
            <Button variant="primary" size="sm" onPress={() => navigate("/settings")}>{t("builder.openProviders")}</Button>
            <Button size="sm" onPress={start}>{t("common.retry")}</Button>
          </div>
        </div>
      )}
    </div>
  )
}
