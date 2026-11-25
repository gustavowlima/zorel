// i18n check (ARCHITECTURE §10.1, D13): every key the native client asks for is in the catalog (packages/i18n), and the
// pt-BR interface has no new engineering jargon (scripts/i18n-terms.ts). Run: bun scripts/check-i18n.ts
import { Glob } from "bun"
import { relative } from "node:path"
import { compareTerms, type Terms, terms } from "./i18n-terms.ts"

const problems: string[] = []

// The native client (spec 019): rust-i18n returns the key itself when one is missing, so every key it asks for is
// checked against the exported catalog here. t!("a.b") is a text; tn("a.b", n) a plural ({ one, other }). The Rust
// crates that call them: the app, and the domain model (crates/zorel-model, spec 022 Phase 1), which keeps its own
// backend over the same catalog.
const NATIVE = new URL("../apps/desktop/", import.meta.url).pathname
const REPO = new URL("../", import.meta.url).pathname
const RUST_ROOTS = [NATIVE, new URL("../crates/zorel-model/", import.meta.url).pathname]
const catalog = JSON.parse(await Bun.file(`${NATIVE}locales/en.json`).text()) as Record<string, unknown> // English is the source
const at = (key: string) => key.split(".").reduce<unknown>((n, k) => (n && typeof n === "object" ? (n as Record<string, unknown>)[k] : undefined), catalog) as Record<string, unknown> | undefined
const isText = (n: unknown) => typeof n === "string"
for (const root of RUST_ROOTS) {
  for await (const abs of new Glob("src/**/*.rs").scan({ cwd: root, absolute: true })) {
    const file = relative(REPO, abs)
    const lines = (await Bun.file(abs).text()).split("\n")
    lines.forEach((text, i) => {
      if (text.trimStart().startsWith("//")) return // a comment may name the macros
      for (const m of text.matchAll(/\b(t!|tn)\(\s*"([\w.]+)"/g)) {
        const node = at(m[2]!)
        const ok = m[1] === "t!" ? isText(node) : isText(node?.one) && isText(node?.other)
        if (!ok) problems.push(`  ${file}:${i + 1} ${m[1]}("${m[2]}") is not in packages/i18n${m[1] === "tn" ? " as a plural" : ""}`)
      }
    })
  }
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
