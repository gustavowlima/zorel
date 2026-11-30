// Settings › Connectors (ported from apps/desktop/src/screens/settings/{connectors,servers}.rs): apps the agents can reach.
// Your accounts (Google Calendar); connected ones first (what it is, its mode, Manage: test, reconnect, disconnect); then the
// catalog not connected yet as cards with Connect: OAuth ones sign in in the browser (Zorel looks again every 2 s until the
// sign-in lands), GitHub takes a personal key, the rest need nothing and are tested at once. Writes always wait for approval
// (mode "approve" on connect). Then the custom servers you added yourself, and "Add a custom connector".
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, Menu, Segmented, Switch, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { AlertTriangle, Calendar, Check, ClipboardPaste, Clock, ExternalLink, Plus } from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import {
  address, CATALOG, catalogBody, connectedOf, connectorBody, customServers, hiddenInReadMode, isRemote, MODES, parsePasted, rowState,
  type CatalogEntry, type Kind, type Mode, type NewConnector, type Tested
} from "./rules/connectors"
import { shell } from "./shell"
import type { McpServer } from "./types"
import { failureText, Status, useConfirm } from "./ui"

const SIGN_IN_EVERY_MS = 2000
const SIGN_IN_TRIES = 150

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
  const reloadSigned = signed.reload
  const waitingRef = useRef(waiting)
  waitingRef.current = waiting

  useEffect(() => {
    if (waiting === undefined) return
    let tries = 0
    const timer = setInterval(() => {
      tries += 1
      reloadSigned()
      if (tries >= SIGN_IN_TRIES) setWaiting(undefined)
    }, SIGN_IN_EVERY_MS)
    return () => clearInterval(timer)
  }, [waiting, reloadSigned])
  useEffect(() => {
    if (waiting !== undefined && signed.state.kind === "ready" && signed.state.data.signedIn.includes(waiting)) setWaiting(undefined)
  }, [waiting, signed.state])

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
      if (c.auth === "oauth") await signIn(id).catch(() => {})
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
                          lead={<Mark name={c.name} />}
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
                        <Mark name={c.name} />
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

/** A connector's tile: its initial (the brand marks are not shipped with this app yet). */
const Mark = ({ name }: { name: string }) => <span className="zb-conn-mark" aria-hidden>{name.slice(0, 1)}</span>

/** What a test said: that it is checking, why it failed, or the tools the server offers. A tool that would write, on a read-only server, is dimmed and says so. */
export function TestedView({ result, readOnly }: { result: Tested; readOnly: boolean }) {
  if (result.kind === "checking") return <p className="zb-note" role="status">{t("common.checking")}</p>
  if (result.kind === "failed") return <p className="zb-note zb-error" role="alert">{t("mcp.failed", { error: result.error })}</p>
  return (
    <div className="zb-tools">
      {result.tools.map((tool) => {
        const hidden = hiddenInReadMode(readOnly, tool.cls)
        return (
          <div key={tool.name} className={`zb-tool${hidden ? " zb-tool-hidden" : ""}`}>
            <span className="zb-badge" style={tool.cls === "write" ? { color: "var(--color-warning)" } : tool.cls === "sensitive" ? { color: "var(--color-danger)" } : undefined}>{t(`mcp.cls.${tool.cls}` as const)}</span>
            <span className="zb-tool-name zb-mono">{tool.name}</span>
            <span className="zb-tool-desc">{tool.description}</span>
            {hidden && <span className="zb-muted">{t("mcp.hiddenInReadMode")}</span>}
          </div>
        )
      })}
    </div>
  )
}

function CustomRow({ server: s, tested, onPatch, onTest, onSignIn, onRemove }: { server: McpServer; tested: Tested | undefined; onPatch: (c: { enabled?: boolean; mode?: Mode }) => void; onTest: () => void; onSignIn: () => void; onRemove: () => void }) {
  return (
    <div className="zb-field-block" style={{ padding: "12px 0", gap: 8 }} data-testid={`mcp-${s.id}`}>
      <div className="zb-actions">
        <Mark name={s.name} />
        <span className="zb-row-text">
          <span className="zb-row-title">{s.name}</span>
          <span className="zb-row-hint zb-mono">{address(s)}</span>
        </span>
        <Switch isSelected={s.enabled} onChange={(enabled) => onPatch({ enabled })} aria-label={t("mcp.enabled", { name: s.name })}>{""}</Switch>
      </div>
      <div className="zb-actions">
        <Segmented label={t("mcp.mode")} options={MODES.map((m) => ({ id: m, label: t(`mcp.modes.${m}` as const) }))} value={s.mode} onChange={(m) => onPatch({ mode: m as Mode })} />
        <span style={{ flex: 1 }} />
        {s.auth === "oauth" && <Button variant="ghost" size="sm" onPress={onSignIn} data-testid={`mcp-sign-${s.id}`}>{t("providers.signInAction")}</Button>}
        <Button variant="ghost" size="sm" onPress={onTest} data-testid={`mcp-test-${s.id}`}>{t("mcp.test")}</Button>
        <Button variant="ghost" size="sm" onPress={onRemove} data-testid={`mcp-rm-${s.id}`}>{t("common.remove")}</Button>
      </div>
      <span className="zb-muted">{t(`mcp.modeHints.${s.mode}` as const)}</span>
      {tested && <TestedView result={tested} readOnly={s.mode === "read"} />}
    </div>
  )
}

/** GitHub's key: the key in a masked field, where to make one, Connect. */
function TokenDialog({ entry, onClose, onConnect }: { entry: CatalogEntry; onClose: () => void; onConnect: (token: string) => void }) {
  const [token, setToken] = useState("")
  return (
    <Dialog title={t("connectors.connectTitle", { name: entry.name })} isOpen onClose={onClose} width={420}>
      <form
        className="zb-field-block"
        style={{ gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault()
          if (token.trim() !== "") onConnect(token.trim())
        }}
      >
        <p className="zb-muted">{t("connectors.tokenWhy", { name: entry.name })}</p>
        <Field autoFocus type="password" label={t("connectors.token", { name: entry.name })} placeholder={t("connectors.tokenPaste")} value={token} onChange={setToken} />
        {entry.tokenUrl && (
          <Button variant="ghost" size="sm" onPress={() => void shell.openUrl(entry.tokenUrl!)} data-testid={`token-make-${entry.id}`}>
            <ExternalLink size={14} aria-hidden />
            {t("connectors.createToken")}
          </Button>
        )}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" size="sm" isDisabled={token.trim() === ""} data-testid={`token-go-${entry.id}`}>{t("connectors.connect")}</Button>
        </div>
      </form>
    </Dialog>
  )
}

/** "Add a custom connector": any MCP server, local (a command) or remote (a URL), its name, the environment it needs (secrets go to the system keychain). */
function CustomDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (c: NewConnector) => void }) {
  const [form, setForm] = useState<NewConnector>({ kind: "local", name: "", target: "", env: "" })
  const [pasteNote, setPasteNote] = useState<{ ok: boolean; text: string } | undefined>()
  const kind = form.kind
  const set = (change: Partial<NewConnector>) => setForm((f) => ({ ...f, ...change }))
  const paste = async () => {
    let text = ""
    try {
      text = await navigator.clipboard.readText()
    } catch {
      // No clipboard access: the same refusal as a copy that is not JSON.
    }
    const found = parsePasted(text)
    if (found) {
      setForm(found)
      setPasteNote({ ok: true, text: t("mcp.pasteFilled") })
    } else setPasteNote({ ok: false, text: t("mcp.pasteBad") })
  }
  const secrets: { label: string } | undefined = kind === "local" ? { label: t("mcp.env") } : kind === "key" ? { label: t("mcp.headers") } : undefined
  const ready = form.name.trim() !== "" && form.target.trim() !== ""
  const authKind: Record<string, Kind> = { none: "open", key: "key", oauth: "oauth" }
  return (
    <Dialog title={t("settings.addCustom")} isOpen onClose={onClose} width={560}>
      <div className="zb-field-block" style={{ gap: 12 }}>
        <div className="zb-actions" style={{ justifyContent: "space-between" }}>
          <Segmented
            label={t("mcp.type")}
            options={[{ id: "local", label: t("mcp.local") }, { id: "remote", label: t("mcp.remote") }]}
            value={isRemote(kind) ? "remote" : "local"}
            onChange={(id) => set({ kind: id === "local" ? "local" : kind === "local" ? "open" : kind })}
          />
          <Button variant="ghost" size="sm" onPress={() => void paste()} data-testid="mcp-paste-json"><ClipboardPaste size={16} aria-hidden />{t("mcp.pasteJson")}</Button>
        </div>
        {pasteNote && <span className={pasteNote.ok ? "zb-muted" : "zb-error"} role={pasteNote.ok ? "status" : "alert"}>{pasteNote.text}</span>}
        <Field autoFocus label={t("mcp.name")} placeholder={t("mcp.namePlaceholder")} value={form.name} onChange={(name) => set({ name })} />
        <Field label={isRemote(kind) ? t("mcp.url") : t("mcp.command")} placeholder={isRemote(kind) ? t("mcp.urlExample") : t("mcp.commandHint")} value={form.target} onChange={(target) => set({ target })} />
        {isRemote(kind) && (
          <div className="zb-field-block">
            <span className="zr-field-label">{t("mcp.auth")}</span>
            <Segmented
              label={t("mcp.auth")}
              options={[{ id: "none", label: t("mcp.authNone") }, { id: "key", label: t("mcp.authKey") }, { id: "oauth", label: t("mcp.authOauth") }]}
              value={kind === "key" ? "key" : kind === "oauth" ? "oauth" : "none"}
              onChange={(id) => set({ kind: authKind[id]! })}
            />
          </div>
        )}
        {kind === "oauth" && <span className="zb-muted">{t("mcp.oauthHint")}</span>}
        {secrets && <Field multiline label={secrets.label} placeholder={t("mcp.envHint")} value={form.env} onChange={(env) => set({ env })} />}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button variant="ghost" size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button variant="primary" size="sm" isDisabled={!ready} onPress={() => onAdd({ ...form, name: form.name.trim(), target: form.target.trim() })} data-testid="mcp-create">{t("mcp.add")}</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** Your accounts: the person's own accounts that are not connectors (Google Calendar): Connect or Disconnect, and the Google client. */
function YourAccounts({ onError }: { onError: (text: string) => void }): ReactNode {
  const google = useResource(engine.settingsB.google)
  const [editing, setEditing] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const reload = google.reload
  // After the sign-in opens in the browser, look again until the account is there (2 s, up to 5 minutes).
  useEffect(() => {
    if (!waiting) return
    let tries = 0
    const timer = setInterval(() => {
      tries += 1
      reload()
      if (tries >= SIGN_IN_TRIES) setWaiting(false)
    }, SIGN_IN_EVERY_MS)
    return () => clearInterval(timer)
  }, [waiting, reload])
  useEffect(() => {
    if (waiting && google.state.kind === "ready" && google.state.data.connected) setWaiting(false)
  }, [waiting, google.state])
  const account = google.state.kind === "ready" ? google.state.data : undefined
  const connect = () =>
    engine.settingsB.googleConnect().then(
      ({ authorizeUrl }) => {
        void shell.openUrl(authorizeUrl)
        setWaiting(true)
      },
      (e: unknown) => {
        console.error("google", e)
        // No client yet: the person sets it up first.
        setEditing(true)
      }
    )
  const disconnect = () => void engine.settingsB.googleDisconnect().then(reload, () => onError(t("connectors.failed")))
  const label = account?.connected ? (account.email ? `${t("agenda.google")} · ${account.email}` : t("agenda.google")) : t("agenda.google")
  return (
    <SettingsGroup title={t("connectors.yourAccounts")}>
      <SettingRow
        lead={<Calendar size={20} aria-hidden />}
        title={label}
        control={
          <>
            <Button variant="ghost" size="sm" onPress={() => setEditing(true)} data-testid="google-client">{t("google.client")}</Button>
            {account?.connected ? (
              <Button size="sm" onPress={disconnect} data-testid="google-disconnect">{t("connectors.disconnect")}</Button>
            ) : (
              <Button size="sm" isDisabled={waiting} onPress={() => void connect()} data-testid="google-connect">{waiting ? t("connectors.waiting") : t("connectors.connect")}</Button>
            )}
          </>
        }
      />
      {editing && <GoogleClientDialog onClose={() => setEditing(false)} onSaved={reload} />}
    </SettingsGroup>
  )
}

/** The Google OAuth client the person sets, changes or removes (a team's applies to everyone). */
function GoogleClientDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const info = useResource(engine.settingsB.googleClient)
  return (
    <Dialog title={t("google.setupTitle")} isOpen onClose={onClose} width={520}>
      <Loaded resource={info.state} reload={info.reload}>
        {(c) => <GoogleClientForm info={c} onClose={onClose} onSaved={() => (onSaved(), info.reload())} />}
      </Loaded>
    </Dialog>
  )
}

function GoogleClientForm({ info, onClose, onSaved }: { info: { configured: boolean; clientId: string | null; redirectUri: string; fromEnv: boolean; team: boolean; canEdit: boolean }; onClose: () => void; onSaved: () => void }) {
  const [clientId, setClientId] = useState(info.clientId ?? "")
  const [secret, setSecret] = useState("")
  const [error, setError] = useState<string | undefined>()
  const save = () =>
    engine.settingsB.setGoogleClient(clientId.trim(), secret.trim() === "" ? undefined : secret.trim()).then(
      () => (onSaved(), onClose()),
      () => setError(t("google.saveFailed"))
    )
  const clear = () => engine.settingsB.clearGoogleClient().then(() => (onSaved(), onClose()), () => setError(t("google.saveFailed")))
  if (!info.canEdit) return <p className="zb-muted">{t("google.askAdmin")}</p>
  return (
    <div className="zb-field-block" style={{ gap: 12 }}>
      <p className="zb-muted">{info.team ? t("google.setupLedeTeam") : t("google.setupLede")}</p>
      <Field autoFocus label={t("google.clientId")} value={clientId} onChange={setClientId} isDisabled={info.fromEnv} />
      <Field type="password" label={t("google.clientSecret")} value={secret} onChange={setSecret} isDisabled={info.fromEnv} />
      <div className="zb-field-block">
        <span className="zb-muted">{t("google.redirect")}</span>
        <span className="zb-mono">{info.redirectUri}</span>
      </div>
      {error && <span className="zb-error" role="alert">{error}</span>}
      <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
        {info.configured && !info.fromEnv && <Button variant="ghost" onPress={() => void clear()}>{t("common.remove")}</Button>}
        <Button onPress={onClose}>{t("common.cancel")}</Button>
        <Button variant="primary" isDisabled={info.fromEnv || clientId.trim() === ""} onPress={() => void save()}>{t("common.save")}</Button>
      </div>
    </div>
  )
}
