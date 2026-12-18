// Settings › Devices (a team server only): the computers and phones that sign in, and "connect another computer". Apart from
// Team (the people): nobody has a password, a person is their devices, each with its own key.
import { t } from "@zorel/i18n"
import { Button, Note, SettingRow, SettingsGroup } from "@zorel/ui"
import { Laptop, Smartphone } from "@zorel/icons"
import { useEffect, useState } from "react"
import { engine } from "../../../engine"
import { platform } from "../../../platform"
import { platformText } from "../../../platform/messages"
import { useResource } from "../../../state/resource"
import { Loaded } from "../../../components/loaded"
import { CodeDialog, type Shown } from "./code-dialog"
import { deviceHint } from "./rules/team"
import { shell } from "./shell"
import { Column, useConfirm } from "./ui"

export default function Devices() {
  const data = useResource(() => Promise.all([engine.settingsB.team(), engine.settingsB.devices(false)]))
  const [failed, setFailed] = useState(false)
  const [shown, setShown] = useState<Shown | undefined>()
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

  return (
    <Column>
      <Loaded resource={data.state} reload={data.reload}>
        {([team, devices]) => (
          <>
            <SettingsGroup title={t("people.devices")}>
                {devices.devices.map((d) => {
                  const here = d.id === thisDevice
                  const Icon = d.kind === "phone" ? Smartphone : Laptop
                  return (
                    <SettingRow
                      key={d.id}
                      lead={<Icon size={20} aria-hidden />}
                      title={d.name}
                      hint={deviceHint(d, team, thisDevice, t("people.thisComputer"))}
                      control={
                        here ? undefined : (
                          <Button
                            variant="danger"
                            size="sm"
                            aria-label={t("people.revokeName", { name: d.name })}
                            data-testid={`device-revoke-${d.id}`}
                            onPress={() => ask({ title: t("people.revokeTitle", { name: d.name }), body: t("people.revokeBody"), action: t("people.revoke"), onConfirm: () => void write(() => engine.settingsB.revokeDevice(d.id, false)) })}
                          >
                            {t("people.revoke")}
                          </Button>
                        )
                      }
                    />
                  )
                })}
                <SettingRow
                  title={t("people.another")}
                  hint={platform.supports("teamPairing") ? t("people.anotherHint") : platformText("needsDevice")}
                  control={
                    <Button
                      size="sm"
                      data-testid="device-another"
                      isDisabled={thisDevice === null || !platform.supports("teamPairing")}
                      onPress={() => void write(() => shell.teamPairing(null), code(t("people.codeForMe")))}
                    >
                      {t("people.anotherMake")}
                    </Button>
                  }
                />
              </SettingsGroup>
            {failed && <Note tone="danger">{t("people.error.failed")}</Note>}
          </>
        )}
      </Loaded>
      {shown && <CodeDialog shown={shown} onClose={() => setShown(undefined)} />}
      {confirm}
    </Column>
  )
}
