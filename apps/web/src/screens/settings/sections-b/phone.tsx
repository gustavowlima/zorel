// Settings › Phone (ported from apps/desktop/src/screens/settings/phone.rs): the person's connected devices with
// Disconnect, an empty state, and one action, "Connect new device". It opens a dialog that asks the device's name, then
// shows a QR this computer makes (a team server's device signs it through the shell; without a team server this
// computer's own phone link makes it on its network address), the code typed by hand as the fallback, and waits for the
// phone: while it shows, the devices are read every 3 s and a new one means the phone got in. Without an address a
// phone reaches, the dialog says what is missing.
import { formatAge, t } from "@zorel/i18n"
import { Button, Dialog, Field, SettingsGroup, Note, SettingRow, cx, SkeletonRows, DialogActions } from "@zorel/ui"
import { Check, Laptop, Plus, Smartphone } from "@zorel/icons"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { platformText } from "../../../platform/messages"
import { useResource } from "../../../state/resource"
import { clock, dayMonth, time } from "./format"
import { expired, isPhone, mine, newDevice, pairFailure, phoneAddress, qrRuns, waiting } from "./rules/phone"
import { shell } from "./shell"
import type { DeviceRow, PairingAnswer } from "./types"
import { MONO } from "../parts"
import { Actions, Column, FieldBlock, Lede, LinkButton, Muted, Status, useConfirm } from "./ui"
import { Failed } from "../../../components/loaded"

/** How often the devices are read while the QR waits for the phone. */
export const POLL_MS = 3000

type Pairing = { kind: "loading" } | { kind: "ready"; answer: PairingAnswer } | { kind: "failed" } | { kind: "noAddress" }

/** The QR as dark squares on a white tile, so it reads on the dark theme. Faded (and labelled) once it ended. */
export function QrTile({ text, faded = false, overlay, label = t("phone.qrAlt"), className }: { text: string; faded?: boolean; overlay?: string; label?: string; className?: string }) {
  const qr = useMemo(() => qrRuns(text), [text])
  if (!qr) return null
  return (
    <div className={cx("relative size-35 flex-none rounded-card bg-on-accent p-3 [&_svg]:block [&_svg]:size-full", faded && "[&_svg]:opacity-15", className)} role="img" aria-label={label} data-testid="phone-qr">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" aria-hidden>
        {qr.runs.map(([x, y, n]) => (
          <rect key={`${x}-${y}`} x={x} y={y} width={n} height={1.02} fill="var(--color-bg-frame)" />
        ))}
      </svg>
      {overlay && <span className="absolute inset-0 flex items-center justify-center text-center text-lead font-semibold text-frame">{overlay}</span>}
    </div>
  )
}

/** What tells two devices apart: model and system, when it was made and last used. */
export function pairedHint(d: DeviceRow, now: number): string {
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
    if (devices.state.kind === "loading" || !ready) return <SkeletonRows count={2} lines={1} label={t("common.loading")} />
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
              lead={<span className={cx("inline-flex size-8.5 flex-none items-center justify-center rounded-item bg-control text-fg-secondary", isNew && "text-accent")}><Icon size={20} aria-hidden /></span>}
              title={d.name}
              hint={pairedHint(d, now)}
              control={
                d.id === here ? (
                  <span className="inline-flex items-center gap-1.5 text-label">{t("phone.thisComputer")}</span>
                ) : (
                  <>
                    <Status tone="ok" icon={<Check size={16} aria-hidden />}>{t("settings.phone.status")}</Status>
                    <Button size="sm" aria-label={t("phone.disconnectName", { name: d.name })} onPress={() => revoke(d)}>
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
    <Column>
      <Lede>{t("phone.intro")}</Lede>
      {!platform.supports("teamPairing") && <Note>{platformText("needsDevice")}</Note>}
      {connected && <Muted className="block" role="status">{t("phone.connected", { name: connected.name })}</Muted>}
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
    </Column>
  )
}

export function NewDeviceDialog({ here, local, known, pairWith, onClose, onJoined }: { here: string | null; local: boolean; known: readonly DeviceRow[]; /** How the code is made when this computer can't sign it (a browser: with the password). */ pairWith?: (name: string | null) => Promise<PairingAnswer>; onClose: () => void; onJoined: (d: DeviceRow) => void }) {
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
      const answer = pairWith ? await pairWith(asked) : local ? await engine.settingsB.phonePairing(asked) : await shell.teamPairing(asked)
      if (before) knownIds.current = new Set(before.devices.map((d) => d.id))
      setPairing({ kind: "ready", answer })
    } catch (error) {
      setPairing({ kind: pairFailure(error) === "noAddress" ? "noAddress" : "failed" })
    }
  }, [local, name, pairWith])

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
          className="flex flex-col gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            void pair()
          }}
        >
          <Field autoFocus label={t("phone.nameLabel")} description={t("phone.nameHint")} placeholder={t("phone.namePlaceholder")} value={name} onChange={setName} />
          <DialogActions className="mt-4">
            <Button onPress={onClose}>{t("common.cancel")}</Button>
            <Button type="submit" variant="primary">{t("phone.next")}</Button>
          </DialogActions>
        </form>
      )
    }
    return (
      <>
        {pairing.kind === "noAddress" && <Note>{t("phone.noAddress")}</Note>}
        {pairing.kind === "failed" && (
          <Actions className="justify-between">
            <Muted>{t("phone.failed")}</Muted>
            <Button size="sm" onPress={() => void pair()}>{t("common.retry")}</Button>
          </Actions>
        )}
        {pairing.kind === "loading" && <div className="size-35 rounded-card bg-control" role="status" aria-label={t("phone.loading")} />}
        {pairing.kind === "ready" && <PairingCard answer={pairing.answer} now={now} typing={typing} onType={() => setTyping(true)} onNew={() => void pair()} />}
        <DialogActions>
          <Button onPress={onClose}>{t("common.cancel")}</Button>
        </DialogActions>
      </>
    )
  }

  return (
    <Dialog title={t("phone.newDevice")} isOpen onClose={onClose} size="lg">
      {body()}
    </Dialog>
  )
}

function PairingCard({ answer, now, typing, onType, onNew }: { answer: PairingAnswer; now: number; typing: boolean; onType: () => void; onNew: () => void }) {
  const ended = expired(answer, now)
  const validUntil = (answer.expiresAt ?? 0) > 0 && !ended ? t("settings.phone.valid", { time: clock(answer.expiresAt!) }) : undefined
  const steps = [t("phone.step1"), t("settings.phone.step2"), t("phone.step3")]
  return (
    <FieldBlock className="gap-4">
      <div className="flex flex-wrap items-center gap-6">
        {answer.qr && <QrTile text={answer.qr} faded={ended} overlay={ended ? t("phone.expired") : undefined} />}
        <FieldBlock className="min-w-50 flex-1 gap-5">
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {steps.map((text, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list of three numbered steps
              <li key={i} className="flex items-center gap-3 text-body text-fg-secondary"><span className="inline-flex size-5.5 flex-none items-center justify-center rounded-full bg-control text-small font-semibold text-fg">{i + 1}</span>{text}</li>
            ))}
          </ol>
          <Actions className="justify-between">
            <Muted>{validUntil}</Muted>
            <Button size="sm" variant={ended ? "primary" : "ghost"} onPress={onNew}>{t("phone.newQr")}</Button>
          </Actions>
        </FieldBlock>
      </div>
      {typing ? (
        <FieldBlock className="border-t border-border pt-3">
          <Muted>{`${t("phone.address")} · ${phoneAddress(answer) ?? ""}`}</Muted>
          <Actions>
            <span className={cx(MONO, "text-title")}>{answer.code}</span>
            <Button size="sm" variant="ghost" onPress={() => void shell.copy(answer.code)}>{t("people.copyCode")}</Button>
            {answer.link && <Button size="sm" variant="ghost" onPress={() => void shell.copy(answer.link!)}>{t("people.copyInvite")}</Button>}
          </Actions>
        </FieldBlock>
      ) : (
        <LinkButton className="self-start" onClick={onType}>{t("phone.typeInstead")}</LinkButton>
      )}
    </FieldBlock>
  )
}
