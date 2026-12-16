import "../phone-language"
import "../crypto-polyfill"
import { DarkTheme, Stack, ThemeProvider } from "expo-router"
import { StatusBar } from "react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { ChatsProvider } from "../chats"
import { LinkProvider } from "../link"
import { PendingProvider } from "../pending"
import { TasksProvider } from "../tasks-live"
import { color } from "../theme"

// Dark only until the light theme (design spec §9). Screens draw their own tops (title and menu, or back); the
// native stack keeps the iOS edge swipe and Android's Back.
const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, background: color.canvas, card: color.canvas, text: color.text, primary: color.accent, border: color.border } }

export default function Layout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider value={theme}>
        <StatusBar barStyle="light-content" />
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
