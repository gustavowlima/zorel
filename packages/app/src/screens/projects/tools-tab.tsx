// The Tools tab: the MCP servers only this project's chats get (the global ones are on Settings › Connectors). Each row: its
// switch, its mode, OAuth sign-in, Test (the tools it offers, or why it didn't connect; a read-only server dims the tools that
// would write) and Remove, asked first. The engine's list holds every server, so this project's are picked out here.
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, Segmented, Switch } from "@zorel/ui"
import { Plus } from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { ConnectorDialog } from "./connector-dialog"
import { address, hiddenInReadMode, MODES, type Mode } from "./rules"
import type { McpServer, Project, ToolInfo } from "./types"

type Tested = { kind: "checking" } | { kind: "failed"; error: string } | { kind: "tools"; tools: readonly ToolInfo[] }

export function ToolsTab({ project }: { project: Project }) {
  const [list, setList] = useState<readonly McpServer[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tested, setTested] = useState<Record<string, Tested>>({})
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<McpServer | null>(null)

  const load = useCallback(async () => {
    try {
      setList(await engine.projects.connectors())
      setFailed(false)
    } catch (failure) {
      console.error("connectors:", failure)
      setFailed(true)
    }
  }, [])
  // Opening the tab reads the project's connectors.
  useEffect(() => void load(), [load])

  const run = async (action: () => Promise<unknown>, message: string) => {
    try {
      await action()
      setError(null)
    } catch (failure) {
      console.error(message, failure)
      setError(message)
    }
    await load()
  }
  const test = async (id: string) => {
    setTested((old) => ({ ...old, [id]: { kind: "checking" } }))
    let result: Tested
    try {
      const answer = await engine.projects.testConnector(id)
      result = answer.error !== null ? { kind: "failed", error: answer.error } : { kind: "tools", tools: answer.tools }
    } catch (failure) {
      result = { kind: "failed", error: failure instanceof EngineError ? failure.message : String(failure) }
    }
    setTested((old) => ({ ...old, [id]: result }))
  }
  const signIn = async (id: string) => {
    try {
      const { authorizeUrl } = await engine.projects.signInConnector(id)
      if (authorizeUrl) window.open(authorizeUrl, "_blank", "noopener")
    } catch (failure) {
      console.error("connector sign-in:", failure)
      setError(t("accounts.addFailed"))
    }
  }

  if (list === null) {
    return failed ? (
      <div className="zr-card zr-projects-failed" role="alert">
        <span>{t("common.loadFailed")}</span>
        <Button variant="secondary" onPress={() => void load()}>{t("common.retry")}</Button>
      </div>
    ) : (
      <div className="zr-card" aria-busy>{t("common.loading")}</div>
    )
  }
  const mine = list.filter((s) => s.projectId === project.id)
  const add = <Button variant="secondary" size="sm" onPress={() => setAdding(true)}><Plus size={14} aria-hidden />{t("mcp.add")}</Button>
  return (
    <section className="zr-projects-block">
      <div className="zr-projects-bar">
        <h2 className="zr-projects-heading zr-projects-grow">{t("settings.mcp")}</h2>
        {mine.length > 0 && add}
      </div>
      <p className="zr-projects-muted">{t("mcp.projectIntro")}</p>
      {error && <p className="zr-projects-error" role="alert">{error}</p>}
      {mine.length === 0 ? (
        <div className="zr-card zr-projects-empty" data-testid="project-tools-empty">
          <strong>{t("mcp.empty")}</strong>
          <span className="zr-projects-muted">{t("mcp.emptyHint")}</span>
          <div>{add}</div>
        </div>
      ) : (
        <div className="zr-card zr-projects-rows">
          {mine.map((s) => (
            <div key={s.id} className="zr-projects-tool" data-testid={`project-tool-${s.id}`}>
              <div className="zr-projects-person">
                <span className="zr-projects-grow"><span className="zr-projects-strong">{s.name}</span><br /><span className="zr-projects-muted zr-projects-mono">{address(s)}</span></span>
                <Switch isSelected={s.enabled} onChange={(on) => void run(() => engine.projects.patchConnector(s.id, { enabled: on }), t("mcp.updateFailed", { name: s.name }))} aria-label={t("mcp.enabled", { name: s.name })}>{""}</Switch>
              </div>
              <div className="zr-projects-person">
                <Segmented label={t("mcp.mode")} value={s.mode} onChange={(id) => void run(() => engine.projects.patchConnector(s.id, { mode: id as Mode }), t("mcp.updateFailed", { name: s.name }))} options={MODES.map((mode) => ({ id: mode, label: t(`mcp.modes.${mode}`) }))} />
                <span className="zr-projects-grow" />
                {s.auth === "oauth" && <Button variant="ghost" size="sm" onPress={() => void signIn(s.id)}>{t("providers.signInAction")}</Button>}
                <Button variant="ghost" size="sm" onPress={() => void test(s.id)}>{t("mcp.test")}</Button>
                <Button variant="ghost" size="sm" onPress={() => setRemoving(s)}>{t("common.remove")}</Button>
              </div>
              <p className="zr-projects-muted">{t(`mcp.modeHints.${s.mode}`)}</p>
              <TestedView result={tested[s.id]} readOnly={s.mode === "read"} />
            </div>
          ))}
        </div>
      )}
      <ConnectorDialog isOpen={adding} projectId={project.id} onClose={() => setAdding(false)} onAdd={(body) => { setAdding(false); void run(() => engine.projects.addConnector(body), t("mcp.addFailed")) }} />
      <ConfirmDialog
        isOpen={removing !== null}
        title={t("mcp.removeTitle", { name: removing?.name ?? "" })}
        body={t("mcp.removeBody")}
        action={t("common.remove")}
        cancel={t("common.cancel")}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          const gone = removing
          setRemoving(null)
          if (gone) void run(() => engine.projects.removeConnector(gone.id), t("mcp.removeFailed", { name: gone.name }))
        }}
      />
    </section>
  )
}

/** What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, when the server is read-only, is dimmed and says so: the agents never see it. */
function TestedView({ result, readOnly }: { result: Tested | undefined; readOnly: boolean }) {
  if (!result) return null
  if (result.kind === "checking") return <p className="zr-projects-muted">{t("common.checking")}</p>
  if (result.kind === "failed") return <p className="zr-projects-error" role="alert">{t("mcp.failed", { error: result.error })}</p>
  return (
    <ul className="zr-projects-tools">
      {result.tools.map((tool) => {
        const hidden = hiddenInReadMode(readOnly, tool.cls)
        return (
          <li key={tool.name} data-hidden={hidden || undefined}>
            <span className={`zr-projects-cls zr-projects-cls-${tool.cls}`}>{t(`mcp.cls.${tool.cls}`)}</span>
            <code>{tool.name}</code>
            <span className="zr-projects-muted zr-projects-grow">{tool.description}</span>
            {hidden && <span className="zr-projects-muted">{t("mcp.hiddenInReadMode")}</span>}
          </li>
        )
      })}
    </ul>
  )
}
