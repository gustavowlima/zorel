// Writes src/svg/<name>.svg (the one 24 drawing) from the source drawings, then checks every drawing
// (grid, live area, gaps; see check.ts). Run: bun run draw. Exits 1 when a drawing fails.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { checkSvg } from "./check.ts"
import { EXCEPTIONS } from "./exceptions.ts"
import { DRAW_SIZES, drawIcon } from "./pipeline.ts"
import { CANDIDATES, SOURCES } from "./sources.ts"

const OUT = new URL("../src/svg/", import.meta.url).pathname
mkdirSync(OUT, { recursive: true })
for (const f of readdirSync(OUT)) if (f.endsWith(".svg")) rmSync(OUT + f)
let bad = 0
for (const [name, fn] of Object.entries(SOURCES)) {
  if (CANDIDATES.includes(name)) continue
  for (const size of DRAW_SIZES) {
    const svg = drawIcon(fn, size)
    writeFileSync(`${OUT}${name}${size === 24 ? "" : `-${size}`}.svg`, svg)
    const r = checkSvg(svg, size, EXCEPTIONS[`${name}@${size}`] ?? EXCEPTIONS[name])
    if (!r.ok) {
      bad++
      console.log(`FAIL ${name} ${size}\n  ${r.issues.join("\n  ")}`)
    }
  }
}
console.log(`${Object.keys(SOURCES).length} icons x ${DRAW_SIZES.length} sizes, ${bad} failing`)
if (bad) process.exit(1)
