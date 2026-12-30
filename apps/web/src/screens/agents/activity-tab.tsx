// Agent page › Activity: first what the agent is working on and every session it ran (work-sections.tsx), then every saved version of the profile, newest first, what each one changed (the fields by name, or
// "No visible change"; the first one is "Created"), and any older one restorable (restoring is itself a new version).
// Hidden until there are two versions, as the web's. Below it, the agent's routines: one row each (Run now, on or off, its
// chat) and New routine, which starts one with this agent fixed.
import { formatAge, formatTime, t } from "@zorel/i18n"
import { Button, Dialog, EmptyState, Section, Switch, buttonStyles } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useState } from "react"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { changedFields, VERSION_FIELDS } from "./rules"
import type { Agent, AgentVersion, Routine } from "./types"
import { List, Row } from "./rows"
import { Actions, ErrorText, Hint, MONO, Tag, refusal } from "./ui"
import type { ChatStatus } from "./data"
import { WorkSections } from "./work-sections"
import { scheduleWords } from "../routines/flow/kinds"
import { Loaded } from "../../components/loaded"

/** What a version changed, in words: the fields by name, "Created" for the first, "No visible change" for none. */
function versionWhat(versions: readonly AgentVersion[], i: number): string {
  const before = versions[i + 1]
  if (!before) return t("agent.created")
  const fields = changedFields(versions[i]!.profile as Record<string, unknown>, before.profile as Record<string, unknown>, VERSION_FIELDS)
  return fields.length === 0 ? t("agent.noFieldChange") : fields.map((f) => t(`agent.field.${f}`)).join(", ")
}

export function ActivityTab({ agent, statuses, onRestored, names }: { agent: Agent; statuses: readonly ChatStatus[]; onRestored: () => void; names: (id: string) => string }) {
  const versions = useResource(() => engine.agents.versions(agent.id), ["agents"])
  const routines = useResource(() => engine.agents.routines(), ["routines"])
  const [restoring, setRestoring] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const now = Date.now()
  const mine = routines.state.kind === "ready" ? routines.state.data.filter((r) => r.agentId === agent.id) : []

  const restore = (n: number) =>
    engine.agents.restore(agent.id, n).then(() => { versions.reload(); onRestored() }, (e: unknown) => setError(refusal(e, t("agent.saveFailed"))))
  const run = (r: Routine) => {
    setError(null)
    engine.agents.runRoutine(r.id).then(() => routines.reload(), () => setError(t("routines.runFailed")))
  }
  const toggle = (r: Routine, on: boolean) => engine.agents.setRoutineEnabled(r.id, on).catch((e: unknown) => setError(refusal(e, t("routines.runFailed"))))

  return (
    <>
      <WorkSections agent={agent} statuses={statuses} />
      <Loaded resource={versions.state} reload={versions.reload}>
        {(list) =>
          list.length < 2 ? null : (
            <Section title={t("agent.history")}>
              <List>
                {list.map((v, i) => (
                  <List.Item key={v.id}>
                    <Row>
                      <span className="inline-flex size-7 flex-none items-center justify-center rounded-full bg-control text-small font-medium text-fg-muted">{v.n}</span>
                      <Row.Text>
                        <Row.Name>{versionWhat(list, i)}</Row.Name>
                        <Row.Line>{`${v.by === "you" ? t("agent.byYou") : names(v.by)} · ${formatAge(v.at, now)}`}</Row.Line>
                      </Row.Text>
                      {i === 0 ? <Tag>{t("agent.current")}</Tag> : <Button variant="ghost" size="sm" onPress={() => setRestoring(v.n)}>{t("agent.restore")}</Button>}
                    </Row>
                  </List.Item>
                ))}
              </List>
            </Section>
          )
        }
      </Loaded>
      <Section
        title={t("agent.routinesOf", { name: agent.name }) + (mine.length ? ` (${mine.length})` : "")}
        action={<Link to={`/routines?agent=${agent.id}`} className={buttonStyles({ variant: "ghost", size: "sm" })}><Plus size={16} aria-hidden />{t("routines.new")}</Link>}
      >
        {mine.length === 0 ? (
          <EmptyState compact scene="agenda" title={t("routines.none")} />
        ) : (
          <List>
            {mine.map((r) => (
              <List.Item key={r.id}>
                <Row className="flex-wrap py-3">
                  <Row.Text className="basis-52">
                    <Row.Name>{r.name}</Row.Name>
                    <Row.Line>{[r.cron ? (scheduleWords(r.cron) ?? r.cron) : t("routines.onDemand"), r.nextRunAt ? formatTime(r.nextRunAt, now) : null, r.lastRunAt ? t(`routines.last.${r.lastStatus ?? "started"}`, { age: formatAge(r.lastRunAt, now) }) : null].filter(Boolean).join(" · ")}</Row.Line>
                    {r.token && <span className={MONO}>POST /api/hooks/{r.token}</span>}
                  </Row.Text>
                  <Row.Tail className="max-w-full flex-wrap [&>.zr-switch]:min-w-0">
                    <Link to={`/chat/${r.chatId}`} className={buttonStyles({ variant: "ghost", size: "sm" })}>{t("routines.openChat")}</Link>
                    <Button size="sm" onPress={() => run(r)}>{t("routines.runNow")}</Button>
                    <Switch isSelected={r.enabled} onChange={(on) => void toggle(r, on)}>{t("routines.enabled", { name: r.name })}</Switch>
                  </Row.Tail>
                </Row>
              </List.Item>
            ))}
          </List>
        )}
        {error && <ErrorText role="alert">{error}</ErrorText>}
      </Section>
      {restoring !== null && (
        <Dialog title={t("agent.restoreTitle", { n: restoring })} isOpen onClose={() => setRestoring(null)} size="md">
          <Hint>{t("agent.restoreBody")}</Hint>
          <Actions>
            <Button onPress={() => setRestoring(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" onPress={() => { const n = restoring; setRestoring(null); void restore(n) }}>{t("agent.restore")}</Button>
          </Actions>
        </Dialog>
      )}
    </>
  )
}
