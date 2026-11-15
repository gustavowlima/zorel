// Native UI ratchet (the native client's check:ui): screens and components size things with the tokens
// (theme/tokens.rs, from styles.css), the spacing scale (ui/space.rs), the type steps (tokens::TEXT_*), the face sizes
// (ui/face.rs FACE_*) and the page widths (ui/layout.rs), never a bare px number. Existing debt is frozen in
// apps/native/ui-baseline.json: a file may only go down, never up.
//   bun scripts/check-native-ui.ts            check (native:check runs it)
//   bun scripts/check-native-ui.ts --update   rewrite the baseline after paying debt down
import { Glob } from "bun"
import { relative } from "node:path"

const ROOT = new URL("../apps/native/", import.meta.url).pathname
const BASELINE = `${ROOT}ui-baseline.json`

interface Rule {
  readonly id: string
  readonly hint: string
  readonly pattern: RegExp
}

const RULES: ReadonlyArray<Rule> = [
  { id: "literal-px", hint: "use space::X*, a tokens:: size, layout::PAGE_W/PANEL_W or face::FACE_*", pattern: /\bpx\(\s*-?\d+(?:\.\d*)?\s*\)/g },
  { id: "literal-text-size", hint: "use a type step: tokens::TEXT_LABEL/TEXT_SMALL/TEXT_BODY/TEXT_LEAD/TEXT_TITLE/TEXT_DISPLAY", pattern: /\btext_size\(\s*px\(\s*\d/g },
  { id: "literal-size", hint: "a face: face::FACE_S/FACE_M/FACE_L/FACE_XL; an icon: icon::SM/MD", pattern: /\.size\(\s*\d+(?:\.\d*)?\s*\)/g }
]

type Counts = Record<string, Record<string, number>> // file → rule → count

async function scan(): Promise<Counts> {
  const counts: Counts = {}
  for await (const abs of new Glob("src/{screens,ui}/**/*.rs").scan({ cwd: ROOT, absolute: true })) {
    const file = relative(ROOT, abs)
    // Comments may mention anything; only code counts.
    const code = (await Bun.file(abs).text()).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
    for (const rule of RULES) {
      const n = code.match(rule.pattern)?.length ?? 0
      if (n) (counts[file] ??= {})[rule.id] = n
    }
  }
  return counts
}

const sorted = (c: Counts): Counts =>
  Object.fromEntries(Object.keys(c).sort().map((f) => [f, Object.fromEntries(Object.entries(c[f]!).sort(([a], [b]) => a.localeCompare(b)))]))

const now = await scan()
if (process.argv.includes("--update")) {
  await Bun.write(BASELINE, `${JSON.stringify(sorted(now), null, 2)}\n`)
  console.log(`apps/native/ui-baseline.json atualizado (${Object.keys(now).length} arquivos com dívida).`)
  process.exit(0)
}

const base: Counts = (await Bun.file(BASELINE).exists()) ? await Bun.file(BASELINE).json() : {}
const worse: string[] = []
const better: string[] = []
for (const file of new Set([...Object.keys(now), ...Object.keys(base)])) {
  for (const rule of RULES) {
    const was = base[file]?.[rule.id] ?? 0
    const is = now[file]?.[rule.id] ?? 0
    if (is > was) worse.push(`  ${file}: ${rule.id} ${was} → ${is} (${rule.hint})`)
    else if (is < was) better.push(`  ${file}: ${rule.id} ${was} → ${is}`)
  }
}
if (better.length) console.log(`Dívida de UI paga, rode \`bun scripts/check-native-ui.ts --update\` para travar:\n${better.join("\n")}`)
if (worse.length) {
  console.error(`check-native-ui falhou, a UI piorou:\n${worse.join("\n")}`)
  process.exit(1)
}
console.log("check-native-ui ok")
