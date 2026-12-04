// Agent page › Tools and access: what the agent may reach and how (the web app's permissions.tsx): its files and commands
// level, the web, its own browser, its own computer, each connector in reach (the global ones and its project's), and what
// was allowed for good (each removable). Edits the draft that the page's Save sends. Destructive tools always ask.
import { t } from "@zorel/i18n"
import { EmptyState, IconButton, Section, Segmented } from "@zorel/ui"
import { Link } from "react-router"
import { Plug, X } from "lucide-react"
import { engine } from "../../engine"
import { useResource } from "../../state/resource"
import "../settings/settings.css"
import { ComputerApps } from "../settings/computer-apps.tsx"
import { OwnComputer } from "../settings/computer.tsx"
import { accessGranted, type Draft, POWERS } from "./rules.ts"
import type { Access, AgentPermissions } from "./types.ts"

type Grant = "none" | "read" | "write"
import { Loaded } from "../../components/loaded"
import { LogoTile } from "../../components/logo-tile"

/** The three levels of files and commands, in the order the control shows them. */
const ACCESS: ReadonlyArray<{ id: Access; level: "read" | "write" | "full" }> = [
  { id: "ask", level: "read" },
  { id: "workspace", level: "write" },
  { id: "full", level: "full" }
]

export function AccessTab({ draft, setDraft, home, agentId }: { draft: Draft; setDraft: (next: Draft) => void; home: string | null; agentId?: string | null }) {
  const connectors = useResource(() => engine.agents.connectors())
  const p = draft.permissions
  const setPerm = (patch: Partial<AgentPermissions>) => setDraft({ ...draft, permissions: { ...p, ...patch } })
  const levelName = (level: "none" | "read" | "write" | "full" | "use") => t(`agent.perm.level.${level}`)
  const level = ACCESS.find((a) => a.id === draft.access)?.level ?? "write"
  const computer = p.computer ?? "none"
  const row = (key: string, title: string, hint: string, control: React.ReactNode, warn = false, lead?: React.ReactNode) => (
    <div key={key} className={`ag-setting${warn ? " ag-lit" : ""}`}>
      {lead}
      <div className="ag-setting-text"><span className="ag-setting-title">{title}</span><span className="ag-setting-hint">{hint}</span></div>
      {control}
    </div>
  )
  const flag = (key: "web" | "browser", on: string) => (
    <Segmented label={key === "web" ? t("agent.perm.web") : t("agent.perm.browser")} value={p[key] ? "on" : "off"} options={[{ id: "off", label: levelName("none") }, { id: "on", label: on }]} onChange={(v) => setPerm({ [key]: v === "on" })} />
  )
  return (
    <div className="ag-page" style={{ padding: 0 }}>
      <Section title={t("agent.perm.accessTitle")} action={<strong className="ag-hint">{t("agent.perm.granted", { n: accessGranted(p), total: POWERS })}</strong>}>
        <div className="ag-settings">
          {row("files", t("agent.perm.files"), t(`agent.perm.filesHint.${level}`), <Segmented label={t("agent.perm.files")} value={draft.access} options={ACCESS.map((a) => ({ id: a.id, label: levelName(a.level) }))} onChange={(access) => setDraft({ ...draft, access: access as Access })} />, draft.access === "full")}
          {row("web", t("agent.perm.web"), t("agent.perm.webHint"), flag("web", levelName("read")))}
          {row("browser", t("agent.perm.browser"), t("agent.perm.browserHint"), flag("browser", levelName("use")))}
        </div>
        <div className="ag-settings"><OwnComputer agentId={agentId ?? null} own={computer} lent={p.lent ?? []} onChange={({ own, lent }) => setPerm({ computer: own, lent })} /></div>
      </Section>
      <ComputerApps apps={p.apps ?? []} onChange={(apps) => setPerm({ apps })} />
      <Section title={t("agent.perm.always")}>
        <div className="ag-settings">
          <div className="ag-setting ag-setting-stack">
            {p.always.length > 0 && (
              <div className="ag-chips">
                {p.always.map((key) => {
                  const label = alwaysLabel(key, connectors.state.kind === "ready" ? connectors.state.data : [])
                  return (
                    <span key={key} className="ag-chip">
                      {label}
                      <IconButton icon={X} label={t("agent.perm.removeAlways", { name: label })} onPress={() => setPerm({ always: p.always.filter((k) => k !== key) })} />
                    </span>
                  )
                })}
              </div>
            )}
            <span className="ag-hint">{t("agent.perm.guardCard")}</span>
          </div>
        </div>
      </Section>
      <Section title={t("agent.perm.connectorsTitle")} note={t("agent.perm.toolsHint")} action={<Link to="/settings" className="zr-button zr-button-ghost zr-size-sm">{t("agent.perm.openSettings")}</Link>}>
        <Loaded resource={connectors.state} reload={connectors.reload}>
          {(all) => {
            const inReach = all.filter((s) => s.projectId === null || s.projectId === home)
            if (inReach.length === 0) return <EmptyState icon={Plug} title={t("agent.perm.noConnectorsHint")} />
            return (
              <div className="ag-settings">
                {inReach.map((s) => {
                  const readOnly = s.mode === "read"
                  const levels = readOnly ? (["none", "read"] as const) : (["none", "read", "write"] as const)
                  const given = p.grants[s.id] ?? "read"
                  const value = readOnly && given === "write" ? "read" : given
                  return row(s.id, s.name, s.enabled ? t("agent.perm.connectorHint") : t("agent.perm.off"), (
                    <Segmented label={s.name} value={value} options={levels.map((l) => ({ id: l, label: levelName(l) }))} onChange={(grant) => setPerm({ grants: { ...p.grants, [s.id]: grant as Grant } })} />
                  ), false, <LogoTile kind="connectors" name={s.name} ids={[s.id]} className="ag-conn-mark" />)
                })}
              </div>
            )
          }}
        </Loaded>
      </Section>
    </div>
  )
}

/** What an allowed-for-good call is called: the browser, or "<connector> · <tool>". */
function alwaysLabel(key: string, servers: ReadonlyArray<{ id: string; name: string }>): string {
  if (key === "browser") return t("agent.perm.alwaysBrowser")
  const at = key.indexOf(":")
  if (at < 0) return key
  const id = key.slice(0, at)
  return `${servers.find((s) => s.id === id)?.name ?? id} · ${key.slice(at + 1)}`
}
