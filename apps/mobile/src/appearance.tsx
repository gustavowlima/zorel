import { t } from "@zorel/i18n"
import * as SecureStore from "expo-secure-store"
import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Appearance, Platform } from "react-native"
import { BackTop } from "./nav"
import { PlaceScreen, PlaceScroll } from "./place-scroll"
import { Card, Row, Section } from "./ui-lists"

const KEY = "zorel.appearance"
const MODES = ["auto", "light", "dark"] as const
type Mode = (typeof MODES)[number]
const AppearanceMode = createContext<{ mode: Mode; choose: (mode: Mode) => void }>({ mode: "auto", choose: () => {} })

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>()
  useEffect(() => {
    if (Platform.OS !== "ios") {
      setMode("dark")
      return
    }
    void SecureStore.getItemAsync(KEY).then((saved) => {
      const mode = saved === "light" || saved === "dark" ? saved : "auto"
      Appearance.setColorScheme(mode)
      setMode(mode)
    }, () => setMode("auto"))
  }, [])

  const choose = (next: Mode) => {
    Appearance.setColorScheme(next)
    setMode(next)
    void SecureStore.setItemAsync(KEY, next).catch((error) => console.warn("appearance: could not save", error))
  }

  return mode && <AppearanceMode.Provider value={{ mode, choose }}>{children}</AppearanceMode.Provider>
}

export default function AppearanceScreen() {
  const { mode, choose } = useContext(AppearanceMode)
  return (
    <PlaceScreen>
      <BackTop place={t("mobile.settings.title")} title={t("appearance.title")} />
      <PlaceScroll>
        <Section title={t("appearance.theme")} />
        <Card divided>
          {MODES.map((option) => <Row key={option} title={t(option === "auto" ? "appearance.system" : `appearance.${option}`)} selected={option === mode} onPress={() => choose(option)} />)}
        </Card>
      </PlaceScroll>
    </PlaceScreen>
  )
}
