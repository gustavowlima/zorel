import { m } from "./messages"
// Agent page › Tools and access: when it asks before editing or running a command, web search, its browser, its isolated
// Linux, each connector in reach (the global ones and its project's), and what was allowed for good (each removable). Edits the draft that the page's Save sends. Destructive tools always ask.
import { t } from "@zorel/i18n"
import { EmptyRow, IconButton, Section, Segmented, SettingRow, SettingsCard, Switch, buttonStyles } from "@zorel/ui"
import { Link } from "react-router"
import { Setting } from "./setting"
import { Chip, Chips } from "./ui"
import { Close } from "@zorel/icons"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import { ComputerApps } from "../settings/computer-apps"
import { OwnComputer } from "../settings/computer"
import { shell } from "../settings/shell"
import type { Draft } from "./rules"
import type { Access, AgentPermissions } from "./types"

type Grant = "none" | "read" | "write"
import { Loaded } from "../../components/loaded"
import { LogoTile } from "../../components/logo-tile"

/** A connector's logo tile, at the start of its row. */
const CONN_MARK = "inline-flex size-8 flex-none items-center justify-center rounded-item bg-control font-semibold text-fg-secondary"

/** When it asks, from always to never, each with the hint that says what that means. */
const ASKS = { ask: "read", workspace: "write", full: "full" } as const

export function AccessTab({ draft, setDraft, homes, agentId }: { draft: Draft; setDraft: (next: Draft) => void; homes: readonly string[]; agentId?: string | null }) {
  const connectors = useResource(() => engine.agents.connectors())
  const p = draft.permissions
  const setPerm = (patch: Partial<AgentPermissions>) => setDraft({ ...draft, permissions: { ...p, ...patch } })
  const levelName = (level: "none" | "read" | "write") => t(`agent.perm.level.${level}`)
  // Where it works, in words: a browser's "this computer" would be the person's own.
  const onServer = useResource(() => shell.isTeamServer()).state
  const remote = onServer.kind === "ready" && onServer.data
  const place = t(remote ? "agent.perm.place.server" : "agent.perm.place.here")
  const row = (key: string, title: string, hint: string, control: React.ReactNode, warn = false, lead?: React.ReactNode) => (
    <SettingRow key={key} lead={lead} title={title} hint={hint} tone={warn ? "warning" : undefined} control={control} />
  )
  const flag = (key: "web" | "browser") => row(key, t(`agent.perm.${key}`), t(`agent.perm.${key}Hint`), <Switch aria-label={t(`agent.perm.${key}`)} isSelected={p[key]} onChange={(on) => setPerm({ [key]: on })}>{""}</Switch>)
  return (
    <>
      <Section title={t("agent.perm.accessTitle")}>
        <SettingsCard>
          {row("access", t("access.title"), t(`agent.perm.filesHint.${ASKS[draft.access]}`, { place }), <Segmented label={t("access.title")} value={draft.access} options={(Object.keys(ASKS) as Access[]).map((id) => ({ id, label: t(`agent.perm.asks.${id}`) }))} onChange={(access) => setDraft({ ...draft, access: access as Access })} />, draft.access === "full")}
          {flag("web")}
          {flag("browser")}
          <OwnComputer agentId={agentId ?? null} own={p.computer === "container"} lent={p.lent ?? []} remote={remote} onChange={({ own, lent }) => setPerm({ computer: own ? "container" : "none", lent })} />
        </SettingsCard>
      </Section>
      <ComputerApps apps={p.apps ?? []} onChange={(apps) => setPerm({ apps })} />
      <Section title={t("agent.perm.always")} note={t("agent.perm.guardCard")}>
        {p.always.length === 0 ? <EmptyRow title={m("alwaysNone")} /> : (
          <SettingsCard>
            <Setting stack>
              <Chips>
                {p.always.map((key) => {
                  const label = alwaysLabel(key, connectors.state.kind === "ready" ? connectors.state.data : [])
                  return (
                    <Chip key={key}>
                      {label}
                      <IconButton icon={Close} label={t("agent.perm.removeAlways", { name: label })} onPress={() => setPerm({ always: p.always.filter((k) => k !== key) })} />
                    </Chip>
                  )
                })}
              </Chips>
            </Setting>
          </SettingsCard>
        )}
      </Section>
      <Section title={t("agent.perm.connectorsTitle")} note={t("agent.perm.toolsHint")} action={<Link to="/settings" className={buttonStyles({ variant: "ghost", size: "sm" })}>{t("agent.perm.openSettings")}</Link>}>
        <Loaded resource={connectors.state} reload={connectors.reload}>
          {(all) => {
            const inReach = all.filter((s) => s.projectId === null || homes.includes(s.projectId))
            if (inReach.length === 0) return <EmptyRow title={t("agent.perm.noConnectorsHint")} />
            return (
              <SettingsCard>
                {inReach.map((s) => {
                  const readOnly = s.mode === "read"
                  const levels = readOnly ? (["none", "read"] as const) : (["none", "read", "write"] as const)
                  const given = p.grants[s.id] ?? "none"
                  const value = readOnly && given === "write" ? "read" : given
                  return row(s.id, s.name, s.enabled ? t("agent.perm.connectorHint") : t("agent.perm.off"), (
                    <Segmented label={s.name} value={value} options={levels.map((l) => ({ id: l, label: levelName(l) }))} onChange={(grant) => setPerm({ grants: { ...p.grants, [s.id]: grant as Grant } })} />
                  ), false, <LogoTile kind="connectors" name={s.name} ids={[s.id]} className={CONN_MARK} />)
                })}
              </SettingsCard>
            )
          }}
        </Loaded>
      </Section>
    </>
  )
}

/** What an allowed-for-good call is called: the browser, or "<connector> · <tool>". */
function alwaysLabel(key: string, servers: ReadonlyArray<{ id: string; name: string }>): string {
  if (key === "browser") return t("agent.perm.alwaysBrowser")
  if (key.startsWith("vault:")) return t("vault.always")
  const at = key.indexOf(":")
  if (at < 0) return key
  const id = key.slice(0, at)
  return `${servers.find((s) => s.id === id)?.name ?? id} · ${key.slice(at + 1)}`
}
