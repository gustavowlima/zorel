// The CELLS dictionary: every field type of table-core has an entry, drafts and parsing agree with the type, and each type draws.
import { cleanup, render } from "@testing-library/react"
import { FIELD_TYPES, type Field } from "@zorel/table-core"
import { afterEach, describe, expect, test } from "vitest"
import { CELLS, cellOf } from "./cells"
import { dayText, draftOf, numberText, valueOfDraft } from "./draft"

afterEach(cleanup)
const field = (type: string, extra: Partial<Field> = {}): Field => ({ id: "f", name: "F", type, ...extra })
const status = field("select", { options: [{ id: "o1", label: "Done", color: "green" }, { id: "o2", label: "Late", color: "red" }] })

describe("CELLS", () => {
  test("has an entry for every table-core field type", () => {
    expect(Object.keys(CELLS).sort()).toEqual(Object.keys(FIELD_TYPES).sort())
  })
  test("an unknown type falls back to a plain display", () => {
    expect(cellOf(field("rating")).Editor).toBeUndefined()
  })
  test("drafts: a select edits as its label, a missing value as empty text", () => {
    expect(draftOf(status, "o1")).toBe("Done")
    expect(draftOf(field("text"), undefined)).toBe("")
    expect(draftOf(field("number"), 4.5)).toBe("4.5")
  })
  test("parsing: numbers take a comma, bad numbers and days are refused, empty empties", () => {
    expect(valueOfDraft(field("number"), "3,5")).toEqual({ ok: true, value: 3.5 })
    expect(valueOfDraft(field("number"), "abc").ok).toBe(false)
    expect(valueOfDraft(field("date"), "2026-12-07")).toEqual({ ok: true, value: "2026-12-07" })
    expect(valueOfDraft(field("date"), "2026-13-40").ok).toBe(false)
    expect(valueOfDraft(field("text"), "")).toEqual({ ok: true, value: null })
    expect(valueOfDraft(field("rating"), "x").ok).toBe(false)
  })
  test("a day shows as the person's date, a bad one as it is, a number in the person's separator", () => {
    expect(dayText("2026-12-07", "en")).toContain("2026")
    expect(dayText("nope")).toBe("nope")
    expect(numberText(12.5, "pt-BR")).toBe("12,5")
    expect(numberText(12.5, "en")).toBe("12.5")
  })
  test("each type draws its value", () => {
    const draw = (f: Field, value: string | number | boolean) => {
      const { Display } = cellOf(f)
      return render(<Display value={value} field={f} />).container
    }
    expect(draw(field("text"), "Hello").textContent).toBe("Hello")
    expect(draw(field("number"), 12).textContent).toBe("12")
    expect(draw(status, "o1").querySelector("[data-color]")?.getAttribute("data-color")).toBe("green")
    expect(draw(field("checkbox"), true).querySelector("[data-on]")).toBeTruthy()
    expect(draw(field("checkbox"), false).querySelector("[data-on]")).toBeNull()
  })
  test("only the checkbox toggles, and an empty one shows an empty box", () => {
    expect(CELLS.checkbox!.toggle!(undefined)).toBe(true)
    expect(CELLS.checkbox!.toggle!(true)).toBe(false)
    expect(CELLS.checkbox!.blank).toBe(false)
    expect(Object.entries(CELLS).filter(([, k]) => k.toggle).map(([t]) => t)).toEqual(["checkbox"])
  })
})
