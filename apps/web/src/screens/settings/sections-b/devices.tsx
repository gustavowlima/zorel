// Settings › Devices (a team server only): the computers and phones that sign in, and "connect another computer". Apart from
// Team (the people): nobody has a password, a person is their devices, each with its own key.
import { t } from "@zorel/i18n"
import { Button, Dialog, Field, IconButton, Menu, Note, SettingRow, SettingsGroup, usePhone } from "@zorel/ui"
import { Check, Close, Laptop, Plus, Smartphone } from "@zorel/icons"
import { useEffect, useMemo, useState } from "react"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { errorBody } from "../../../state/error-body"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { PageControls } from "../../../shell/top-bar"
import { CodeDialog, type Shown } from "./code-dialog"
import { NewDeviceDialog, pairedHint } from "./phone"
import { deviceHint, deviceName } from "./rules/team"
import { shell } from "./shell"
import { Actions, Column, Lede, Muted, Status, useConfirm } from "./ui"

export default function Devices() {
  const phone = usePhone()
  const data = useResource(() => Promise.all([engine.settingsB.team(), engine.settingsB.devices(false)]))
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState<Shown | undefined>()
  const [phoneOpen, setPhoneOpen] = useState(false)
  // A browser holds no device key, so a code for another device asks for the password again (the gate), then goes on with it.
  const [gate, setGate] = useState<"phone" | "computer" | undefined>()
  const [password, setPassword] = useState("")
  const pairWith = useMemo(() => (password ? (name: string | null) => engine.settingsB.pairWithPassword(password, name) : undefined), [password])
  const [thisDevice, setThisDevice] = useState<string | null>(null)
  const [origin, setOrigin] = useState("")
  const [ask, confirm] = useConfirm()
  useEffect(() => {
    shell.teamDevice().then(setThisDevice, () => setThisDevice(null))
    shell.engineOrigin().then(setOrigin, () => setOrigin(""))
  }, [])

  /** A change to the devices; then the list again. */
  const write = <T,>(run: () => Promise<T>, then?: (answer: T) => void) =>
    run().then(
      (answer) => {
        setFailed(false)
        data.reload()
        then?.(answer)
      },
      (e: unknown) => {
        console.error("devices", e)
        setFailed(true)
        data.reload()
      }
    )
  const code = (hint: string) => (answer: { code: string; link?: string | null; web?: string | null }) => setShown({ origin, code: answer.code, link: answer.link, web: answer.web, hint })

  const pairing = platform.supports("teamPairing")
  const ready = pairing ? thisDevice !== null : true // a browser asks for the password instead
  const connect = (kind: "phone" | "computer") => {
    if (!pairing) return setGate(kind)
    if (kind === "phone") setPhoneOpen(true)
    else void write(() => shell.teamPairing(null), code(t("people.codeForMe")))
  }
  return (
    <Column>
      <Lede>{t("people.devicesHint")}</Lede>
      <PageControls>
          {phone ? (
            <Menu
              trigger={<Button variant="primary" isDisabled={!ready} aria-label={t("common.add")}><Plus size={16} aria-hidden />{t("common.add")}</Button>}
              items={[{ id: "computer", label: t("people.another") }, { id: "phone", label: t("people.phoneConnect") }]}
              onAction={(kind) => connect(kind as "computer" | "phone")}
            />
          ) : <>
          <Button
            data-testid="device-another"
            isDisabled={!ready}
            onPress={() => connect("computer")}
          >
            <Laptop size={16} aria-hidden />
            {t("people.another")}
          </Button>
          <Button data-testid="device-phone" isDisabled={!ready} onPress={() => connect("phone")}>
            <Smartphone size={16} aria-hidden />
            {t("people.phoneConnect")}
          </Button></>}
      </PageControls>
      <Loaded resource={data.state} reload={data.reload}>
        {([team, devices]) => {
          const now = Date.now()
          return (
            <>
              <SettingsGroup>
                {devices.devices.map((d) => {
                  const here = d.id === thisDevice
                  const name = deviceName(d.name)
                  const Icon = d.kind === "phone" ? Smartphone : Laptop
                  const revoke = () => ask({ title: t("people.revokeTitle", { name }), body: t("people.revokeBody"), action: t("people.revoke"), onConfirm: () => void write(() => engine.settingsB.revokeDevice(d.id, false)) })
                  const owner = deviceHint(d, team, thisDevice, "") // whose it is, when not mine
                  return (
                    <SettingRow
                      key={d.id}
                      lead={<span className="inline-flex size-8.5 flex-none items-center justify-center rounded-item bg-control text-fg-secondary"><Icon size={20} aria-hidden /></span>}
                      title={name}
                      hint={[owner, pairedHint(d, now)].filter(Boolean).join(" · ")}
                      control={
                        here ? (
                          <Status tone="ok" icon={<Check size={16} aria-hidden />}>{t("people.thisDevice")}</Status>
                        ) : phone ? (
                          <IconButton icon={Close} label={t("people.revokeName", { name })} onPress={revoke} />
                        ) : (
                          <Button variant="danger" size="sm" aria-label={t("people.revokeName", { name })} data-testid={`device-revoke-${d.id}`} onPress={revoke}>
                            {t("people.revoke")}
                          </Button>
                        )
                      }
                    />
                  )
                })}
              </SettingsGroup>
              {failed && <Note tone="danger">{t("people.error.failed")}</Note>}
            </>
          )
        }}
      </Loaded>
      {phoneOpen && (
        <NewDeviceDialog
          here={thisDevice}
          local={false}
          {...(pairWith ? { pairWith } : {})}
          known={data.state.kind === "ready" ? data.state.data[1].devices : []}
          onClose={() => {
            setPhoneOpen(false)
            setPassword("")
          }}
          onJoined={() => {
            setPhoneOpen(false)
            data.reload()
          }}
        />
      )}
      {gate && (
        <PasswordGate
          onClose={() => setGate(undefined)}
          onConfirmed={(typed) => {
            const kind = gate
            setGate(undefined)
            if (kind === "phone") {
              setPassword(typed)
              setPhoneOpen(true)
            } else void write(() => engine.settingsB.pairWithPassword(typed, null), code(t("people.codeForMe")))
          }}
        />
      )}
      {shown && <CodeDialog shown={shown} onClose={() => setShown(undefined)} />}
      {confirm}
    </Column>
  )
}

/** The password again, checked before anything is made: a wrong one is said here, not after the QR fails. */
function PasswordGate({ onClose, onConfirmed }: { onClose: () => void; onConfirmed: (password: string) => void }) {
  const [typed, setTyped] = useState("")
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const go = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await engine.settingsB.verifyPairing(typed)
      onConfirmed(typed)
    } catch (failure) {
      const code = errorBody(failure)?.error
      setError(code === "wrong_password" ? t("auth.change.wrong_password") : code === "locked" ? t("auth.error.locked") : code === "no_password" ? t("auth.change.no_password") : t("people.error.failed"))
      setBusy(false)
    }
  }
  return (
    <Dialog title={t("people.confirmTitle")} isOpen onClose={onClose} size="sm">
      <form className="flex flex-col gap-3" onSubmit={(e) => {
          e.preventDefault()
          if (typed !== "") void go()
        }}>
        <Muted className="block">{t("people.confirmBody")}</Muted>
        <Field autoFocus type="password" label={t("auth.field.password")} value={typed} onChange={setTyped} />
        {error && <p role="alert" className="m-0 text-small text-danger">{error}</p>}
        <Actions className="justify-end">
          <Button size="sm" onPress={onClose}>{t("common.cancel")}</Button>
          <Button type="submit" variant="primary" size="sm" isDisabled={typed === "" || busy} data-testid="pair-password-go">{t("people.confirmGo")}</Button>
        </Actions>
      </form>
    </Dialog>
  )
}
