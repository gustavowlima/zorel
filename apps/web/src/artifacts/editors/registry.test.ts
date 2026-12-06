import { expect, test } from "vitest"
import { EDITORS } from "./registry"

test("every editable kind loads a module with an Editor, menus and a Diff", async () => {
  expect(Object.keys(EDITORS).sort()).toEqual(["board", "document", "sheet"])
  for (const load of Object.values(EDITORS)) {
    const { default: mod } = await load()
    expect(typeof mod.Editor).toBe("function")
    expect(typeof mod.Diff).toBe("function")
    expect(mod.menus).toBeTypeOf("object")
  }
})
