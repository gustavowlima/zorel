import { expect, test } from "bun:test"
import { PACKAGE } from "./index.ts"

test("the package loads", () => expect(PACKAGE).toBe("@zorel/sheet-core"))
