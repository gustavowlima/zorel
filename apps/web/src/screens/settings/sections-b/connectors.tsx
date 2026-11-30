// Settings › Connectors (ported from apps/desktop/src/screens/settings/{connectors,servers}.rs): apps the agents can reach.
// Your accounts (Google Calendar); connected ones first (what it is, its mode, Manage: test, reconnect, disconnect); then the
// catalog not connected yet as cards with Connect: OAuth ones sign in in the browser (Zorel looks again every 2 s until the
// sign-in lands), GitHub takes a personal key, the rest need nothing and are tested at once. Writes always wait for approval
// (mode "approve" on connect). Then the custom servers you added yourself, and "Add a custom connector".
import { t } from "@zorel/i18n"
import { Button, Menu, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { AlertTriangle, Check, Clock, Plus } from "lucide-react"
import { useCallback, useState } from "react"
import { engine } from "../../../engine"
import { usePollUntil } from "../../../state/poll"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { CATALOG, catalogBody, connectedOf, connectorBody, customServers, MODES, rowState, type CatalogEntry, type Mode, type Tested } from "./rules/connectors"
import { CustomDialog, CustomRow, Mark, TestedView, TokenDialog } from "./connector-dialogs"
import { YourAccounts } from "./google-accounts"
import { shell } from "./shell"
import type { McpServer } from "./types"
import { failureText, Status, useConfirm } from "./ui"

export default function Connectors() {
  const servers = useResource(engine.settingsB.servers)
  const signed = useResource(engine.settingsB.signedIn)
  const [error, setError] = useState<string | undefined>()
  const [tested, setTested] = useState<Record<string, Tested>>({})
  // The connector whose sign-in is open in the browser: looked at again every 2 s, for up to 5 minutes.
  const [waiting, setWaiting] = useState<string | undefined>()
  const [tokenFor, setTokenFor] = useState<CatalogEntry | undefined>()
  const [adding, setAdding] = useState(false)
  const [ask, confirm] = useConfirm()
  const reloadAll = useCallback(() => {
    servers.reload()
    signed.reload()
  }, [servers.reload, signed.reload])
  const landed = waiting !== undefined && signed.state.kind === "ready" && signed.state.data.signedIn.includes(waiting)
  usePollUntil(waiting !== undefined, signed.reload, landed, () => setWaiting(undefined))

  const fail = (key: "connectors.failed" | "mcp.addFailed") => (e: unknown) => {
    console.error(key, e)
    setError(t(key))
  }

  const test = (id: string) => {
    setTested((all) => ({ ...all, [id]: { kind: "checking" } }))
    engine.settingsB.testServer(id).then(
      (answer) => setTested((all) => ({ ...all, [id]: answer.error !== null ? { kind: "failed", error: answer.error } : { kind: "tools", tools: answer.tools } })),
      (e: unknown) => setTested((all) => ({ ...all, [id]: { kind: "failed", error: failureText(e) } }))
    )
  }
  /** Opens the provider's page; the row waits until the sign-in lands. */
  const signIn = async (id: string) => {
    const { authorizeUrl } = await engine.settingsB.signInServer(id)
    if (authorizeUrl) {
      void shell.openUrl(authorizeUrl)
      setWaiting(id)
    }
  }
  const patch = (s: McpServer, change: Parameters<typeof engine.settingsB.patchServer>[1]) =>
    void engine.settingsB.patchServer(s.id, change).then(reloadAll, (e: unknown) => {
      console.error("patch", e)
      setError(t("mcp.updateFailed", { name: s.name }))
      reloadAll()
    })
  const remove = (s: McpServer) =>
    void engine.settingsB.removeServer(s.id).then(reloadAll, (e: unknown) => {
      console.error("remove", e)
      setError(t("mcp.removeFailed", { name: s.name }))
      reloadAll()
    })
  const askRemove = (s: McpServer, title: string, body: string, action: string) => ask({ title, body, action, onConfirm: () => remove(s) })

  /** Connects one from the catalog: create it (or reuse it), then sign in (OAuth) or test it (key, none). */
  const connect = async (c: CatalogEntry, token?: string) => {
    try {
      const existing = servers.state.kind === "ready" ? connectedOf(servers.state.data, c) : undefined
      let id: string
      if (existing) {
        id = existing.id
        if (c.auth === "token") await engine.settingsB.patchServer(id, { env: { Authorization: `Bearer ${(token ?? "").trim()}` } })
      } else {
        id = (await engine.settingsB.addServer(catalogBody(c, token))).id
      }
      setError(undefined)
      if (c.auth === "oauth") await signIn(id)
      else test(id)
    } catch (e) {
      fail("connectors.failed")(e)
    }
    reloadAll()
  }
  const custom = servers.state.kind === "ready" ? customServers(servers.state.data) : []
  const startConnecting = (c: CatalogEntry) => (c.auth === "token" ? setTokenFor(c) : void connect(c))

  return (
    <div className="zb-section">
      <p className="zb-hint zb-intro">{t("connectors.intro")}</p>
      {error && <Note tone="danger">{error}</Note>}
      <YourAccounts onError={setError} />
      <Loaded resource={servers.state} reload={servers.reload}>
        {(list) => {
          const sign = signed.state.kind === "ready" ? signed.state.data : { signedIn: [], refused: [], accounts: {} as Record<string, string> }
          const connected = CATALOG.flatMap((c) => {
            const s = connectedOf(list, c)
            return s ? [{ c, s }] : []
          })
          const available = CATALOG.filter((c) => !connected.some((x) => x.c.id === c.id))
          return (
            <>
              {connected.length > 0 && (
                <SettingsGroup title={`${t("connectors.groupConnected")} · ${connected.length}`}>
                  {connected.map(({ c, s }) => {
                    const state = rowState(s, sign, waiting)
                    const attention = state === "attention" || state === "notSignedIn"
                    const entries = [
                      ...MODES.map((m) => ({ id: `mode:${m}`, label: `${m === s.mode ? "✓ " : ""}${t(`mcp.modes.${m}` as const)}` })),
                      { id: "test", label: t("connectors.test") },
                      ...(c.auth !== "none" ? [{ id: "reconnect", label: t("connectors.reconnect") }] : []),
                      { id: "disconnect", label: t("connectors.disconnect"), danger: true }
                    ]
                    return (
                      <div key={s.id} data-testid={`conn-${c.id}`}>
                        <SettingRow
                          lead={<Mark name={c.name} id={c.id} />}
                          title={c.name}
                          hint={t(`connectors.about.${c.id}` as never)}
                          control={
                            <>
                              <span className="zb-field-block" style={{ alignItems: "flex-end", gap: 0 }}>
                                {state === "waiting" && <Status tone="wait" icon={<Clock size={14} aria-hidden />}>{t("connectors.waiting")}</Status>}
                                {attention && <Status tone="warn" icon={<AlertTriangle size={14} aria-hidden />}>{state === "attention" ? t("connectors.attention") : t("connectors.notSignedIn")}</Status>}
                                {state === "connected" && <Status tone="ok" icon={<Check size={14} aria-hidden />}>{sign.accounts[s.id] ?? t("connectors.connected")}</Status>}
                                <span className="zb-muted">{t(`mcp.modes.${s.mode}` as const)}</span>
                              </span>
                              {(attention || state === "waiting") && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  data-testid={`conn-cancel-${c.id}`}
                                  onPress={() => (state === "waiting" ? setWaiting(undefined) : remove(s))}
                                >
                                  {t("common.cancel")}
                                </Button>
                              )}
                              {attention ? (
                                <Button variant="primary" size="sm" data-testid={`conn-finish-${c.id}`} onPress={() => void signIn(s.id).catch(fail("connectors.failed"))}>
                                  {t("connectors.attention")}
                                </Button>
                              ) : state === "connected" ? (
                                <Menu
                                  trigger={<Button size="sm" data-testid={`conn-gear-${c.id}`}>{t("connectors.manage")}</Button>}
                                  items={entries}
                                  onAction={(id) => {
                                    if (id.startsWith("mode:")) patch(s, { mode: id.slice(5) as Mode })
                                    else if (id === "test") test(s.id)
                                    else if (id === "reconnect") startConnecting(c)
                                    else askRemove(s, t("mcp.removeTitle", { name: s.name }), t("mcp.removeBody"), t("connectors.disconnect"))
                                  }}
                                />
                              ) : null}
                            </>
                          }
                        />
                        {tested[s.id] && <TestedView result={tested[s.id]!} readOnly={s.mode === "read"} />}
                      </div>
                    )
                  })}
                </SettingsGroup>
              )}
              <section className="zb-group">
                <div className="zb-head"><h2 className="zb-title">{t("connectors.groupAvailable")}</h2></div>
                <div className="zb-grid">
                  {available.map((c) => (
                    <div key={c.id} className="zb-conn-card">
                      <span className="zb-conn-top">
                        <Mark name={c.name} id={c.id} />
                        <Button size="sm" onPress={() => startConnecting(c)} data-testid={`conn-add-${c.id}`}>{t("connectors.connect")}</Button>
                      </span>
                      <span className="zb-conn-name">{c.name}</span>
                      <span className="zb-row-hint">{t(`connectors.about.${c.id}` as never)}</span>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )
        }}
      </Loaded>
      <section className="zb-group">
        <div className="zb-head">
          <h2 className="zb-title">{custom.length > 0 ? `${t("settings.customConnectors")} · ${custom.length}` : t("settings.customConnectors")}</h2>
          <Button variant="ghost" size="sm" onPress={() => setAdding(true)} data-testid="mcp-add-custom">
            <Plus size={16} aria-hidden />
            {t("settings.addCustom")}
          </Button>
        </div>
        {custom.length > 0 && (
          <SettingsGroup>
                  {custom.map((s) => (
                    <CustomRow
                      key={s.id}
                      server={s}
                      tested={tested[s.id]}
                      onPatch={(change) => patch(s, change)}
                      onTest={() => test(s.id)}
                      onSignIn={() => void signIn(s.id).catch(fail("connectors.failed"))}
                      onRemove={() => askRemove(s, t("mcp.removeTitle", { name: s.name }), t("mcp.removeBody"), t("common.remove"))}
                    />
                  ))}
                </SettingsGroup>
              )}
      </section>
      {tokenFor && <TokenDialog entry={tokenFor} onClose={() => setTokenFor(undefined)} onConnect={(token) => (setTokenFor(undefined), void connect(tokenFor, token))} />}
      {adding && (
        <CustomDialog
          onClose={() => setAdding(false)}
          onAdd={(form) => {
            setAdding(false)
            engine.settingsB.addServer(connectorBody(form, null)).then(() => (setError(undefined), reloadAll()), fail("mcp.addFailed"))
          }}
        />
      )}
      {confirm}
    </div>
  )
}
