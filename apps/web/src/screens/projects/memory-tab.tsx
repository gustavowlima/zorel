// A project's memory: what the agents kept for this project's chats (scope `project:<id>`), newest first; the Memory screen edits it.
import { Button, EmptyState } from "@zorel/ui"
import { Brain } from "lucide-react"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import type { Project } from "./types"

export function MemoryTab({ project }: { project: Project }) {
  const { state, reload } = useResource(() => engine.chats.memories(), ["memories"])
  if (state.kind === "loading") return <p className="zr-projects-muted">{m("memoryLoading")}</p>
  if (state.kind === "failed") return <div className="zr-card zr-projects-failed" role="alert"><span>{m("memoryFailed")}</span><Button variant="secondary" onPress={reload}>{m("retry")}</Button></div>
  const facts = state.data.filter((f) => f.scope === `project:${project.id}` && f.state === "active" && f.kind === "fact")
  return (
    <div className="zr-projects-body">
      <section className="zr-projects-block">
        <h2 className="zr-projects-heading">{m("memoryHead")}</h2>
        <p className="zr-projects-muted">{m("memoryHint")}</p>
        {facts.length === 0 ? (
          <EmptyState scene="memory" title={m("memoryEmpty")} />
        ) : (
          <div className="zr-card zr-projects-rows">
            {facts.map((f) => (
              <div key={f.id} className="zr-projects-chat">
                <Brain size={16} aria-hidden className="zr-projects-muted" />
                <span className="zr-projects-grow">{f.text}</span>
              </div>
            ))}
          </div>
        )}
        <Link to="/memory" className="zr-button zr-button-link zr-size-sm">{m("memoryOpen")}</Link>
      </section>
    </div>
  )
}
