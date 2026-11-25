// Native UI ratchet (the native client's check:ui; scanner and its rules in scripts/native-ui-scan.ts): every size in
// apps/desktop/src comes from the scales (space::, tokens::, layout::, face::, icon::), never written by hand. The sizes
// written by hand today are frozen, one by one, in apps/desktop/ui-baseline.json. Any difference fails:
// - a new one (or one more of the same) is a regression;
// - one paid off fails too until `--update` locks the lower count in, so its room can't be spent again.
// The scales' own numbers are frozen too, in apps/desktop/ui-scales.json: a new, changed or removed `pub const` in
// ui/space.rs, layout.rs, face.rs or icon.rs fails until the Designer reviews it and `--update` records it. GPUI's
// font utilities (.text_xs(), .text_sm()…) always fail: text takes a type step. A `.text_size(…)` outside
// ui/type_scale.rs counts like a hand-written size, even on a scale with its line height: type_step / type_size do it.
//   bun scripts/check-native-ui.ts            check (first step of desktop:check)
//   bun scripts/check-native-ui.ts --update   rewrite both files after paying debt down or a reviewed scale change
// NATIVE_UI_ROOT points it at another apps/desktop (the tests use a temporary one).
import { Glob } from "bun"
import { relative } from "node:path"
import { type Counts, compare, compareScales, count, hits, SCALE_FILES, type Scales, scaleConstants } from "./native-ui-scan.ts"

const ROOT = process.env.NATIVE_UI_ROOT ?? new URL("../apps/desktop/", import.meta.url).pathname
const BASELINE = `${ROOT.replace(/\/?$/, "/")}ui-baseline.json`
const SCALES = `${ROOT.replace(/\/?$/, "/")}ui-scales.json`
// theme/tokens.rs holds the token values, the source of the scales: not a use of them.
const SKIP = new Set(["src/theme/tokens.rs"])

const files: Record<string, string> = {}
for await (const abs of new Glob("src/**/*.rs").scan({ cwd: ROOT, absolute: true })) {
  const file = relative(ROOT, abs)
  if (!SKIP.has(file)) files[file] = await Bun.file(abs).text()
}
const now = count(files)
const scales: Scales = Object.fromEntries(SCALE_FILES.filter((f) => files[f] !== undefined).map((f) => [f, scaleConstants(files[f]!)]))

if (process.argv.includes("--update")) {
  await Bun.write(BASELINE, `${JSON.stringify(now, null, 2)}\n`)
  await Bun.write(SCALES, `${JSON.stringify(scales, null, 2)}\n`)
  const total = Object.values(now).reduce((n, f) => n + Object.values(f).reduce((a, b) => a + b, 0), 0)
  console.log(`apps/desktop/ui-baseline.json atualizado: ${total} medidas à mão em ${Object.keys(now).length} arquivos.`)
  process.exit(0)
}

const base: Counts = (await Bun.file(BASELINE).exists()) ? await Bun.file(BASELINE).json() : {}
const { worse, better } = compare(base, now)
if (worse.length) {
  // Where: the lines holding each size that grew.
  const where = worse.map(({ file, key, was, is }) => {
    const lines = hits(files[file] ?? "", file)
      .filter((h) => h.key === key)
      .map((h) => h.line)
    const hint = key.startsWith(".text_size(") ? " — use type_step ou type_size com um degrau" : ""
    return `  ${file}: ${key} ${was} → ${is} (linha ${lines.join(", ")})${hint}`
  })
  console.error(
    `check-native-ui falhou, medida escrita à mão (use space::, tokens::, layout::, face:: ou icon::):\n${where.join("\n")}`
  )
}
if (better.length) {
  const paid = better.map(({ file, key, was, is }) => `  ${file}: ${key} ${was} → ${is}`)
  console.error(`check-native-ui: dívida paga; rode \`bun scripts/check-native-ui.ts --update\` para travar:\n${paid.join("\n")}`)
}
// GPUI's font utilities never come back (design spec phase 3 §4): a size comes from a type step, whatever the baseline.
const fonts = Object.entries(files).flatMap(([file, src]) =>
  hits(src)
    .filter((h) => /^\.text_(?:xs|sm|base|lg|xl|2xl|3xl|4xl)\(\)$/.test(h.key))
    .map((h) => `  ${file}:${h.line} ${h.key}`)
)
if (fonts.length)
  console.error(`check-native-ui: utilitário de fonte do GPUI (use type_step ou type_size com um degrau):\n${fonts.join("\n")}`)

const reviewed: Scales = (await Bun.file(SCALES).exists()) ? await Bun.file(SCALES).json() : {}
const unreviewed = compareScales(reviewed, scales)
if (unreviewed.length)
  console.error(
    `check-native-ui: constante de escala nova, mudada ou removida sem revisão (o Designer revisa; depois \`--update\`):\n${unreviewed.join("\n")}`
  )
if (worse.length || better.length || unreviewed.length || fonts.length) process.exit(1)
console.log("check-native-ui ok")
