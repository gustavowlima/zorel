import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from "expo-router"
import { useColorScheme } from "react-native"

// packages/i18n picks the language from navigator.language, which React Native doesn't set: give it the phone's
// locale (Hermes Intl) before the first string is read.
const nav = globalThis.navigator as { language?: string } | undefined
if (nav && !nav.language) nav.language = Intl.DateTimeFormat().resolvedOptions().locale

export default function Layout() {
  const scheme = useColorScheme()
  return (
    <ThemeProvider value={scheme === "dark" ? DarkTheme : DefaultTheme}>
      <Stack screenOptions={{ headerLargeTitleEnabled: true }} />
    </ThemeProvider>
  )
}
