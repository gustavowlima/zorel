// Settings › Phone (ported from apps/desktop/src/screens/settings/phone.rs): the person's connected devices with
// Disconnect, an empty state, and one action, "Connect new device". It opens a dialog that asks the device's name, then
// shows a QR this computer makes (a team server's device signs it through the shell; without a team server this
// computer's own phone link makes it on its network address), the code typed by hand as the fallback, and waits for the
// phone: while it shows, the devices are read every 3 s and a new one means the phone got in. Without an address a
// phone reaches, the dialog says what is missing.
import { formatAge, t } from "@zorel/i18n"
import { Button, Dialog, Field, SettingsGroup, Note, SettingRow } from "@zorel/ui"
import { Check, Laptop, Plus, Smartphone } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { platformText } from "../../../platform/messages"
import { useResource } from "../../../state/resource"
import { clock, dayMonth, time } from "./format"
import { expired, isPhone, mine, newDevice, pairFailure, phoneAddress, qrRuns, waiting } from "./rules/phone"
import { shell } from "./shell"
import type { DeviceRow, PairingAnswer } from "./types"
import { Status, useConfirm } from "./ui"
import { Failed, Loading } from "../../../components/loaded"

/** How often the devices are read while the QR waits for the phone. */
export const POLL_MS = 3000

type Pairing = { kind: "loading" } | { kind: "ready"; answer: PairingAnswer } | { kind: "failed" } | { kind: "noAddress" }

/** The QR as dark squares on a white tile, so it reads on the dark theme. Faded (and labelled) once it ended. */
function QrTile({ text, faded, overlay }: { text: string; faded: boolean; overlay?: string }) {
  const qr = useMemo(() => qrRuns(text), [text])
  if (!qr) return null
  return (
    <div className={`zb-qr-tile${faded ? " zb-qr-faded" : ""}`} role="img" aria-label={t("phone.qrAlt")} data-testid="phone-qr">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" aria-hidden>
        {qr.runs.map(([x, y, n]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={n} height={1.02} fill="var(--color-bg-frame)" />
        ))}
      </svg>
      {overlay && <span className="zb-qr-over">{overlay}</span>}
    </div>
  )
}

function deviceHint(d: DeviceRow, now: number): string {
  const when =
    d.createdAt && d.usedAt
      ? t("settings.phone.meta", { date: dayMonth(d.createdAt, now), when: formatAge(d.usedAt, now) })
      : d.createdAt
        ? t("settings.phone.since", { date: dayMonth(d.createdAt, now) })
        : d.usedAt
          ? t("phone.used", { when: time(d.usedAt, now) })
          : ""
  // The model and system first, then when it was made and last used: what the person needs to tell phones apart.
  return [d.model, d.os, when].filter((x): x is string => !!x).join(" · ")
}

export default function Phone() {
  // A team server (the browser's engine always is one) lists the person's devices at /api/devices; the desktop's own phone link serves
  // phones at /api/phone/devices. `here` is this computer's device on a team server (none in a browser or in desktop mode).
  // HACK: until the shell has `team_device` / `is_team_server`, a failure reads as desktop mode.
  const [mode, setMode] = useState<{ team: boolean; here: string | null } | undefined>(undefined)
  useEffect(() => {
    let live = true
    Promise.all([shell.isTeamServer().catch(() => false), shell.teamDevice().catch(() => null)]).then(([team, here]) => live && setMode({ team, here }))
    return () => {
      live = false
    }
  }, [])
  const here = mode?.here
  const local = mode ? !mode.team : false
  const ready = mode !== undefined

  const devices = useResource(() => (ready ? engine.settingsB.devices(local) : new Promise<never>(() => {})), [])
  const reload = devices.reload
  useEffect(() => {
    if (ready) reload()
  }, [ready, local, reload])

  const [connected, setConnected] = useState<DeviceRow | undefined>(undefined)
  const [open, setOpen] = useState(false)
  const [ask, confirm] = useConfirm()

  const revoke = (d: DeviceRow) =>
    ask({
      title: t("settings.phone.disconnectTitle", { name: d.name }),
      body: t("settings.phone.disconnectBody"),
      action: t("phone.disconnect"),
      onConfirm: () => void engine.settingsB.revokeDevice(d.id, local).then(reload, reload)
    })

  const rows = () => {
    if (devices.state.kind === "failed") return <Note>{t("common.loadFailed")}</Note>
    if (devices.state.kind === "loading" || !ready) return <Loading />
    const now = Date.now()
    const list = mine(devices.state.data.devices, here ?? null)
    return (
      <>
        {list.map((d) => {
          const isNew = connected?.id === d.id
          const Icon = isPhone(d) ? Smartphone : Laptop
          return (
            <SettingRow
              key={d.id}
              lead={<span className={`zb-tile${isNew ? " zb-tile-new" : ""}`}><Icon size={20} aria-hidden /></span>}
              title={d.name}
              hint={deviceHint(d, now)}
              control={
                d.id === here ? (
                  <span className="zb-status">{t("phone.thisComputer")}</span>
                ) : (
                  <>
                    <Status tone="ok" icon={<Check size={14} aria-hidden />}>{t("settings.phone.status")}</Status>
                    <Button variant="danger" size="sm" aria-label={t("phone.disconnectName", { name: d.name })} onPress={() => revoke(d)}>
                      {t("phone.disconnect")}
                    </Button>
                  </>
                )
              }
            />
          )
        })}
        {list.every((d) => d.id === here) && <Note>{t("phone.none")}</Note>}
      </>
    )
  }

  return (
    <div className="zb-section">
      <p className="zb-hint">{t("phone.intro")}</p>
      {!platform.supports("teamPairing") && <Note>{platformText("needsDevice")}</Note>}
      {connected && <p className="zb-muted" role="status">{t("phone.connected", { name: connected.name })}</p>}
      <SettingsGroup
        title={t("phone.devices")}
        action={
          <Button variant="ghost" size="sm" isDisabled={!ready || !platform.supports("teamPairing")} onPress={() => setOpen(true)}>
            <Plus size={16} aria-hidden />
            {t("phone.newDevice")}
          </Button>
        }
      >
        {devices.state.kind === "failed" ? <Failed onRetry={reload} /> : rows()}
      </SettingsGroup>
      {open && (
        <NewDeviceDialog
          here={here ?? null}
          local={local}
          known={devices.state.kind === "ready" ? devices.state.data.devices : []}
          onClose={() => setOpen(false)}
          onJoined={(device) => {
            setConnected(device)
            setOpen(false)
            reload()
          }}
        />
      )}
      {confirm}
    </div>
  )
}

function NewDeviceDialog({ here, local, known, onClose, onJoined }: { here: string | null; local: boolean; known: readonly DeviceRow[]; onClose: () => void; onJoined: (d: DeviceRow) => void }) {
  const [name, setName] = useState("")
  const [pairing, setPairing] = useState<Pairing | undefined>(undefined)
  const [typing, setTyping] = useState(false)
  const [now, setNow] = useState(Date.now())
  const knownIds = useRef<Set<string>>(new Set(known.map((d) => d.id)))
  const pairingRef = useRef<Pairing | undefined>(undefined)
  pairingRef.current = pairing

  // A new QR, and the devices as they are now, to tell the phone that reads it.
  const pair = useCallback(async () => {
    setPairing({ kind: "loading" })
    const asked = name.trim() === "" ? null : name.trim()
    try {
      const before = await engine.settingsB.devices(local).catch(() => undefined)
      const answer = local ? await engine.settingsB.phonePairing(asked) : await shell.teamPairing(asked)
      if (before) knownIds.current = new Set(before.devices.map((d) => d.id))
      setPairing({ kind: "ready", answer })
    } catch (error) {
      setPairing({ kind: pairFailure(error) === "noAddress" ? "noAddress" : "failed" })
    }
  }, [local, name])

  // Every 3 s while the QR waits: who's connected now. The dialog closing stops it.
  const answer = pairing?.kind === "ready" ? pairing.answer : undefined
  useEffect(() => {
    if (!answer) return
    let live = true
    const timer = setInterval(() => {
      const at = Date.now()
      setNow(at) // the "valid until" may have passed
      if (!waiting(answer, undefined, at)) return
      engine.settingsB.devices(local).then(
        (list) => {
          const joined = live ? newDevice(knownIds.current, list.devices, here, local) : undefined
          if (joined) onJoined(joined)
        },
        () => {} // the next pass asks again
      )
    }, POLL_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [answer, here, local, onJoined])

  const body = () => {
    if (!pairing) {
      return (
        <form
          className="zb-field-block"
          onSubmit={(e) => {
            e.preventDefault()
            void pair()
          }}
        >
          <Field autoFocus label={t("phone.nameLabel")} description={t("phone.nameHint")} placeholder={t("phone.namePlaceholder")} value={name} onChange={setName} />
          <div className="zb-actions" style={{ justifyContent: "flex-end", marginTop: 16 }}>
            <Button onPress={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary">{t("phone.next")}</Button>
          </div>
        </form>
      )
    }
    return (
      <>
        {pairing.kind === "noAddress" && <Note>{t("phone.noAddress")}</Note>}
        {pairing.kind === "failed" && (
          <div className="zb-actions" style={{ justifyContent: "space-between" }}>
            <span className="zb-muted">{t("phone.failed")}</span>
            <Button size="sm" onPress={() => void pair()}>{t("common.retry")}</Button>
          </div>
        )}
        {pairing.kind === "loading" && <div className="zb-qr-load" role="status" aria-label={t("phone.loading")} />}
        {pairing.kind === "ready" && <PairingCard answer={pairing.answer} now={now} typing={typing} onType={() => setTyping(true)} onNew={() => void pair()} />}
        <div className="zb-actions" style={{ justifyContent: "flex-end" }}>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
        </div>
      </>
    )
  }

  return (
    <Dialog title={t("phone.newDevice")} isOpen onClose={onClose} width={560}>
      {body()}
    </Dialog>
  )
}

function PairingCard({ answer, now, typing, onType, onNew }: { answer: PairingAnswer; now: number; typing: boolean; onType: () => void; onNew: () => void }) {
  const ended = expired(answer, now)
  const validUntil = (answer.expiresAt ?? 0) > 0 && !ended ? t("settings.phone.valid", { time: clock(answer.expiresAt!) }) : undefined
  const steps = [t("phone.step1"), t("settings.phone.step2"), t("phone.step3")]
  return (
    <div className="zb-field-block" style={{ gap: 16 }}>
      <div className="zb-qr">
        {answer.qr && <QrTile text={answer.qr} faded={ended} overlay={ended ? t("phone.expired") : undefined} />}
        <div className="zb-field-block" style={{ flex: 1, minWidth: 200, gap: 20 }}>
          <ol className="zb-steps">
            {steps.map((text, i) => (
              <li key={i} className="zb-step"><span className="zb-step-n">{i + 1}</span>{text}</li>
            ))}
          </ol>
          <div className="zb-actions" style={{ justifyContent: "space-between" }}>
            <span className="zb-muted">{validUntil}</span>
            <Button size="sm" variant={ended ? "primary" : "ghost"} onPress={onNew}>{t("phone.newQr")}</Button>
          </div>
        </div>
      </div>
      {typing ? (
        <div className="zb-field-block" style={{ borderTop: "1px solid var(--color-border)", paddingTop: 12 }}>
          <span className="zb-muted">{`${t("phone.address")} · ${phoneAddress(answer) ?? ""}`}</span>
          <div className="zb-actions">
            <span className="zb-code">{answer.code}</span>
            <Button size="sm" variant="ghost" onPress={() => void shell.copy(answer.code)}>{t("people.copyCode")}</Button>
            {answer.link && <Button size="sm" variant="ghost" onPress={() => void shell.copy(answer.link!)}>{t("people.copyInvite")}</Button>}
          </div>
        </div>
      ) : (
        <button type="button" className="zb-linklike" style={{ alignSelf: "flex-start" }} onClick={onType}>{t("phone.typeInstead")}</button>
      )}
    </div>
  )
}
