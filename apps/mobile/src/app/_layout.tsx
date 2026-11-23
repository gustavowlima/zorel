// The random source first: the crypto libraries read it when they load (crypto-polyfill.ts).
import "../crypto-polyfill.ts"
import { DarkTheme, Stack, ThemeProvider } from "expo-router"
import { StatusBar } from "react-native"
import { SafeAreaProvider } from "react-native-safe-area-context"
import { ChatsProvider } from "../chats.tsx"
import { LinkProvider } from "../link.tsx"
import { PendingProvider } from "../pending.tsx"
import { color } from "../theme.ts"

// packages/i18n picks the language from navigator.language, which React Native doesn't set: give it the phone's
// locale (Hermes Intl) before the first string is read.
const nav = globalThis.navigator as { language?: string } | undefined
if (nav && !nav.language) nav.language = Intl.DateTimeFormat().resolvedOptions().locale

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
              <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.canvas }, gestureEnabled: true }} />
            </PendingProvider>
          </ChatsProvider>
        </LinkProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  )
}
