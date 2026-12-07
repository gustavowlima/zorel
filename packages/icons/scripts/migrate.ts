// The codemod that moves a file from the old icon package to @zorel/icons.
//   bun run migrate -- <path...> [--dry-run] [--target web|native]
// Rewrites `import { Trash2, type LucideIcon } from "lucide-react"` to `import { Trash, type ZIcon } from "@zorel/icons"` (apps/mobile: "@zorel/icons/native"),
// renames the identifiers in the file to the component names of the set (props stay as they are), and is idempotent. Where the new name is already
// taken in the file (a local `Link`) or the old name is used in a way that cannot be renamed safely, the import is aliased
// (`Link as Link2`) and the call sites stay untouched. Text edits only: the repo's formatter is off, so nothing is reformatted.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { MAP, TYPE_MAP, pascal } from "./lucide-map.ts"

export type Target = "web" | "native"
const PKG: Record<Target, string> = { web: "@zorel/icons", native: "@zorel/icons/native" }
export type Result = { code: string; changed: boolean; icons: number; renamed: number; aliased: string[]; unmapped: string[]; notes: string[] }

/** the source with comments and the text of strings and templates blanked (same length), so identifiers can be found by position */
export const mask = (src: string): string => {
  const out = src.split("")
  const blank = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " "
  }
  const template = (from: number): number => {
    let i = from
    while (i < src.length) {
      const ch = src[i]
      if (ch === "\\") i += 2
      else if (ch === "`") {
        blank(from, i + 1)
        return i + 1
      } else if (ch === "$" && src[i + 1] === "{") {
        blank(from, i + 2)
        i = code(i + 2, true)
        from = i
      } else i++
    }
    return i
  }
  const code = (from: number, untilBrace: boolean): number => {
    let i = from, depth = 0
    while (i < src.length) {
      const ch = src[i], nx = src[i + 1]
      if (ch === "/" && nx === "/") {
        const e = src.indexOf("\n", i)
        const end = e < 0 ? src.length : e
        blank(i, end)
        i = end
      } else if (ch === "/" && nx === "*") {
        const e = src.indexOf("*/", i + 2)
        const end = e < 0 ? src.length : e + 2
        blank(i, end)
        i = end
      } else if (ch === '"' || ch === "'") {
        let j = i + 1
        while (j < src.length && src[j] !== ch && src[j] !== "\n") j += src[j] === "\\" ? 2 : 1
        blank(i + 1, j)
        i = j + 1
      } else if (ch === "`") {
        i = template(i + 1)
      } else if (ch === "{") {
        depth++
        i++
      } else if (ch === "}") {
        if (untilBrace && depth === 0) return i + 1
        depth--
        i++
      } else i++
    }
    return i
  }
  code(0, false)
  return out.join("")
}

type Spec = { name: string; local: string; type: boolean }
type Occ = { start: number; end: number; kind: "ref" | "member" | "key" | "shorthand" }

const parseSpecs = (list: string): Spec[] =>
  list.split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    const m = /^(type\s+)?([\w$]+)(?:\s+as\s+([\w$]+))?$/.exec(s)
    return m ? { name: m[2]!, local: m[3] ?? m[2]!, type: Boolean(m[1]) } : { name: s, local: s, type: false }
  })

/** every occurrence of an identifier in masked code, with what it is (a reference, a member name, an object key, an object shorthand) */
const occurrences = (m: string, id: string): Occ[] => {
  const out: Occ[] = []
  const re = new RegExp(`(?<![\\w$])${id.replace(/\$/g, "\\$")}(?![\\w$])`, "g")
  for (let r = re.exec(m); r; r = re.exec(m)) {
    const start = r.index, end = start + id.length
    const before = m.slice(0, start), after = m.slice(end)
    const pc = /(\S)\s*$/.exec(before)?.[1] ?? "", nc = /^\s*(\S)/.exec(after)?.[1] ?? ""
    if (pc === "." && !before.trimEnd().endsWith("...")) {
      out.push({ start, end, kind: "member" })
      continue
    }
    if (nc === ":" && (pc === "{" || pc === ",")) {
      out.push({ start, end, kind: "key" })
      continue
    }
    if ((pc === "{" || pc === ",") && (nc === "," || nc === "}") && enclosing(m, start) === "{" && !/(=|>)\{\s*$/.test(before)) {
      out.push({ start, end, kind: "shorthand" })
      continue
    }
    out.push({ start, end, kind: "ref" })
  }
  return out
}

/** the innermost open bracket before a position */
const enclosing = (m: string, pos: number): string => {
  const stack: string[] = []
  for (let i = 0; i < pos; i++) {
    const ch = m[i]!
    if (ch === "(" || ch === "[" || ch === "{") stack.push(ch)
    else if (ch === ")" || ch === "]" || ch === "}") stack.pop()
  }
  return stack[stack.length - 1] ?? ""
}

const IMPORT = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*(["'])(lucide-react(?:-native)?)\3(;?)([ \t]*\n?)/g
const NAMESPACE = /import\s+\*\s+as\s+([\w$]+)\s+from\s*(["'])lucide-react(?:-native)?\2;?[ \t]*\n?/g
const INLINE = /import\(\s*(["'])lucide-react(?:-native)?\1\s*\)\.([\w$]+)/g
const OWN = (pkg: string) => new RegExp(`import\\s+\\{([^}]*)\\}\\s*from\\s*["']${pkg.replace(/[/.]/g, "\\$&")}["'](;?)`)

/** migrates one source text; pure */
export const migrateSource = (source: string, target: Target = "web"): Result => {
  const res: Result = { code: source, changed: false, icons: 0, renamed: 0, aliased: [], unmapped: [], notes: [] }
  const pkg = PKG[target], types = TYPE_MAP[target]
  const imports = [...source.matchAll(IMPORT)]
  const namespaces = [...source.matchAll(NAMESPACE)]
  const inline = [...source.matchAll(INLINE)]
  if (!imports.length && !namespaces.length && !inline.length) return res

  // blank the lucide imports so their names are not counted as uses
  const edits: { start: number; end: number; text: string }[] = []
  let masked = mask(source)
  const blankRange = (a: number, b: number) => {
    masked = masked.slice(0, a) + masked.slice(a, b).replace(/[^\n]/g, " ") + masked.slice(b)
  }
  for (const m of [...imports, ...namespaces]) blankRange(m.index!, m.index! + m[0].length)

  const specs: Spec[] = imports.flatMap((m) => parseSpecs(m[2]!).map((s) => ({ ...s, type: s.type || Boolean(m[1]) })))
  const own = OWN(pkg).exec(source)
  const ownLocals = new Set(own ? parseSpecs(own[1]!).filter((s) => s.name === s.local).map((s) => s.local) : [])
  const targetOf = (name: string) => (types[name] ?? (MAP[name] ? pascal(MAP[name]!) : undefined))
  const lucideLocals = new Map(specs.map((s) => [s.local, targetOf(s.name)]))

  const out: { text: string; type: boolean }[] = []
  const seen = new Set<string>()
  const push = (text: string, type: boolean) => {
    if (!seen.has(text)) {
      seen.add(text)
      out.push({ text, type })
    }
  }
  const keep: Spec[] = []

  for (const s of specs) {
    const to = targetOf(s.name)
    if (!to) {
      keep.push(s)
      res.unmapped.push(s.name)
      continue
    }
    res.icons++
    if (s.local === to) {
      push(ownLocals.has(to) ? "" : to, s.type)
      continue
    }
    const occ = occurrences(masked, s.local)
    // taken: another binding of the new name lives in the file
    const clash = ownLocals.has(to) ? [] : occurrences(masked, to).filter((o) => o.kind === "ref" || o.kind === "shorthand")
    const sameTarget = [...lucideLocals].some(([l, t]) => l === to && t === to)
    const otherLucide = [...lucideLocals].some(([l, t]) => l === to && t !== to)
    const taken = otherLucide || (clash.length > 0 && !sameTarget)
    if (taken) {
      push(`${to} as ${s.local}`, s.type)
      res.aliased.push(`${to} as ${s.local}`)
      continue
    }
    push(ownLocals.has(to) ? "" : to, s.type)
    for (const o of occ) {
      if (o.kind === "member" || o.kind === "key") continue
      edits.push({ start: o.start, end: o.end, text: o.kind === "shorthand" ? `${s.local}: ${to}` : to })
      res.renamed++
    }
  }

  // namespace imports: `NS.Name` becomes the named component; a use of the namespace itself cannot be migrated
  for (const ns of namespaces) {
    const id = ns[1]!
    const uses = occurrences(masked, id)
    const members = uses.filter((o) => masked[o.end] === "." && /^[\w$]/.test(masked.slice(o.end + 1)))
    if (members.length !== uses.length) {
      res.notes.push(`namespace ${id} is used as a value: left as it is`)
      continue
    }
    for (const o of members) {
      const name = /^[\w$]+/.exec(masked.slice(o.end + 1))![0]
      const to = targetOf(name)
      if (!to) {
        res.unmapped.push(name)
        continue
      }
      push(ownLocals.has(to) ? "" : to, false)
      edits.push({ start: o.start, end: o.end + 1 + name.length, text: to })
      res.icons++
    }
    edits.push({ start: ns.index!, end: ns.index! + ns[0].length, text: "" })
  }

  for (const m of inline) {
    const to = targetOf(m[2]!)
    if (!to) res.unmapped.push(m[2]!)
    else edits.push({ start: m.index!, end: m.index! + m[0].length, text: `import(${m[1]}${pkg}${m[1]}).${to}` })
  }

  // the imports: one statement per kind at the place of the first lucide import, merged into an existing import of the set when there is one
  const valueSpecs = out.filter((s) => s.text)
  const allType = valueSpecs.length > 0 && valueSpecs.every((s) => s.type)
  const render = (list: typeof valueSpecs, kind: "type " | "", q: string, semi: string, nl: string) => {
    const items = list.map((s) => (s.type && !kind ? `type ${s.text}` : s.text))
    const line = `import ${kind}{ ${items.join(", ")} } from ${q}${pkg}${q}${semi}`
    return (line.length > 150 ? `import ${kind}{\n${items.map((i) => `  ${i}`).join(",\n")}\n} from ${q}${pkg}${q}${semi}` : line) + nl
  }
  const first = imports[0]
  const stillLucide = keep.length
    ? imports.length
      ? (m: RegExpMatchArray) => `import ${m[1] ?? ""}{ ${keep.map((s) => (s.name === s.local ? s.name : `${s.name} as ${s.local}`)).join(", ")} } from ${m[3]}${m[4]}${m[3]}${m[5]}${m[6]}`
      : null
    : null
  imports.forEach((m, k) => {
    let text = ""
    if (k === 0 && valueSpecs.length && !own) text = render(valueSpecs, allType ? "type " : "", m[3]!, m[5]!, m[6]!)
    if (k === 0 && stillLucide) text += stillLucide(m)
    edits.push({ start: m.index!, end: m.index! + m[0].length, text })
  })
  if (own && valueSpecs.length) {
    const have = parseSpecs(own[1]!)
    const add = valueSpecs.filter((s) => !have.some((h) => `${h.name}${h.name === h.local ? "" : ` as ${h.local}`}` === s.text)).map((s) => (s.type ? `type ${s.text}` : s.text))
    if (add.length) edits.push({ start: own.index!, end: own.index! + own[0].length, text: own[0].replace(/\s*\}\s*from/, `, ${add.join(", ")} } from`) })
  } else if (!first && valueSpecs.length) {
    // only a namespace or inline import was there: the named import takes the place of the namespace one, else it goes after the last import
    const last = [...source.matchAll(/^import[^\n]*\n/gm)].pop()
    const at = namespaces[0]?.index ?? (last ? last.index! + last[0].length : 0)
    edits.push({ start: at, end: at, text: render(valueSpecs, "", '"', "", "\n") })
  }

  let code = source
  for (const e of edits.sort((a, b) => b.start - a.start || b.end - a.end)) code = code.slice(0, e.start) + e.text + code.slice(e.end)
  if (/lucide/i.test(code.replace(/(["'])lucide-react(?:-native)?\1/g, "")) || (keep.length && /lucide/.test(code))) res.notes.push("still mentions lucide: check by hand")
  res.code = code
  res.changed = code !== source
  return res
}

const walk = (path: string, out: string[] = []): string[] => {
  if (statSync(path).isFile()) {
    if (/\.(ts|tsx)$/.test(path)) out.push(path)
    return out
  }
  for (const e of readdirSync(path)) {
    if (["node_modules", "dist", "target", "generated", ".git"].includes(e)) continue
    walk(`${path}/${e}`, out)
  }
  return out
}

if (import.meta.main) {
  const args = process.argv.slice(2).filter((a) => a !== "--")
  const dry = args.includes("--dry-run")
  const ti = args.indexOf("--target")
  const forced = ti >= 0 ? (args[ti + 1] as Target) : undefined
  const paths = args.filter((a, i) => !a.startsWith("--") && (ti < 0 || i !== ti + 1))
  if (!paths.length) {
    console.error("usage: bun run migrate -- <path...> [--dry-run] [--target web|native]")
    process.exit(2)
  }
  let files = 0, changed = 0, icons = 0, renamed = 0
  const aliased: string[] = [], unmapped = new Set<string>(), manual: string[] = []
  for (const f of paths.flatMap((p) => walk(p)).filter((f) => !f.includes("packages/icons/"))) {
    const t: Target = forced ?? (f.includes("apps/mobile/") ? "native" : "web")
    const r = migrateSource(readFileSync(f, "utf8"), t)
    files++
    r.unmapped.forEach((n) => unmapped.add(n))
    r.notes.forEach((n) => manual.push(`${f}: ${n}`))
    if (!r.changed) continue
    changed++
    icons += r.icons
    renamed += r.renamed
    r.aliased.forEach((a) => aliased.push(`${f}: ${a}`))
    console.log(`${dry ? "would change" : "changed"} ${f} (${t}): ${r.icons} names, ${r.renamed} renamed uses${r.aliased.length ? `, ${r.aliased.length} aliased` : ""}`)
    if (!dry) writeFileSync(f, r.code)
  }
  console.log(`${dry ? "dry run: " : ""}${files} files scanned, ${changed} ${dry ? "to change" : "changed"}, ${icons} names, ${renamed} renamed uses, ${aliased.length} aliased`)
  if (aliased.length) console.log(`aliased (new name taken or a global):\n  ${aliased.join("\n  ")}`)
  if (unmapped.size) console.log(`NOT IN THE MAP: ${[...unmapped].join(", ")}`)
  if (manual.length) console.log(`by hand:\n  ${manual.join("\n  ")}`)
  if (unmapped.size) process.exit(1)
}
