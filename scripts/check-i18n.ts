// i18n check (ARCHITECTURE §10.1, D13): no literal interface text in JSX outside the catalog
// (packages/i18n). Parses every .tsx and flags JSX text with letters, and string literals in the props a
// person reads or hears (placeholder, aria-label, title…). Run: bun scripts/check-i18n.ts
import { parse } from "@babel/parser"
import { Glob } from "bun"
import { relative } from "node:path"
import { compareTerms, type Terms, terms } from "./i18n-terms.ts"

const ROOT = new URL("../apps/web/", import.meta.url).pathname
const PROPS = new Set(["placeholder", "aria-label", "title", "label", "description", "confirmLabel", "hint", "content", "alt", "subtitle"])
const HAS_WORD = /\p{L}{2}/u

type Node = { type: string; loc?: { start: { line: number } }; [key: string]: unknown }

function* walk(node: unknown): Generator<Node> {
  if (!node || typeof node !== "object") return
  if (Array.isArray(node)) {
    for (const n of node) yield* walk(n)
    return
  }
  const n = node as Node
  if (typeof n.type === "string") yield n
  for (const [k, v] of Object.entries(n)) if (k !== "loc" && k !== "start" && k !== "end" && v && typeof v === "object") yield* walk(v)
}

const problems: string[] = []
for await (const abs of new Glob("src/**/*.tsx").scan({ cwd: ROOT, absolute: true })) {
  const file = relative(ROOT, abs)
  const ast = parse(await Bun.file(abs).text(), { sourceType: "module", plugins: ["typescript", "jsx"] })
  for (const n of walk(ast.program)) {
    const line = n.loc?.start.line ?? 0
    if (n.type === "JSXText" && HAS_WORD.test(String(n.value))) problems.push(`  ${file}:${line} text: ${JSON.stringify(String(n.value).trim().slice(0, 60))}`)
    if (n.type === "JSXAttribute") {
      const name = (n.name as Node).name as string
      const value = n.value as Node | null
      const literal = value?.type === "StringLiteral" ? String(value.value) : undefined
      if (literal !== undefined && PROPS.has(name) && HAS_WORD.test(literal)) problems.push(`  ${file}:${line} ${name}: ${JSON.stringify(literal.slice(0, 60))}`)
    }
  }
}

// The native client (spec 019): rust-i18n returns the key itself when one is missing, so every key it asks for is
// checked against the exported catalog here. t!("a.b") is a text; tn("a.b", n) a plural ({ one, other }).
const NATIVE = new URL("../apps/native/", import.meta.url).pathname
const catalog = JSON.parse(await Bun.file(`${NATIVE}locales/en.json`).text()) as Record<string, unknown> // English is the source
const at = (key: string) => key.split(".").reduce<unknown>((n, k) => (n && typeof n === "object" ? (n as Record<string, unknown>)[k] : undefined), catalog) as Record<string, unknown> | undefined
const isText = (n: unknown) => typeof n === "string"
for await (const abs of new Glob("src/**/*.rs").scan({ cwd: NATIVE, absolute: true })) {
  const file = relative(NATIVE, abs)
  const lines = (await Bun.file(abs).text()).split("\n")
  lines.forEach((text, i) => {
    if (text.trimStart().startsWith("//")) return // a comment may name the macros
    for (const m of text.matchAll(/\b(t!|tn)\(\s*"([\w.]+)"/g)) {
      const node = at(m[2]!)
      const ok = m[1] === "t!" ? isText(node) : isText(node?.one) && isText(node?.other)
      if (!ok) problems.push(`  apps/native/${file}:${i + 1} ${m[1]}("${m[2]}") is not in packages/i18n${m[1] === "tn" ? " as a plural" : ""}`)
    }
  })
}

// Plain words in the whole pt-BR interface (scripts/i18n-terms.ts): no new engineering jargon and none of the names
// the glossary retired. What exists today is frozen per (key, term) in packages/i18n/retired-terms.json: a new pair
// fails, and so does a paid one until `bun scripts/check-i18n.ts --update` locks it in.
const TERMS = new URL("../packages/i18n/retired-terms.json", import.meta.url).pathname
const pt = JSON.parse(await Bun.file(`${NATIVE}locales/pt-BR.json`).text()) as Record<string, unknown>
const used = terms(pt)
if (process.argv.includes("--update")) {
  await Bun.write(TERMS, `${JSON.stringify(used, null, 2)}\n`)
  console.log(`retired-terms.json atualizado: ${Object.values(used).flat().length} pares em ${Object.keys(used).length} chaves.`)
}
const frozen: Terms = (await Bun.file(TERMS).exists()) ? await Bun.file(TERMS).json() : {}
const { added, removed } = compareTerms(frozen, used)
for (const pair of added) problems.push(`  pt-BR ${pair}: technical or retired term (see the glossary)`)
for (const pair of removed) problems.push(`  pt-BR ${pair}: paid off; run \`bun scripts/check-i18n.ts --update\` to lock it in`)

if (problems.length) {
  console.error(`check:i18n falhou, texto fora do catálogo (use t() de @zorel/i18n):\n${problems.join("\n")}`)
  process.exit(1)
}
console.log("check:i18n ok")
