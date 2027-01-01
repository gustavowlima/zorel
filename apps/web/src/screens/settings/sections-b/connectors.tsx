// Settings › Connectors (ported from apps/desktop/src/screens/settings/{connectors,servers}.rs): apps the agents can reach.
// The ones Zorel runs itself (Google Calendar, WhatsApp, Telegram) in the same store; connected ones first (what it is, its mode, Manage: test, reconnect, disconnect), a service
// with several accounts as one group of them (connector-accounts.tsx); then the store, where Connect on a service already
// connected adds one more account, with a name: OAuth ones sign in in the browser (Zorel looks again every 2 s until the
// sign-in lands), GitHub takes a personal key, the rest need nothing and are tested at once. Writes always wait for approval
// (mode "approve" on connect). Then the custom servers you added yourself, and "Add a custom connector".
import { t } from "@zorel/i18n"
import { Button, EmptyState, Menu, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { Check, Plug, Plus } from "@zorel/icons"
import { useCallback, useState } from "react"
import { useSearchParams } from "react-router"
import { engine } from "../../../engine"
import { usePollUntil } from "../../../state/poll"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { PageControls } from "../../../shell/top-bar"
import { accountName } from "@zorel/client"
import { accountBody, accountLabel, accountsOf, accountTaken, CATALOG, catalogBody, GOOGLE_ID, TELEGRAM, WHATSAPP, mayManageConnector, withScope, googleEntry, askedForm, connectorBody, entryAsked, customServers, rowState, type CatalogEntry, type Mode, type Tested } from "./rules/connectors"
import { ConnectedService, RenameDialog } from "./connector-accounts"
import { about, Marketplace } from "./connector-marketplace"
import { m } from "./connector-messages"
import { ScopePill, useConnectorScope } from "./connector-scope"
import { CONTROL_LINE, CustomDialog, CustomRow, KeysDialog, Mark, TokenDialog } from "./connector-dialogs"
import { useGoogleConnector } from "./google-accounts"
import { isAdmin } from "./rules/team"
import { shell } from "./shell"
import { useTelegram } from "./telegram"
import type { McpServer } from "./types"
import { Actions, Column, Group, failureText, Status, useConfirm } from "./ui"
import { useWhatsApp } from "./whatsapp"

export default function Connectors() {
  const servers = useResource(engine.settingsB.servers)
  const signed = useResource(engine.settingsB.signedIn)
  const [error, setError] = useState<string | undefined>()
  const [renewed, setRenewed] = useState<string | undefined>() // the connector whose sign-in was still good: nothing opened
  const google = useGoogleConnector(setError)
  const scope = useConnectorScope()
  const whatsapp = useWhatsApp()
  const telegram = useTelegram()
  const [tested, setTested] = useState<Record<string, Tested>>({})
  // The connector whose sign-in is open in the browser: looked at again every 2 s, for up to 5 minutes.
  const [waiting, setWaiting] = useState<string | undefined>()
  // What the connect dialog is for: a first key, one more account (`more`), or a new key for one there is (`server`).
  const [tokenFor, setTokenFor] = useState<{ c: CatalogEntry; server?: McpServer; more?: boolean } | undefined>()
  const [renaming, setRenaming] = useState<{ c: CatalogEntry; s: McpServer } | undefined>()
  const [keysFor, setKeysFor] = useState<McpServer | undefined>()
  const [adding, setAdding] = useState(false)
  // A command runs on the team's server: only an admin adds one (the server refuses it too).
  const mayRun = !scope.me || isAdmin(scope.me.role)
  // The bot is the whole server's: an admin's to set.
  const catalog = [...(whatsapp.offered ? [WHATSAPP] : []), ...(telegram.offered && mayRun ? [TELEGRAM] : []), googleEntry(t("agenda.google")), ...CATALOG.filter((c) => mayRun || c.command === "")]
  // A shared link (?app=context7) opens the store on that connector's page; what an agent asked for (?connect=) opens there
  // too, or, when the store has no such thing, the custom connector's form with its address filled in.
  const [params, setParams] = useSearchParams()
  const asked = params.get("connect")
  const askedApp = params.get("app") ?? (asked ? entryAsked(catalog, asked)?.id : undefined)
  const askedCustom = asked !== null && !askedApp && whatsapp.offered !== undefined && telegram.offered !== undefined ? askedForm(asked) : undefined
  const [browsing, setBrowsing] = useState(false)
  const answered = () => (params.has("app") || params.has("connect")) && setParams({}, { replace: true })
  const closeStore = () => {
    setBrowsing(false)
    answered()
  }
  const closeCustom = () => {
    setAdding(false)
    answered()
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
  /** Opens the provider's page; the row waits until the sign-in lands. False: the sign-in was still good, and nothing opened. */
  const signIn = async (id: string) => {
    setRenewed(undefined)
    const { authorizeUrl } = await engine.settingsB.signInServer(id)
    if (!authorizeUrl) return false
    void shell.openUrl(authorizeUrl)
    setWaiting(id)
    return true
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

  const accounts = (c: CatalogEntry) => (servers.state.kind === "ready" ? accountsOf(servers.state.data, c) : [])
  /** Connects an account from the catalog: create it (or use `server`), then sign in (OAuth) or test it (key, none). `account`: what one more is called. */
  const connect = async (c: CatalogEntry, { server, token, account }: { server?: McpServer | undefined; token?: string; account?: string } = {}) => {
    try {
      let id: string
      if (server) {
        id = server.id
        if (c.auth === "token") await engine.settingsB.connectServer(id, { Authorization: `Bearer ${(token ?? "").trim()}` }) // the person's own key
      } else {
        id = (await engine.settingsB.addServer(withScope(account ? accountBody(c, account, token) : catalogBody(c, token), scope.personal))).id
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
  const nothing = servers.state.kind === "ready" && servers.state.data.length === 0 && !google.connected && !whatsapp.connected && !telegram.connected
  // An admin's tab also says whose a new connector will be, so it stays with nothing to filter.
  const picker = nothing && !isAdmin(scope.me?.role ?? "member") ? null : scope.picker
  const startConnecting = (c: CatalogEntry) => {
    closeStore()
    const [there] = accounts(c)
    if (c.id === GOOGLE_ID) google.connect()
    else if (c.id === WHATSAPP.id) whatsapp.connect()
    else if (c.id === TELEGRAM.id) telegram.connect()
    else if (c.auth === "none") void connect(c, { server: there }) // no account to tell apart: one is enough
    else if (there) setTokenFor({ c, more: true })
    else if (c.auth === "token") setTokenFor({ c })
    else void connect(c)
  }
  const reconnect = (c: CatalogEntry, s: McpServer) => (c.auth === "token" ? setTokenFor({ c, server: s }) : void signIn(s.id).then((opened) => (opened || setRenewed(s.name), reloadAll()), fail("connectors.failed")))

  return (
    <Column>
      {servers.state.kind !== "loading" && (picker || !nothing) && (
        <PageControls>
          {picker}
          {!nothing && (
            <>
              <Button onPress={() => setAdding(true)} data-testid="mcp-add-custom"><Plug size={16} aria-hidden /><span className="phone:sr-only">{m("addCustom")}</span></Button>
              <Button variant="primary" onPress={() => setBrowsing(true)} data-testid="conn-explore"><Plus size={16} aria-hidden />{m("add")}</Button>
            </>
          )}
        </PageControls>
      )}
      {error && <Note tone="danger">{error}</Note>}
      <div role="status" className="empty:sr-only">{renewed && <Note>{m("renewed", { name: renewed })}</Note>}</div>
      {google.overlays}
      {whatsapp.overlays}
      {telegram.overlays}
      <Loaded resource={servers.state} reload={servers.reload}>
        {(list) => {
          const connected = CATALOG.map((c) => ({ c, shown: accountsOf(list, c).filter((s) => scope.shows(s)) })).filter(({ shown }) => shown.length > 0)
            .sort((a, b) => Number(a.shown[0]!.ownerId === null) - Number(b.shown[0]!.ownerId === null))
          const googleName = t("agenda.google")
          const unfinished = new Set(connected.filter(({ shown }) => shown.every((s) => rowState(s, sign, waiting) !== "connected")).map((x) => x.c.id))
          const taken = new Set([...(google.connected ? [GOOGLE_ID] : []), ...(whatsapp.connected ? [WHATSAPP.id] : []), ...(telegram.connected ? [TELEGRAM.id] : []), ...CATALOG.filter((c) => accountsOf(list, c).length > 0).map((c) => c.id)])
          const showGoogle = google.connected && scope.shows({ ownerId: scope.me?.id ?? "me" }) // the agenda sign-in is the person's own
          const whatsappGroup = scope.shows({ ownerId: scope.me?.id ?? "me" }) && whatsapp.group // a number belongs to who linked it
          const telegramGroup = mayRun && scope.shows({ ownerId: null }) && telegram.group
          const total = connected.length + (showGoogle ? 1 : 0)
          return (
            <>
              {total > 0 && (
              <SettingsGroup title={`${t("connectors.groupConnected")} · ${total}`} hint={t("connectors.intro")}>
                  {showGoogle && (
                    <div data-testid={`conn-${GOOGLE_ID}`}>
                      <SettingRow
                        className={CONTROL_LINE}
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
                  {connected.map(({ c, shown }) => (
                    <ConnectedService
                      key={c.id}
                      entry={c}
                      accounts={shown}
                      sign={sign}
                      waiting={waiting}
                      tested={tested}
                      scope={scope}
                      onMode={(s, mode) => patch(s, { mode })}
                      onTest={(s) => test(s.id)}
                      onReconnect={(s) => reconnect(c, s)}
                      onRename={(s) => setRenaming({ c, s })}
                      onDisconnect={(s) => askRemove(s, t("mcp.removeTitle", { name: s.name }), t("mcp.removeBody"), t("connectors.disconnect"))}
                      onStopWaiting={() => setWaiting(undefined)}
                      onDrop={remove}
                      onAdd={() => startConnecting(c)}
                    />
                  ))}
                </SettingsGroup>
              )}
              {whatsappGroup}
              {telegramGroup}
              {total === 0 && custom.length === 0 && !whatsappGroup && !telegramGroup && <EmptyState scene="settings" title={m("emptyTitle")} hint={t("connectors.intro")} action={nothing && (
                <Actions className="mt-2.5 justify-center">
                  <Button variant="primary" size="sm" onPress={() => setBrowsing(true)} data-testid="conn-explore"><Plus size={16} aria-hidden />{m("add")}</Button>
                  <Button size="sm" onPress={() => setAdding(true)} data-testid="mcp-add-custom">{m("addCustom")}</Button>
                </Actions>
              )} />}
              {(browsing || askedApp) && <Marketplace key={askedApp} entries={catalog} connected={taken} unfinished={unfinished} {...(askedApp ? { openId: askedApp } : {})} onConnect={startConnecting} onGoogleClient={google.openClient} onClose={closeStore} />}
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
      {tokenFor && (
        <TokenDialog
          entry={tokenFor.c}
          {...(tokenFor.more ? { taken: (account: string) => accountTaken(accounts(tokenFor.c), tokenFor.c, account) } : {})}
          onClose={() => setTokenFor(undefined)}
          onConnect={(token, account) => (setTokenFor(undefined), void connect(tokenFor.c, { server: tokenFor.server, ...(tokenFor.c.auth === "token" ? { token } : {}), account }))}
        />
      )}
      {renaming && (
        <RenameDialog
          entry={renaming.c}
          current={accountLabel(renaming.c, renaming.s) ?? ""}
          taken={(account) => accountTaken(accounts(renaming.c), renaming.c, account, renaming.s.id)}
          onClose={() => setRenaming(undefined)}
          onSave={(account) => (setRenaming(undefined), patch(renaming.s, { name: accountName(renaming.c.name, account) }))}
        />
      )}
      {(adding || askedCustom) && (
        <CustomDialog
          key={asked}
          initial={askedCustom}
          mayRun={mayRun}
          onClose={closeCustom}
          onAdd={(form) => {
            closeCustom()
            engine.settingsB.addServer(withScope(connectorBody(form, null), scope.personal)).then(({ id }) => {
              setError(undefined)
              if (form.kind === "oauth") signIn(id).catch(fail("connectors.failed")).finally(reloadAll)
              else reloadAll()
            }, fail("mcp.addFailed"))
          }}
        />
      )}
      {confirm}
    </Column>
  )
}
