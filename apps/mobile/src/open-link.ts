import { Linking } from "react-native"

// Opens a web link in the system (the browser, or the app that handles it, like a meeting's); a failure is logged.
export const openLink = (url: string) => Linking.openURL(url).catch((e) => console.warn("zorel: opening a link failed", e))
