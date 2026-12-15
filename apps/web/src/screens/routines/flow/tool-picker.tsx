// The connector, then its tools of the kind the place needs, the likeliest chosen; when none can be used, why (the web's
// tool-picker FITS and LIKELY; apps/desktop fields.rs tool_picker).
import { Select } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { useEffect } from "react"
import { Link } from "react-router"
import { Stack } from "../parts"
import { tk } from "../i18n"
import type { CatalogTool, FlowEditorState } from "./use-flow-editor"
import { text, type Node } from "./model"
import { textFieldOf } from "./rules"

/** What a tool must do, and the likeliest names first. */
type Need = "watch" | "message" | "post" | "any"

const fits = (need: Need, tool: CatalogTool): boolean => {
  const kind: Record<Need, boolean> = { any: true, post: tool.cls !== "read" && textFieldOf(tool.inputSchema) !== undefined, watch: tool.cls === "read", message: tool.cls === "read" }
  return tool.state === "usable" && kind[need]
}

const GROUPS: Record<Need, string[][]> = {
  watch: [["list", "search"], ["get"]],
  message: [["message", "chat", "conversation"], ["channel"], ["list", "search"]],
  post: [["send_message", "post_message", "message"], ["comment", "reply"], ["send", "post", "create"]],
  any: [["list", "search"]]
}

/** Lower is likelier: the first group of words its name holds. */
export function rank(need: Need, name: string): number {
  const lower = name.toLowerCase()
  const at = GROUPS[need].findIndex((words) => words.some((w) => lower.includes(w)))
  return at < 0 ? GROUPS[need].length : at
}

const fitting = (need: Need, tools: readonly CatalogTool[]): CatalogTool[] =>
  tools.filter((x) => fits(need, x)).sort((a, b) => rank(need, a.name) - rank(need, b.name) || a.name.localeCompare(b.name))

/** The need of a step that picks a tool. */
export const needOf = (n: Node): Need => (n.kind === "tool" ? "any" : text(n, "on") === "message" ? "message" : "watch")

export function Hint({ children }: { children: React.ReactNode }) {
  return <p className="m-0 text-small text-fg-dim">{children}</p>
}

function Reason({ why, fix }: { why: string; fix?: { label: string; to: string } }) {
  return (
    <Stack>
      <Hint>{why}</Hint>
      {fix && <Link className="hover:text-fg!" to={fix.to}>{fix.label}</Link>}
    </Stack>
  )
}

export function ToolPicker({ ed, n, need, apply }: { ed: FlowEditorState; n: Node; need: Need; apply: (change: (c: Record<string, unknown>) => void) => void }) {
  const server = text(n, "serverId")
  const servers = ed.servers.filter((s) => s.enabled && (s.projectId === null || ed.homes.includes(s.projectId)))
  const catalog = server ? ed.catalogs[server] : undefined
  const { loadCatalog } = ed
  // biome-ignore lint/correctness/useExhaustiveDependencies: ed.agentRow?.id is a deliberate trigger: another agent reads the catalog again
  useEffect(() => { if (server) loadCatalog(server) }, [server, loadCatalog, ed.agentRow?.id])

  // A connector just chosen, its tool not yet: the likeliest one is picked as soon as its tools are read.
  const tool = text(n, "tool")
  useEffect(() => {
    if (catalog?.kind !== "ready" || tool !== "") return
    const best = fitting(need, catalog.tools)[0]
    if (best) apply((c) => { c.tool = best.name })
  }, [catalog, tool, need, apply])

  if (servers.length === 0) return <Reason why={t("flows.picker.noConnectors")} fix={{ label: t("flows.picker.addConnector"), to: "/settings" }} />
  const agentName = ed.agentRow?.name ?? ""
  const connector = (
    <Select
      label={t("flows.picker.connector")}
      options={servers.map((s) => ({ id: s.id, label: s.name }))}
      value={server || null}
      placeholder={t("flows.picker.pickConnector")}
      onChange={(v) => { apply((c) => { c.serverId = v; c.tool = ""; c.args = {} }); ed.loadCatalog(v) }}
    />
  )
  let body: React.ReactNode = null
  if (server) {
    if (!catalog || catalog.kind === "loading") body = <p className="text-fg-muted" role="status">{t("common.loading")}</p>
    else if (catalog.kind === "failed") body = <Hint>{t("flows.panel.testFailed")}</Hint>
    else if (catalog.error) body = <Hint>{t("flows.picker.unreachable", { error: catalog.error.slice(0, 160) })}</Hint>
    else {
      const fit = fitting(need, catalog.tools)
      if (fit.length === 0) {
        const blocked = catalog.tools.find((x) => (need === "any" ? true : need === "post" ? x.cls !== "read" && textFieldOf(x.inputSchema) !== undefined : x.cls === "read") && x.state !== "usable")?.state
        const why = blocked ? tk(`flows.picker.why.${blocked}`, { agent: agentName }) : tk(`flows.picker.none.${need}`)
        const fix = blocked === "signed-out" || blocked === "off" ? { label: tk(`flows.picker.fix.${blocked}`), to: "/settings" } : (blocked === "read-only" || blocked === "no-access") && ed.agentRow ? { label: tk(`flows.picker.fix.${blocked}`), to: `/agents/${ed.agentRow.id}` } : undefined
        body = <Reason why={why} fix={fix} />
      } else {
        const kept = tool && !fit.some((x) => x.name === tool) ? catalog.tools.find((x) => x.name === tool) : undefined
        const names = [...(kept ? [kept] : []), ...fit].map((x) => ({ id: x.name, label: x.name }))
        const about = fit.find((x) => x.name === tool)?.description.split("\n")[0]?.slice(0, 140)
        body = (
          <>
            <Stack>
              <span className="zr-field-label">{tk(`flows.picker.tool.${need}`)}</span>
              <Select label={tk(`flows.picker.tool.${need}`)} options={names} value={tool || null} placeholder={t("flows.picker.pickTool")} onChange={(v) => apply((c) => { c.tool = v; c.args = {} })} />
              {about && <span className="zr-field-hint">{about}</span>}
            </Stack>
            {kept && kept.state !== "usable" && <Hint>{tk(`flows.picker.why.${kept.state}`, { agent: agentName })}</Hint>}
          </>
        )
      }
    }
  }
  return (
    <>
      <Stack><span className="zr-field-label">{t("flows.picker.connector")}</span>{connector}</Stack>
      {body}
    </>
  )
}

