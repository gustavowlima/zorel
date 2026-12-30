// Mermaid's text to an SVG in the app's colours. The library is large and few replies need it, so it loads with the first diagram.
// `strict`: no HTML and no clicks in the diagram; what comes out is drawn as an <img> like any SVG (svg.ts).
import { readySvg } from "./svg"

/** A solid colour token as hex: Mermaid mixes colours itself, and it splits a palette at commas, which an rgba() has. */
function token(name: string) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  const rgb = /^rgba?\((\d+), (\d+), (\d+)/.exec(value)
  return rgb ? `#${rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, "0")).join("")}` : value
}

/** `share` of one hex colour over another. */
const over = (top: string, base: string, share: number) => `#${[1, 3, 5].map((i) => Math.round(Number.parseInt(top.slice(i, i + 2), 16) * share + Number.parseInt(base.slice(i, i + 2), 16) * (1 - share)).toString(16).padStart(2, "0")).join("")}`

function theme() {
  const [text, quiet, surface, line, ink, accent, edge] = ["--color-text", "--color-text-secondary", "--color-bg-surface", "--color-text-dim", "--color-bg-canvas", "--color-accent", "--color-series-1"].map(token) as [string, string, string, string, string, string, string]
  const node = over(accent, surface, 0.35)
  const series = Array.from({ length: 7 }, (_, i) => token(`--color-series-${i + 1}`))
  const all = {
    darkMode: true, useGradient: false, dropShadow: "none", background: surface, fontFamily: "Geist, system-ui, sans-serif", fontSize: "14px",
    primaryColor: node, primaryTextColor: text, primaryBorderColor: edge, secondaryColor: node, tertiaryColor: surface, lineColor: line, textColor: text, titleColor: text, noteBkgColor: node, noteTextColor: text, noteBorderColor: edge, edgeLabelBackground: surface, clusterBkg: surface, clusterBorder: line,
    pieTitleTextSize: "16px", pieTitleTextColor: text, pieLegendTextSize: "14px", pieLegendTextColor: quiet, pieSectionTextSize: "14px", pieSectionTextColor: ink, pieStrokeColor: surface, pieOuterStrokeWidth: "0px", pieOpacity: "1",
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`pie${i + 1}`, series[i % 7]])),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`cScale${i}`, series[i % 7]])),
    ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`cScaleLabel${i}`, ink])),
    ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`git${i}`, series[i % 7]])),
    xyChart: { backgroundColor: surface, titleColor: text, xAxisLabelColor: quiet, xAxisTitleColor: quiet, xAxisTickColor: line, xAxisLineColor: line, yAxisLabelColor: quiet, yAxisTitleColor: quiet, yAxisTickColor: line, yAxisLineColor: line, plotColorPalette: series.join(", ") }
  }
  return { variables: all, surface }
}

let count = 0
/** Rejects with Mermaid's reason when the text isn't a diagram it knows. */
export async function drawMermaid(text: string): Promise<string> {
  const { default: mermaid } = await import("mermaid")
  const { variables, surface } = theme()
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", suppressErrorRendering: true, theme: "base", look: "classic", htmlLabels: false, flowchart: { htmlLabels: false }, themeVariables: variables })
  const { svg } = await mermaid.render(`zr-mermaid-${++count}`, text)
  // Its own background: the drawing reads the same in the reply, expanded and in a downloaded file.
  const ready = readySvg(svg.replace(/^<svg([^>]*?)style="[^"]*"/, "<svg$1").replace(/^<svg/, `<svg style="background:${surface}"`))
  if (!ready) throw new Error("mermaid: its svg isn't valid")
  return ready
}
