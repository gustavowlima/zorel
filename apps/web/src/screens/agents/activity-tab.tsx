// Agent page › Activity: first what the agent is working on and every session it ran (work-sections.tsx), then every saved version of the profile, newest first, what each one changed (the fields by name, or
// "No visible change"; the first one is "Created"), and any older one restorable (restoring is itself a new version).
// Hidden until there are two versions, as the web's. Below it, the agent's routines: one row each (Run now, on or off, its
// chat) and New routine, which starts one with this agent fixed.
import { formatAge, formatTime, t } from "@zorel/i18n"
import { Button, Dialog, EmptyState, Section, Switch } from "@zorel/ui"
import { Plus } from "lucide-react"
import { useState } from "react"
import { Link } from "react-router"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { changedFields, VERSION_FIELDS } from "./rules.ts"
import type { Agent, AgentVersion, Routine } from "./types.ts"
import { refusal } from "./ui.tsx"
import type { ChatStatus } from "./data.ts"
import { WorkSections } from "./work-sections.tsx"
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
    <div className="ag-page" style={{ padding: 0 }}>
      <WorkSections agent={agent} statuses={statuses} />
      <Loaded resource={versions.state} reload={versions.reload}>
        {(list) =>
          list.length < 2 ? null : (
            <Section title={t("agent.history")} note={t("agent.historyNote")}>
              <ul className="ag-list">
                {list.map((v, i) => (
                  <li key={v.id} className="ag-row">
                    <span className={`ag-version-n${i === 0 ? " ag-version-n-current" : ""}`}>{v.n}</span>
                    <span className="ag-row-text">
                      <span className="ag-row-name">{versionWhat(list, i)}</span>
                      <span className="ag-row-line">{`${v.by === "you" ? t("agent.byYou") : names(v.by)} · ${formatAge(v.at, now)}`}</span>
                    </span>
                    {i === 0 ? <span className="ag-tag">{t("agent.current")}</span> : <Button variant="ghost" size="sm" onPress={() => setRestoring(v.n)}>{t("agent.restore")}</Button>}
                  </li>
                ))}
              </ul>
            </Section>
          )
        }
      </Loaded>
      <Section
        title={t("agent.routinesOf", { name: agent.name })}
        {...(mine.length > 0 ? { note: String(mine.length) } : {})}
        action={<Link to={`/routines?agent=${agent.id}`} className="zr-button zr-button-ghost zr-size-sm"><Plus size={14} aria-hidden />{t("routines.new")}</Link>}
      >
        {mine.length === 0 ? (
          <EmptyState compact scene="agenda" title={t("routines.none")} />
        ) : (
          <ul className="ag-list">
            {mine.map((r) => (
              <li key={r.id}>
                <div className="ag-row">
                  <span className="ag-row-text">
                    <span className="ag-row-name">{r.name}</span>
                    <span className="ag-row-line">{[r.cron ?? t("routines.onDemand"), r.nextRunAt ? formatTime(r.nextRunAt, now) : null, r.lastRunAt ? t(`routines.last.${r.lastStatus ?? "started"}`) : null].filter(Boolean).join(" · ")}</span>
                    {r.token && <span className="ag-mono">POST /api/hooks/{r.token}</span>}
                  </span>
                  <div className="ag-row-tail">
                    <Link to={`/chat/${r.chatId}`} className="zr-button zr-button-ghost zr-size-sm">{t("routines.openChat")}</Link>
                    <Button size="sm" onPress={() => run(r)}>{t("routines.runNow")}</Button>
                    <Switch isSelected={r.enabled} onChange={(on) => void toggle(r, on)}>{t("routines.enabled", { name: r.name })}</Switch>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="ag-error" role="alert">{error}</p>}
      </Section>
      {restoring !== null && (
        <Dialog title={t("agent.restoreTitle", { n: restoring })} isOpen onClose={() => setRestoring(null)} width={480}>
          <p className="ag-hint">{t("agent.restoreBody")}</p>
          <div className="ag-actions">
            <Button onPress={() => setRestoring(null)}>{t("common.cancel")}</Button>
            <Button variant="primary" onPress={() => { const n = restoring; setRestoring(null); void restore(n) }}>{t("agent.restore")}</Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
