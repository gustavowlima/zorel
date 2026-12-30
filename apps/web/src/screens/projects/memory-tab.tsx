// A project's memory: what the agents kept for this project's chats (scope `project:<id>`), newest first; the Memory screen edits it.
import { Button, ListGroup, SettingRow, SettingsCard, buttonStyles, EmptyRow } from "@zorel/ui"
import { Brain } from "@zorel/icons"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { FLUSH, Failed, Muted } from "./parts"
import type { Project } from "./types"

export function MemoryTab({ project }: { project: Project }) {
  const { state, reload } = useResource(() => engine.chats.memories(), ["memories"])
  if (state.kind === "loading") return <Muted>{m("memoryLoading")}</Muted>
  if (state.kind === "failed") return <Failed><span>{m("memoryFailed")}</span><Button variant="secondary" onPress={reload}>{m("retry")}</Button></Failed>
  const facts = state.data.filter((f) => f.scope === `project:${project.id}` && f.state === "active" && f.kind === "fact")
  return (
      <ListGroup title={m("memoryHead")} count={facts.length} note={m("memoryHint")} action={<Link to="/memory" className={buttonStyles({ variant: "ghost", size: "sm" })}>{m("memoryOpen")}</Link>}>
        {facts.length === 0 ? (
          <EmptyRow className={FLUSH} title={m("memoryEmpty")} />
        ) : (
          <SettingsCard className={FLUSH}>
            {facts.map((f) => <SettingRow key={f.id} lead={<Brain size={16} aria-hidden />} title={f.text} />)}
          </SettingsCard>
        )}
      </ListGroup>
  )
}
