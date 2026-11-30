import { locale, t } from "@zorel/i18n"
import { getPrefs } from "../../shell/prefs"

/** The greeting's part of the day: morning before noon, afternoon before six, else evening. */
export const partOfDay = (hour: number) => (hour < 12 ? "home.morning" : hour < 18 ? "home.afternoon" : "home.evening")

/** "Good morning, Ana · Monday, November 30": the name when the person gave one, then the date. */
export function prefsGreeting(now: Date): string {
  const part = t(partOfDay(now.getHours()))
  const name = getPrefs().personName.trim()
  const hello = name === "" ? part : t("home.greetingNamed", { greeting: part, name })
  return `${hello} · ${new Intl.DateTimeFormat(locale(), { weekday: "long", month: "long", day: "numeric" }).format(now)}`
}
