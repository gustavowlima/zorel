// Gives packages/i18n the phone's own language before any string is read. The i18n package reads
// navigator.language, which React Native doesn't set. Hermes' Intl default can say en-US on a Portuguese phone, so
// the native locale (I18nManager, "pt_BR") comes first. Import this module before anything that reads a string.
import { I18nManager } from "react-native"

const nav = globalThis.navigator as { language?: string } | undefined
if (nav && !nav.language) {
  const native = I18nManager.getConstants().localeIdentifier
  nav.language = (native || Intl.DateTimeFormat().resolvedOptions().locale).replace("_", "-")
}
