import "../phone-language"
import "../crypto-polyfill"
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router"
import { hideAsync, preventAutoHideAsync } from "expo-splash-screen"
import { useEffect } from "react"
import { Platform, StatusBar, useColorScheme } from "react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { AppearanceProvider } from "../appearance"
import { ChatsProvider } from "../chats"
import { LinkProvider } from "../link"
import { PendingProvider } from "../pending"
import { TasksProvider } from "../tasks-live"
import { palette } from "../theme"

void preventAutoHideAsync().catch(() => {})

export default function Layout() {
  return <AppearanceProvider><Navigation /></AppearanceProvider>
}

function Navigation() {
  useEffect(() => { void hideAsync().catch(() => {}) }, [])
  const scheme = useColorScheme()
  const dark = Platform.OS !== "ios" || scheme !== "light"
  const color = palette[dark ? "dark" : "light"]
  const base = dark ? DarkTheme : DefaultTheme
  const theme = { ...base, colors: { ...base.colors, background: color.canvas, card: color.canvas, text: color.text, primary: color.primary, border: color.border } }
  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
        <LinkProvider>
          <ChatsProvider>
            <PendingProvider>
              <TasksProvider>
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.canvas }, gestureEnabled: true }} />
              </TasksProvider>
            </PendingProvider>
          </ChatsProvider>
        </LinkProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
