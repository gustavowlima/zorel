// Run with bun packages/ui/scripts/native-tokens.ts after changing the web tokens.
const css = await Bun.file(new URL("../src/tokens.css", import.meta.url)).text()
const definitions = new Map(Array.from(css.matchAll(/--([\w-]+):\s*([^;]+);/g), ([, name, value]) => [name!, value!.trim()]))

function resolve(name: string): string {
  const value = definitions.get(name)
  if (!value) throw new Error(`Missing UI token --${name}`)
  const alias = /^var\(--([\w-]+)\)$/.exec(value)
  if (alias) return resolve(alias[1]!)
  const modernRgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)$/.exec(value)
  if (modernRgb) return `rgba(${modernRgb.slice(1, 4).join(", ")}, ${Number(modernRgb[4]) / 100})`
  const opaque = /^rgba\((\d+), (\d+), (\d+), 1\)$/.exec(value)
  if (opaque) return `#${opaque.slice(1).map((part) => Number(part).toString(16).padStart(2, "0")).join("")}`
  if (/^(#[0-9a-f]{6}|rgba\(\d+, \d+, \d+, [\d.]+\))$/.test(value)) return value
  throw new Error(`Unsupported native color --${name}: ${value}`)
}

const names = {
  canvas: "bg-canvas", surface: "bg-surface", raised: "bg-raised", float: "bg-float",
  frame: "bg-frame", code: "bg-code", field: "bg-field", control: "bg-control", controlActive: "control-active",
  fill: "select", fillFaint: "bg-hover", text: "text", secondary: "text-secondary", muted: "text-muted", dim: "text-dim",
  accent: "accent", onAccent: "on-accent", accentText: "accent-text", accentSoft: "accent-soft",
  primary: "primary", onPrimary: "on-primary", past: "past", now: "now", next: "next",
  addSoft: "diff-add", delSoft: "diff-del", warning: "warning", warningSoft: "warning-soft",
  success: "success", successSoft: "success-soft", danger: "danger", dangerSoft: "danger-soft",
  border: "border", borderStrong: "border-floating", onAgent: "eye", eye: "eye"
}
const dark = Object.fromEntries(Object.entries(names).map(([key, token]) => [key, resolve(`color-${token}`)]))
const agentHues = Array.from({ length: 12 }, (_, i) => resolve(`color-agent-${i + 1}`))
// The empty screens' drawings and Mermaid's palette name CSS variables: these are the ones they use.
const DRAWN = ["eye", "bg-logo-tile", "illus-1", "illus-2", "illus-3", "illus-line-1", "illus-line-2", "illus-sheet", "illus-sheet-1", "illus-sheet-2", "illus-prong", "brand-blue", "brand-violet", "brand-soft", "on-accent", "text", "text-secondary", "text-dim", "bg-surface", "bg-canvas", "accent", "success", "warning", "danger", ...Array.from({ length: 7 }, (_, i) => `series-${i + 1}`)]
const drawn = Object.fromEntries(DRAWN.map((name) => [`--color-${name}`, resolve(`color-${name}`)]))
const kinds = { document: "document", sheet: "sheet", board: "board", table: "table", image: "image", pdf: "pdf", file: "file", html: "document", diagram: "board" }
const kindColor = Object.fromEntries(Object.entries(kinds).map(([key, token]) => [key, resolve(`kind-${token}`)]))
const output = new URL("../src/native-tokens.ts", import.meta.url)
const source = [`// Generated from tokens.css by packages/ui/scripts/native-tokens.ts.`, ...Object.entries({ dark, agentHues, kindColor, drawn }).map(([name, value]) => `export const ${name} = ${JSON.stringify(value, null, 2)} as const`)].join("\n\n") + "\n"
if (Bun.argv.includes("--check")) {
  if (await Bun.file(output).text() !== source) throw new Error("Regenerate the native UI tokens")
} else {
  await Bun.write(output, source)
}
