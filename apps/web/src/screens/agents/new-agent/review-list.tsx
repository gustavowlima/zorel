import { t } from "@zorel/i18n"
import { AgentFace, Button, Field, IconButton, Switch } from "@zorel/ui"
import { Pencil, Plus, Trash } from "@zorel/icons"
import { TEAM_MAX } from "../rules"
import { Body, Foot } from "./parts"
import type { Fields, TemplateView } from "./rules"

export interface Candidate {
  id: number
  fields: Fields
  color: string
  selected: boolean
  addToPlace: boolean
  view?: TemplateView
  reason?: string
  createdId?: string
  notPlaced?: boolean
}

export function ReviewList({ items, busy, place, project, teamName, onTeamName, onChange, onEdit, onAdd, onSubmit, error, connectorNames = {} }: {
  items: Candidate[]
  project: string | undefined
  teamName: string | null
  onTeamName: (value: string | null) => void
  busy: boolean
  place: string | undefined
  onChange: (items: Candidate[]) => void
  onEdit: (item: Candidate) => void
  onAdd: () => void
  onSubmit: () => void
  error: string | null
  connectorNames?: Readonly<Record<string, string>>
}) {
  const count = items.filter((item) => item.selected && !item.createdId).length
  const selected = items.filter((item) => item.selected).length
  const asTeam = selected > 1 && teamName !== null
  const done = !count && items.some((item) => item.createdId) && !asTeam
  return (
    <>
      <Body className="gap-3 border-t border-border">
        {items.map((item) => {
          const { fields, id, createdId } = item
          const name = fields.name.trim()
          const tools = [fields.web && t("newAgent.form.web"), fields.browser && t("newAgent.form.browser")].filter(Boolean)
          const grants = Object.entries(fields.grants ?? {}).filter(([, level]) => level !== "none")
          return (
            <article key={id} className="na-candidate flex flex-none items-start gap-3 rounded-card border border-border p-4 max-[520px]:flex-wrap" data-picked={item.selected && !createdId || undefined}>
              {!createdId && (
                <input type="checkbox" className="mt-2 size-4 shrink-0 cursor-default accent-accent" aria-label={t("newAgent.flow.pick", { name })} checked={item.selected} disabled={busy}
                  onChange={() => onChange(items.map((row) => row.id === id ? { ...row, selected: !row.selected } : row))} />
              )}
              <AgentFace name={name} color={item.color} size={36} />
              <div className="flex min-w-0 flex-1 flex-col gap-1 [overflow-wrap:anywhere]">
                <h3 className="m-0 text-body font-semibold">{name}{fields.title && <span className="font-normal text-fg-secondary"> · {fields.title}</span>}</h3>
                <p className="m-0 line-clamp-3 text-body-sm text-fg-secondary">{fields.description || item.reason || fields.instructions}</p>
                <span className="text-small text-fg-muted">
                  {[t(fields.access === "ask" ? "newAgent.askLabel" : "newAgent.workspaceLabel"), ...tools, place && item.addToPlace && place].filter(Boolean).join(" · ")}
                </span>
                {!!grants.length && <span className="text-small text-fg-muted">{t("newAgent.flow.grantHint")} {grants.map(([id, level]) => `${connectorNames[id] ?? id}: ${t(`agent.perm.level.${level}`)}`).join(" · ")}</span>}
              </div>
              {createdId ? (
                <span className="text-small text-fg-secondary">{item.notPlaced ? t("newAgent.flow.notPlaced", { place: place ?? "" }) : t("newAgent.flow.done")}</span>
              ) : (
                <div className="flex items-center gap-1 max-[520px]:w-full max-[520px]:justify-end">
                  <Button size="sm" variant="secondary" isDisabled={busy} onPress={() => onEdit(item)}><Pencil size={16} aria-hidden />{t("newAgent.flow.modify")}</Button>
                  <IconButton icon={Trash} label={t("newAgent.flow.remove", { name })} isDisabled={busy} onPress={() => onChange(items.filter((row) => row.id !== id))} />
                </div>
              )}
            </article>
          )
        })}
        {selected > 1 && (!done || asTeam) && (
          <section className="flex flex-none flex-col gap-3 border-t border-border pt-4">
            <Switch isSelected={asTeam} isDisabled={busy} onChange={(on) => onTeamName(on ? "" : null)}>{t("newAgent.flow.team")}</Switch>
            {asTeam && (
              <>
                <Field label={t("teams.name")} value={teamName} onChange={onTeamName} isDisabled={busy} description={t("newAgent.flow.teamHint")} />
                <span className="text-small text-fg-muted">{t("teams.scope")} · {project ?? t("teams.global")}</span>
                {selected > TEAM_MAX && <span role="alert">{t("newAgent.flow.limit", { n: TEAM_MAX })}</span>}
              </>
            )}
          </section>
        )}
      </Body>
      <Foot className="max-[400px]:[&_.zr-button]:flex-1">
        {error && <span className="w-full text-small text-danger" role="alert">{error}</span>}
        <Button variant="ghost" isDisabled={busy} onPress={onAdd}><Plus size={16} aria-hidden />{t("newAgent.flow.add")}</Button>
        <Foot.Spacer />
        {!selected && !done && <span className="text-small text-fg-muted max-[640px]:order-first max-[640px]:w-full">{t("newAgent.flow.choose")}</span>}
        <Button variant="primary" isDisabled={busy || !selected || (asTeam && (!teamName.trim() || selected > TEAM_MAX))} onPress={onSubmit}>
          {busy ? t("newAgent.creating") : asTeam ? t("newAgent.flow.makeTeam") : done ? t("newAgent.flow.finish") : t("newAgent.flow.createCount", { count })}
        </Button>
      </Foot>
    </>
  )
}
