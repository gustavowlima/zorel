import { describe, expect, test } from "bun:test"
import { MAP, TYPE_MAP, brokenTargets } from "../scripts/lucide-map.ts"
import { mask, migrateSource } from "../scripts/migrate.ts"
import { ICON_NAMES } from "./names.ts"

const web = (src: string) => migrateSource(src, "web")

describe("lucide map", () => {
  test("complete: every name has a target that exists", () => {
    expect(brokenTargets()).toEqual([])
    for (const [name, id] of Object.entries(MAP)) expect([name, typeof id]).toEqual([name, "string"])
    for (const id of Object.values(MAP)) expect(ICON_NAMES as readonly string[]).toContain(id)
    expect(TYPE_MAP.web.LucideIcon).toBe("ZIcon")
  })
})

describe("mask", () => {
  test("blanks comments and strings, keeps code inside template expressions", () => {
    const src = `const a = Pencil // Pencil\nconst b = \`x \${Eye} Pencil\`\nconst c = 'Pencil'`
    const m = mask(src)
    expect(m.length).toBe(src.length)
    expect(m.match(/Pencil/g)?.length).toBe(1)
    expect(m).toContain("Eye")
  })
})

describe("migrate", () => {
  test("rewrites the import, renames the identifiers, keeps the props", () => {
    const r = web(`import { Trash2, Link2, Link, type LucideIcon } from "lucide-react"\nconst I: LucideIcon = Trash2\nexport const a = <><Trash2 size={14} strokeWidth={1.6} aria-hidden /><Link2 size={16} /><Link size={16} /></>\n`)
    expect(r.code).toBe(`import { Trash, Link, type ZIcon } from "@zorel/icons"\nconst I: ZIcon = Trash\nexport const a = <><Trash size={14} strokeWidth={1.6} aria-hidden /><Link size={16} /><Link size={16} /></>\n`)
    expect(r.unmapped).toEqual([])
    expect(r.aliased).toEqual([])
  })
  test("an alias in the old import is renamed like the name itself", () => {
    expect(web(`import { Trash2 as Bin } from "lucide-react"\nconst x = <Bin />\n`).code).toBe(`import { Trash } from "@zorel/icons"\nconst x = <Trash />\n`)
  })
  test("a taken name keeps an alias and the call sites stay untouched", () => {
    const r = web(`import { Link } from "react-router"\nimport { Link2 } from "lucide-react"\nconst x = <Link to="/"><Link2 /></Link>\n`)
    expect(r.code).toBe(`import { Link } from "react-router"\nimport { Link as Link2 } from "@zorel/icons"\nconst x = <Link to="/"><Link2 /></Link>\n`)
    expect(r.aliased).toEqual(["Link as Link2"])
  })
  test("names that would shadow a browser global get the Icon suffix", () => {
    expect(web(`import { AlertCircle, FileText } from "lucide-react"\nthrow new Error(String(AlertCircle))\nvoid FileText\n`).code).toBe(`import { ErrorIcon, DocumentIcon } from "@zorel/icons"\nthrow new Error(String(ErrorIcon))\nvoid DocumentIcon\n`)
  })
  test("object shorthand keeps its key; keys, members, strings and comments are not touched", () => {
    const r = web(`import { SquarePen } from "lucide-react"\nconst t = { SquarePen }\nconst u = { SquarePen: 1 }\nconst v = o.SquarePen\n// SquarePen\nconst s = "SquarePen"\nconst w = <B icon={SquarePen} />\nconst y = c ? SquarePen : null\n`)
    expect(r.code).toBe(`import { Pencil } from "@zorel/icons"\nconst t = { SquarePen: Pencil }\nconst u = { SquarePen: 1 }\nconst v = o.SquarePen\n// SquarePen\nconst s = "SquarePen"\nconst w = <B icon={Pencil} />\nconst y = c ? Pencil : null\n`)
  })
  test("native target: the native package and the native types", () => {
    const r = migrateSource(`import { Lock, type LucideIcon } from "lucide-react-native"\nconst I: LucideIcon = Lock\n`, "native")
    expect(r.code).toBe(`import { Lock, type ZNativeIcon } from "@zorel/icons/native"\nconst I: ZNativeIcon = Lock\n`)
  })
  test("merges into an existing import of the set, a type-only import stays type-only", () => {
    expect(web(`import { Check } from "@zorel/icons"\nimport { Eraser, X } from "lucide-react"\nvoid [Check, Eraser, X]\n`).code).toBe(`import { Check, Eraser, Close } from "@zorel/icons"\nvoid [Check, Eraser, Close]\n`)
    expect(web(`import type { LucideIcon } from "lucide-react"\nlet a: LucideIcon\n`).code).toBe(`import type { ZIcon } from "@zorel/icons"\nlet a: ZIcon\n`)
  })
  test("namespace imports and inline import types", () => {
    const r = web(`import * as L from "lucide-react"\nimport { x } from "y"\nconst a = <L.Trash2 />\ntype T = import("lucide-react").LucideIcon\n`)
    expect(r.code).toBe(`import { Trash } from "@zorel/icons"\nimport { x } from "y"\nconst a = <Trash />\ntype T = import("@zorel/icons").ZIcon\n`)
  })
  test("a name outside the map stays in the old import and is reported", () => {
    const r = web(`import { Check, NotAnIcon } from "lucide-react"\nvoid [Check, NotAnIcon]\n`)
    expect(r.unmapped).toEqual(["NotAnIcon"])
    expect(r.code).toContain(`import { Check } from "@zorel/icons"`)
    expect(r.code).toContain(`import { NotAnIcon } from "lucide-react"`)
  })
  test("idempotent: a migrated file is not touched again", () => {
    const once = web(`import { Trash2, Sparkles as Spark } from "lucide-react"\nvoid [Trash2, Spark]\n`)
    expect(once.changed).toBe(true)
    const twice = web(once.code)
    expect(twice.changed).toBe(false)
    expect(twice.code).toBe(once.code)
  })
  test("a long import wraps, semicolons and single quotes are kept", () => {
    const names = ["AlignCenter", "AlignLeft", "AlignRight", "ArrowDown", "ArrowLeft", "ArrowRight", "ArrowUp", "Bold", "Calendar", "Check", "Clock", "Copy", "Download", "Eye"]
    const r = web(`import { ${names.join(", ")}, Trash2 } from 'lucide-react';\n${names.map((n) => `void ${n}`).join("\n")}\n`)
    expect(r.code.startsWith("import {\n  AlignCenter,")).toBe(true)
    expect(r.code).toContain("} from '@zorel/icons';")
  })
})
