// A project's memory: what the agents kept for this project's chats (scope `project:<id>`), newest first; the Memory screen edits it.
import { Button, EmptyState, buttonStyles } from "@zorel/ui"
import { Brain } from "@zorel/icons"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Block, Body, Failed, Muted, Row, Rows } from "./parts"
import type { Project } from "./types"

export function MemoryTab({ project }: { project: Project }) {
  const { state, reload } = useResource(() => engine.chats.memories(), ["memories"])
  if (state.kind === "loading") return <Muted>{m("memoryLoading")}</Muted>
  if (state.kind === "failed") return <Failed><span>{m("memoryFailed")}</span><Button variant="secondary" onPress={reload}>{m("retry")}</Button></Failed>
  const facts = state.data.filter((f) => f.scope === `project:${project.id}` && f.state === "active" && f.kind === "fact")
  return (
    <Body>
      <Block title={m("memoryHead")}>
        <Muted>{m("memoryHint")}</Muted>
        {facts.length === 0 ? (
          <EmptyState scene="memory" title={m("memoryEmpty")} />
        ) : (
          <Rows>
            {facts.map((f) => (
              <Row key={f.id}>
                <Brain size={16} aria-hidden className="text-fg-muted" />
                <span className="min-w-0 flex-1">{f.text}</span>
              </Row>
            ))}
          </Rows>
        )}
        <Link to="/memory" className={buttonStyles({ variant: "link", size: "sm" })}>{m("memoryOpen")}</Link>
      </Block>
    </Body>
  )
}
