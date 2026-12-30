// The Tools tab: the MCP servers only this project's chats get (the global ones are on Settings › Connectors). Each row: its
// switch, its mode, OAuth sign-in, Test (the tools it offers, or why it didn't connect; a read-only server dims the tools that
// would write) and Remove, asked first. The engine's list holds every server, so this project's are picked out here.
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, ConfirmDialog, Segmented, SettingRow, SettingsCard, Skeleton, Switch, cx, ListGroup, EmptyRow } from "@zorel/ui"
import { Plus } from "@zorel/icons"
import { useCallback, useEffect, useState } from "react"
import { engine } from "../../engine"
import { ConnectorDialog } from "./connector-dialog"
import { ErrorText, FLUSH, Failed, Muted } from "./parts"
import { address, hiddenInReadMode, MODES, type Mode } from "./rules"
import type { McpServer, Project, ToolInfo } from "./types"

// The colour of a tool class badge: writes warn, sensitive ones alarm.
const CLS_TONE: Partial<Record<string, string>> = { write: "text-warning", sensitive: "text-danger" }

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
      <Failed>
        <span>{t("common.loadFailed")}</span>
        <Button variant="secondary" onPress={() => void load()}>{t("common.retry")}</Button>
      </Failed>
    ) : (
      <Skeleton rows={3} label={t("common.loading")} />
    )
  }
  const mine = list.filter((s) => s.projectId === project.id)
  const add = <Button variant="secondary" size="sm" onPress={() => setAdding(true)}><Plus size={16} aria-hidden />{t("mcp.add")}</Button>
  return (
    <ListGroup title={t("settings.mcp")} count={mine.length} note={t("mcp.projectIntro")} action={mine.length > 0 && add}>
      {error && <ErrorText>{error}</ErrorText>}
      {mine.length === 0 ? (
        <div data-testid="project-tools-empty">
          <EmptyRow className={FLUSH} title={t("mcp.empty")} hint={t("mcp.emptyHint")} action={add} />
        </div>
      ) : (
        <SettingsCard className={FLUSH}>
          {mine.map((s) => (
            <div key={s.id} className="flex flex-col gap-2 pb-3" data-testid={`project-tool-${s.id}`}>
              <SettingRow
                title={s.name}
                hint={<span className="font-mono">{address(s)}</span>}
                control={<Switch isSelected={s.enabled} onChange={(on) => void run(() => engine.projects.patchConnector(s.id, { enabled: on }), t("mcp.updateFailed", { name: s.name }))} aria-label={t("mcp.enabled", { name: s.name })}>{""}</Switch>}
              />
              <div className="flex flex-wrap items-center gap-3">
                <Segmented label={t("mcp.mode")} value={s.mode} onChange={(id) => void run(() => engine.projects.patchConnector(s.id, { mode: id as Mode }), t("mcp.updateFailed", { name: s.name }))} options={MODES.map((mode) => ({ id: mode, label: t(`mcp.modes.${mode}`) }))} />
                <span className="min-w-0 flex-1" />
                {s.auth === "oauth" && <Button variant="ghost" size="sm" onPress={() => void signIn(s.id)}>{t("providers.signInAction")}</Button>}
                <Button variant="ghost" size="sm" onPress={() => void test(s.id)}>{t("mcp.test")}</Button>
                <Button variant="ghost" size="sm" onPress={() => setRemoving(s)}>{t("common.remove")}</Button>
              </div>
              <Muted>{t(`mcp.modeHints.${s.mode}`)}</Muted>
              <TestedView result={tested[s.id]} readOnly={s.mode === "read"} />
            </div>
          ))}
        </SettingsCard>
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
    </ListGroup>
  )
}

/** What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, when the server is read-only, is dimmed and says so: the agents never see it. */
function TestedView({ result, readOnly }: { result: Tested | undefined; readOnly: boolean }) {
  if (!result) return null
  if (result.kind === "checking") return <Muted>{t("common.checking")}</Muted>
  if (result.kind === "failed") return <ErrorText>{t("mcp.failed", { error: result.error })}</ErrorText>
  return (
    <ul className="m-0 mt-2 flex list-none flex-col gap-1 p-0">
      {result.tools.map((tool) => {
        const hidden = hiddenInReadMode(readOnly, tool.cls)
        return (
          <li key={tool.name} data-hidden={hidden || undefined} className="group flex items-center gap-2">
            <span className={cx("flex-none rounded-tag bg-control px-1.5 text-label text-fg-muted", CLS_TONE[tool.cls])}>{t(`mcp.cls.${tool.cls}`)}</span>
            <code className="text-small group-data-[hidden]:text-fg-dim">{tool.name}</code>
            <span className="min-w-0 flex-1 text-fg-muted">{tool.description}</span>
            {hidden && <span className="text-fg-muted">{t("mcp.hiddenInReadMode")}</span>}
          </li>
        )
      })}
    </ul>
  )
}
