// Gives packages/i18n the phone's own language before any string is read. The i18n package reads
// navigator.language, which React Native doesn't set, and Hermes' Intl default can say en-US on a Portuguese phone.
// The phone's preferred languages are the source: iOS keeps them in AppleLanguages (React Native's Settings), Android
// gives the locale in I18nManager. Import this module before anything that reads a string.
import { I18nManager, Platform, Settings } from "react-native"

function phoneLanguage(): string | undefined {
  if (Platform.OS === "ios") {
    const preferred = Settings.get("AppleLanguages")
    if (Array.isArray(preferred) && typeof preferred[0] === "string") return preferred[0]
  }
  return I18nManager.getConstants().localeIdentifier
}

const nav = globalThis.navigator as { language?: string } | undefined
if (nav && !nav.language) nav.language = (phoneLanguage() || Intl.DateTimeFormat().resolvedOptions().locale).replace("_", "-")
