import { setLocale } from "@zorel/i18n"
import { expect, test } from "vitest"
import { defineMessages } from "./messages"

const m = defineMessages({ en: { hello: "Hello {name}", only: "Only English" }, "pt-BR": { hello: "Olá {name}", only: "Só inglês" } })

test("a message follows the locale and fills its placeholders", () => {
  setLocale("pt-BR")
  expect(m("hello", { name: "Ana" })).toBe("Olá Ana")
  setLocale("en")
  expect(m("hello", { name: "Ana" })).toBe("Hello Ana")
})
