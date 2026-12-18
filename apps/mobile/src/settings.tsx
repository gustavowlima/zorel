// Ajustes on the phone (frame 13): the computer this phone is connected to and the phone itself, the lock that guards
// every decision (always on: approving needs it, design spec decision 8), the dev tools (they show the terminal), and
// disconnecting, asked first. The app's version closes the page.
import { t } from "@zorel/i18n"
import Constants from "expo-constants"
import { router } from "expo-router"
import { useEffect, useState } from "react"
import { Platform } from "react-native"
import { type Unlock, unlockKind } from "./biometric"
import { PlaceGate } from "./chats"
import { Dot } from "./icons"
import { useLink } from "./link"
import { PlaceTop, useDisconnect } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { useDevTools } from "./prefs"
import { color, space } from "./theme"
import { Button } from "./ui-buttons"
import { Switch } from "./ui-controls"
import { Card, Row, Section } from "./ui-lists"
import { styles as ui } from "./ui-styles"
import { T } from "./ui-text"

// The lock's name for each kind the phone has.
const LOCK = {
  face: "mobile.settings.lock.face",
  fingerprint: "mobile.settings.lock.fingerprint",
  passcode: "mobile.settings.lock.passcode",
  none: "mobile.settings.lock.none"
} as const satisfies Record<Unlock, string>

// "Zorel 0.9 · build 214" from the app's own config; the build only when the store build number is set.
function versionLine(): string | undefined {
  const config = Constants.expoConfig
  if (!config?.version) return undefined
  const build = config.ios?.buildNumber ?? (config.android?.versionCode ? String(config.android.versionCode) : undefined)
  return build ? t("mobile.settings.versionBuild", { version: config.version, build }) : t("mobile.settings.version", { version: config.version })
}

export default function SettingsScreen() {
  return (
    <PlaceGate>
      <SettingsList />
    </PlaceGate>
  )
}

function SettingsList() {
  const { device, team, state } = useLink()
  const disconnect = useDisconnect()
  const [devTools, setDevTools] = useDevTools()
  const [unlock, setUnlock] = useState<Unlock>("face")
  useEffect(() => {
    unlockKind().then(setUnlock, () => setUnlock("none"))
  }, [])
  const live = state === "live"
  const server = device?.server.replace(/^https?:\/\//, "") ?? ""
  const version = versionLine()
  return (
    <PlaceScreen>
      <PlaceTop title={t("mobile.settings.title")} />
      <PlaceScroll>
        <Section title={t("mobile.settings.connection")} />
        <Card divided inset={space.l}>
          <Row
            title={team.name}
            sub={t("mobile.settings.computerSub", { server })}
            trailing={
              <>
                <Dot size={space.s} color={live ? color.success : color.warning} />
                <T kind="section" tone={live ? "success" : "warning"}>
                  {live ? t("mobile.settings.online") : t("mobile.settings.reconnecting")}
                </T>
              </>
            }
          />
          <Row title={device?.name ?? ""} sub={t("mobile.settings.thisPhone")} />
        </Card>
        <Card divided>
          {Platform.OS === "ios" && <Row title={t("appearance.title")} onPress={() => router.push("/appearance")} />}
          <Row title={t("mobile.usage.title")} onPress={() => router.push("/usage")} />
        </Card>
        <Section title={t("mobile.settings.security")} />
        <Card>
          <Row
            title={t(LOCK[unlock])}
            sub={t("mobile.settings.lockSub")}
            trailing={<Switch value={unlock !== "none"} onValueChange={() => {}} disabled label={t(LOCK[unlock])} hint={t("mobile.settings.lockHint")} />}
          />
        </Card>
        <Section title={t("mobile.settings.developer")} />
        <Card>
          <Row
            title={t("mobile.menu.devTools")}
            sub={t("mobile.menu.devToolsHint")}
            trailing={<Switch value={devTools} onValueChange={setDevTools} label={t("mobile.menu.devTools")} hint={t("mobile.menu.devToolsHint")} />}
          />
        </Card>
        <Button label={t("mobile.settings.disconnect")} onPress={disconnect} variant="danger" />
        {version ? (
          <T kind="label" tone="dim" style={ui.center}>
            {version}
          </T>
        ) : null}
      </PlaceScroll>
    </PlaceScreen>
  )
}
