// Settings › Connectors (ported from apps/desktop/src/screens/settings/{connectors,servers}.rs): apps the agents can reach.
// Your accounts (Google Calendar); connected ones first (what it is, its mode, Manage: test, reconnect, disconnect); then the
// catalog not connected yet as cards with Connect: OAuth ones sign in in the browser (Zorel looks again every 2 s until the
// sign-in lands), GitHub takes a personal key, the rest need nothing and are tested at once. Writes always wait for approval
// (mode "approve" on connect). Then the custom servers you added yourself, and "Add a custom connector".
import { t } from "@zorel/i18n"
import { Button, EmptyState, Menu, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { Check, Plus } from "@zorel/icons"
import { useCallback, useState } from "react"
import { useSearchParams } from "react-router"
import { engine } from "../../../engine"
import { usePollUntil } from "../../../state/poll"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { CATALOG, catalogBody, GOOGLE_ID, mayManageConnector, withScope, googleEntry, connectedOf, connectorBody, customServers, rowState, type CatalogEntry, type Mode, type Tested } from "./rules/connectors"
import { about, Marketplace } from "./connector-marketplace"
import { m } from "./connector-messages"
import { ScopePill, useConnectorScope } from "./connector-scope"
import { ConnectorState, CustomDialog, CustomRow, KeysDialog, Mark, modeEntries, TestedView, TokenDialog } from "./connector-dialogs"
import { useGoogleConnector } from "./google-accounts"
import { isAdmin } from "./rules/team"
import { shell } from "./shell"
import type { McpServer } from "./types"
import { Actions, Column, Group, Lede, failureText, Status, useConfirm } from "./ui"

export default function Connectors() {
  const servers = useResource(engine.settingsB.servers)
  const signed = useResource(engine.settingsB.signedIn)
  const [error, setError] = useState<string | undefined>()
  const google = useGoogleConnector(setError)
  const scope = useConnectorScope()
  const [tested, setTested] = useState<Record<string, Tested>>({})
  // The connector whose sign-in is open in the browser: looked at again every 2 s, for up to 5 minutes.
  const [waiting, setWaiting] = useState<string | undefined>()
  const [tokenFor, setTokenFor] = useState<CatalogEntry | undefined>()
  const [keysFor, setKeysFor] = useState<McpServer | undefined>()
  const [adding, setAdding] = useState(false)
  // A shared link (?app=context7) opens the store on that connector's page.
  const [params, setParams] = useSearchParams()
  const [browsing, setBrowsing] = useState(() => params.has("app"))
  const closeStore = () => {
    setBrowsing(false)
    if (params.has("app")) setParams({}, { replace: true })
  }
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
        if (c.auth === "token") await engine.settingsB.connectServer(id, { Authorization: `Bearer ${(token ?? "").trim()}` }) // the person's own key
      } else {
        id = (await engine.settingsB.addServer(withScope(catalogBody(c, token), scope.personal))).id
      }
      setError(undefined)
      if (c.auth === "oauth") await signIn(id)
      else test(id)
    } catch (e) {
      fail("connectors.failed")(e)
    }
    reloadAll()
  }
  const sign = signed.state.kind === "ready" ? signed.state.data : { signedIn: [], refused: [], accounts: {} as Record<string, string> }
  // A key connector the person has not connected with their own key yet (each person connects with theirs).
  const needsOwnKey = (s: McpServer) => s.auth !== "oauth" && s.envKeys.length > 0 && signed.state.kind === "ready" && !signed.state.data.signedIn.includes(s.id)
  const custom = (servers.state.kind === "ready" ? customServers(servers.state.data) : []).filter((s) => scope.shows(s)).sort((a, b) => Number(a.ownerId === null) - Number(b.ownerId === null))
  // Nothing at all yet, whatever the tab shows: the empty state is then the way in.
  const nothing = servers.state.kind === "ready" && servers.state.data.length === 0 && !google.connected
  // An admin's tab also says whose a new connector will be, so it stays with nothing to filter.
  const picker = nothing && !isAdmin(scope.me?.role ?? "member") ? null : scope.picker
  const startConnecting = (c: CatalogEntry) => {
    closeStore()
    if (c.id === GOOGLE_ID) google.connect()
    else if (c.auth === "token") setTokenFor(c)
    else void connect(c)
  }

  return (
    <Column>
      <Lede className="max-w-135 leading-small">{t("connectors.intro")}</Lede>
      {servers.state.kind !== "loading" && (picker || !nothing) && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          {picker ?? <span />}
          {!nothing && (
            <Actions>
              <Button size="sm" onPress={() => setAdding(true)} data-testid="mcp-add-custom"><Plus size={16} aria-hidden />{m("addCustom")}</Button>
              <Button variant="primary" size="sm" onPress={() => setBrowsing(true)} data-testid="conn-explore"><Plus size={16} aria-hidden />{m("add")}</Button>
            </Actions>
          )}
        </div>
      )}
      {error && <Note tone="danger">{error}</Note>}
      {google.overlays}
      <Loaded resource={servers.state} reload={servers.reload}>
        {(list) => {
          const connected = CATALOG.flatMap((c) => {
            const s = connectedOf(list, c)
            return s ? [{ c, s }] : []
          }).filter(({ s }) => scope.shows(s)).sort((a, b) => Number(a.s.ownerId === null) - Number(b.s.ownerId === null))
          const googleName = t("agenda.google")
          const available = [...(google.connected ? [] : [googleEntry(googleName)]), ...CATALOG.filter((c) => !connected.some((x) => x.c.id === c.id))]
          const showGoogle = google.connected && scope.shows({ ownerId: scope.me?.id ?? "me" }) // the agenda sign-in is the person's own
          const total = connected.length + (showGoogle ? 1 : 0)
          return (
            <>
              {total > 0 && (
              <SettingsGroup title={`${t("connectors.groupConnected")} · ${total}`}>
                  {showGoogle && (
                    <div data-testid={`conn-${GOOGLE_ID}`}>
                      <SettingRow
                        lead={<Mark name={googleName} id={GOOGLE_ID} />}
                        title={googleName}
                        hint={google.email ?? about(GOOGLE_ID)}
                        control={
                          <>
                            <Status tone="ok" icon={<Check size={16} aria-hidden />}>{t("connectors.connected")}</Status>
                            <Menu
                              trigger={<Button size="sm" data-testid={`conn-gear-${GOOGLE_ID}`}>{t("connectors.manage")}</Button>}
                              items={[{ id: "client", label: m("googleClient") }, { type: "separator" as const }, { id: "disconnect", label: t("connectors.disconnect"), danger: true }]}
                              onAction={(id) => (id === "client" ? google.openClient() : google.disconnect())}
                            />
                          </>
                        }
                      />
                    </div>
                  )}
                  {connected.map(({ c, s }) => {
                    const state = rowState(s, sign, waiting)
                    const attention = state === "attention" || state === "notSignedIn"
                    // Another person's call (the team's connector, for a member): they may test and sign in, not change or remove it.
                    const manage = !scope.me || mayManageConnector(s, scope.me)
                    const entries = [
                      ...(manage ? [...modeEntries(s.mode), { type: "separator" as const }] : []),
                      { id: "test", label: t("connectors.test") },
                      ...(c.auth !== "none" ? [{ id: "reconnect", label: t("connectors.reconnect") }] : []),
                      ...(manage ? [{ id: "disconnect", label: t("connectors.disconnect"), danger: true }] : [])
                    ]
                    return (
                      <div key={s.id} data-testid={`conn-${c.id}`}>
                        <SettingRow
                          lead={<Mark name={c.name} id={c.id} />}
                          anchor={c.name}
                          title={<span className="flex items-center gap-2">{c.name}{scope.onTeam && <ScopePill s={s} />}</span>}
                          hint={t(`connectors.about.${c.id}` as never)}
                          control={
                            <>
                              <ConnectorState state={state} account={sign.accounts[s.id]} mode={s.mode} />
                              {(state === "waiting" || (attention && manage)) && (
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
                                <Button variant="primary" size="sm" data-testid={`conn-finish-${c.id}`} onPress={() => (c.auth === "token" ? startConnecting(c) : void signIn(s.id).catch(fail("connectors.failed")))}>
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
              {total === 0 && custom.length === 0 && <EmptyState scene="settings" title={m("emptyTitle")} hint={m("empty")} action={nothing && (
                <Actions className="mt-2.5 justify-center">
                  <Button variant="primary" size="sm" onPress={() => setBrowsing(true)} data-testid="conn-explore"><Plus size={16} aria-hidden />{m("add")}</Button>
                  <Button variant="ghost" size="sm" onPress={() => setAdding(true)} data-testid="mcp-add-custom">{m("addCustom")}</Button>
                </Actions>
              )} />}
              {browsing && <Marketplace available={available} {...(params.get("app") ? { openId: params.get("app")! } : {})} onConnect={startConnecting} onGoogleClient={google.openClient} onClose={closeStore} />}
            </>
          )
        }}
      </Loaded>
      {custom.length > 0 && (
      <Group title={`${t("settings.customConnectors")} · ${custom.length}`}>
        {custom.length > 0 && (
          <SettingsGroup>
                  {custom.map((s) => (
                    <CustomRow
                      key={s.id}
                      server={s}
                      state={rowState(s, sign, waiting)}
                      tested={tested[s.id]}
                      badge={scope.onTeam ? <ScopePill s={s} /> : undefined}
                      {...(needsOwnKey(s) ? { onConnectKey: () => setKeysFor(s) } : {})}
                      {...(!scope.me || mayManageConnector(s, scope.me) ? { onPatch: (change: { enabled?: boolean; mode?: Mode }) => patch(s, change), onRemove: () => askRemove(s, t("mcp.removeTitle", { name: s.name }), t("mcp.removeBody"), t("common.remove")) } : {})}
                      onTest={() => test(s.id)}
                      onCancel={() => setWaiting(undefined)}
                      onSignIn={() => void signIn(s.id).catch(fail("connectors.failed"))}
                    />
                  ))}
                </SettingsGroup>
              )}
      </Group>
      )}
      {keysFor && <KeysDialog server={keysFor} onClose={() => setKeysFor(undefined)} onConnect={(env) => (setKeysFor(undefined), void engine.settingsB.connectServer(keysFor.id, env).then(reloadAll, fail("connectors.failed")))} />}
      {tokenFor && <TokenDialog entry={tokenFor} onClose={() => setTokenFor(undefined)} onConnect={(token) => (setTokenFor(undefined), void connect(tokenFor, token))} />}
      {adding && (
        <CustomDialog
          onClose={() => setAdding(false)}
          onAdd={(form) => {
            setAdding(false)
            engine.settingsB.addServer(withScope(connectorBody(form, null), scope.personal)).then(() => (setError(undefined), reloadAll()), fail("mcp.addFailed"))
          }}
        />
      )}
      {confirm}
    </Column>
  )
}
