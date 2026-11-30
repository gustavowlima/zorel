import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import { updatePrefs } from "../../shell/prefs"
import { partOfDay, prefsGreeting } from "./greeting"

setLocale("en")

test("the part of the day changes at noon and at six", () => {
  expect([11, 12, 17, 18].map(partOfDay)).toEqual(["home.morning", "home.afternoon", "home.afternoon", "home.evening"])
})

test("the greeting names the person when they gave a name, then the date", () => {
  const at = new Date(2026, 10, 30, 9, 0)
  updatePrefs(() => ({ personName: "" }))
  expect(prefsGreeting(at)).toBe("Good morning · Monday, November 30")
  updatePrefs(() => ({ personName: " Ana " }))
  expect(prefsGreeting(at)).toBe("Good morning, Ana · Monday, November 30")
  updatePrefs(() => ({ personName: "" }))
})
