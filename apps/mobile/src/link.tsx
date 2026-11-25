// The phone's one link to its team, shared by every screen: the saved device, a session, one live connection and what
// every screen reads from it (each chat's status, the agents, which lists changed). In the background the socket
// closes; back in front it opens again with a fresh session and every screen subscribes again (the snapshot replaces
// what it held). A session is renewed a little before its hour ends by reconnecting with the new bearer.
// The team server also ends sockets on its own (cuts.ts): the browser and terminals report the code here; the
// conversation's socket is cut without one, so when it drops the link asks the server again (a renewed session
// reconnects, a removed phone shows as removed).
import type { Agent } from "@zorel/contracts"
import type { ChatStatus } from "@zorel/contracts/events"
import type { TeamMember, TeamView } from "@zorel/contracts/routes"
import { t } from "@zorel/i18n"
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import { AppState } from "react-native"
import { forgetDevice, loadDevice, saveDevice } from "./device-store.ts"
import type { Cut } from "./cuts.ts"
import { connect, type Live, type LinkState } from "./live.ts"
import { type Device, type Fetch, PairingError, type PairingErrorCode, serverInfo } from "./pairing.ts"
import { registerPush } from "./push.ts"
import { isRelayDevice, relayBaseOf } from "./relay.ts"
import { dropSession, fetchFor, getTeam, listAgents, session, sessionToken } from "./server.ts"

const RENEW_BEFORE = 90_000
const RETRY_AFTER = 5_000

// The team behind the server: its name (else the address), and on a team server who I am and its people. On a local
// server `me` is undefined and `people` empty: channels are private and nothing names a person.
export type LinkTeam = { readonly name: string; readonly me: string | undefined; readonly people: ReadonlyArray<TeamMember> }

type LinkValue = {
  readonly device: Device | null | undefined // undefined: still reading the keychain; null: not connected yet
  readonly team: LinkTeam
  readonly live: Live | null
  readonly state: LinkState
  readonly removed: boolean // the team no longer accepts this phone
  readonly problem: PairingErrorCode | undefined // the session couldn't open (the clock, no network)
  readonly statuses: Readonly<Record<string, ChatStatus>>
  readonly agents: ReadonlyArray<Agent>
  readonly chatsChanged: number // goes up when someone changed the chat list
  readonly signIn: (d: Device) => Promise<void>
  readonly forget: () => Promise<void>
  readonly report: (e: unknown) => void // a request failed: a removed phone shows as removed
  readonly cut: (c: Cut) => void // a socket was ended by the server, with its reason
}

const Ctx = createContext<LinkValue | null>(null)

export function useLink(): LinkValue {
  const v = useContext(Ctx)
  if (!v) throw new Error("useLink outside LinkProvider")
  return v
}

// The name a screen shows for the computer or team a phone reaches: a team's name, "your computer" for a computer
// reached through the relay (its address is not for people), otherwise the address without the scheme and the path.
export const teamOf = (d: Pick<Device, "server" | "team">) =>
  d.team || (relayBaseOf(d.server) ? t("mobile.connect.doneComputer") : d.server.replace(/^https?:\/\//, "").replace(/\/s\/.*$/, ""))

export function LinkProvider({ children }: { children: ReactNode }) {
  const [device, setDevice] = useState<Device | null | undefined>(undefined)
  const [front, setFront] = useState(AppState.currentState !== "background")
  const [generation, setGeneration] = useState(0)
  const [live, setLive] = useState<Live | null>(null)
  const [state, setState] = useState<LinkState>("connecting")
  const [removed, setRemoved] = useState(false)
  // A phone that never got live (a pairing that did not really finish) forgets its computer after a few failed tries,
  // instead of retrying forever.
  const everLive = useRef(false)
  const failures = useRef(0)
  const [problem, setProblem] = useState<PairingErrorCode | undefined>(undefined)
  const [statuses, setStatuses] = useState<Readonly<Record<string, ChatStatus>>>({})
  const [agents, setAgents] = useState<ReadonlyArray<Agent>>([])
  const [teamView, setTeamView] = useState<TeamView | undefined>(undefined)
  const [chatsChanged, setChatsChanged] = useState(0)
  const deviceRef = useRef(device)
  deviceRef.current = device
  const liveRef = useRef(live)
  liveRef.current = live
  // Which phone and team: a new name for the team changes the device but not the connection.
  const key = device ? `${device.server} ${device.deviceId}` : ""

  useEffect(() => {
    loadDevice().then((d) => setDevice(d ?? null))
    const sub = AppState.addEventListener("change", (s) => setFront(s === "active" || s === "inactive"))
    return () => sub.remove()
  }, [])

  const report = useCallback((e: unknown) => {
    if (e instanceof PairingError && e.code === "signed_out") setRemoved(true)
  }, [])

  // The connection: opened in front with a session, closed in the background, renewed before the session ends.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` and `generation` reconnect on purpose (another phone, renewal, retry)
  useEffect(() => {
    const device = deviceRef.current
    if (!device || !front || removed) return
    let cancelled = false
    let current: Live | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    setState(liveRef.current ? "reconnecting" : "connecting")
    session(device).then(
      (s) => {
        if (cancelled) return
        setProblem(undefined)
        // A drop after being live: the server may have cut it (session over, phone removed, access changed). Asking
        // again renews an ended session (then reconnect with it) or finds the phone removed.
        let wasLive = false
        const probe = () =>
          listAgents(device).then(
            () => {
              if (!cancelled && sessionToken() !== s.token) setGeneration((g) => g + 1)
            },
            (e: unknown) => {
              if (!cancelled && e instanceof PairingError && e.code === "signed_out") setRemoved(true)
            }
          )
        current = connect(device, s.token, (st) => {
          if (cancelled) return
          setState(st)
          if (st === "live") {
            wasLive = true
            everLive.current = true
            failures.current = 0
          }
          else if (wasLive) {
            wasLive = false
            void probe()
          }
        })
        setLive(current)
        timer = setTimeout(() => {
          dropSession()
          setGeneration((g) => g + 1)
        }, Math.max(RETRY_AFTER, s.expiresAt - Date.now() - RENEW_BEFORE))
      },
      (e: unknown) => {
        if (cancelled) return
        if (e instanceof PairingError && e.code === "signed_out") return setRemoved(true)
        failures.current += 1
        // Not for a relay device: its sign-in (the sealed hello) says signed_out when the desktop forgot it, so a failure
        // here is the desktop being off or out of reach, and it is kept.
        if (!everLive.current && failures.current >= 3 && !isRelayDevice(device)) {
          void forgetDevice()
          setDevice(null)
          return
        }
        setProblem(e instanceof PairingError ? e.code : "unreachable")
        setState("reconnecting")
        timer = setTimeout(() => setGeneration((g) => g + 1), RETRY_AFTER)
      }
    )
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      // Closed (background, renewal, another phone): screens drop their streams and subscribe again on the next one.
      if (current) {
        current.close()
        setLive(null)
      }
    }
  }, [key, front, removed, generation])

  // What every screen reads from the connection.
  useEffect(() => {
    const device = deviceRef.current
    if (!live || !device) return
    const loadAgents = () => listAgents(device).then(setAgents, report)
    const loadTeam = () => getTeam(device).then(setTeamView, report)
    loadAgents()
    loadTeam()
    const stopStatuses = live.statuses((s) => setStatuses((all) => ({ ...all, [s.chatId]: s })))
    const stopChanges = live.changes((c) => {
      if (c.list === "agents" || c.list === "teams") loadAgents()
      if (c.list === "teams") loadTeam()
      if (c.list === "chats") setChatsChanged((n) => n + 1)
    })
    // The team's name, if its admin set or changed it.
    serverInfo(device.server, fetchFor(device) as unknown as Fetch).then(
      (info) => {
        const now = deviceRef.current
        if (now && info.name && info.name !== now.team) {
          const named = { ...now, team: info.name }
          setDevice(named)
          saveDevice(named)
        }
      },
      () => {}
    )
    return () => {
      stopStatuses()
      stopChanges()
    }
  }, [live, report])

  // Paired (just now or at start): hand the computer the push token (once per device and token), and again whenever
  // the OS changes it. Only another device id runs it again, not a new name for the team.
  const deviceId = device?.deviceId
  useEffect(() => {
    const d = deviceRef.current
    if (!deviceId || !d) return
    const stopping = registerPush(d)
    return () => void stopping.then((stop) => stop())
  }, [deviceId])

  const cut = useCallback((c: Cut) => {
    if (c === "device_removed") return setRemoved(true)
    if (c === "session_ended") dropSession()
    if (c === "access_changed") setChatsChanged((n) => n + 1)
    setGeneration((g) => g + 1)
  }, [])

  const signIn = useCallback(async (d: Device) => {
    dropSession()
    await saveDevice(d)
    setRemoved(false)
    setProblem(undefined)
    setStatuses({})
    setAgents([])
    setTeamView(undefined)
    setDevice(d)
  }, [])

  const forget = useCallback(async () => {
    live?.close()
    dropSession()
    await forgetDevice()
    setLive(null)
    setStatuses({})
    setAgents([])
    setTeamView(undefined)
    setRemoved(false)
    setDevice(null)
  }, [live])

  const team = useMemo<LinkTeam>(() => ({ name: device ? teamOf(device) : "", me: teamView?.me.id, people: teamView?.members ?? [] }), [device, teamView])
  const value = useMemo<LinkValue>(
    () => ({ device, team, live, state, removed, problem, statuses, agents, chatsChanged, signIn, forget, report, cut }),
    [device, team, live, state, removed, problem, statuses, agents, chatsChanged, signIn, forget, report, cut]
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
