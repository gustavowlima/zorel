// A page an agent wrote (HTML with its own scripts), ready for the frame it runs in: apart from Zorel (an opaque origin, no
// cookies, no storage) and with no network. The frame's sandbox and headers are the wall; the policy written here is the
// same rule again, for a frame with no headers of its own (the phone's web view).
import { PAGE_POLICY } from "@zorel/contracts/page"
import { dark, drawn } from "./native-tokens"

/** The colours a page may use to look like the app around it (the agent's tool names them). */
const LOOK = {
  "--background": dark.canvas, "--card": dark.surface, "--muted": dark.raised, "--foreground": dark.text, "--muted-foreground": dark.muted, "--border": dark.border,
  "--primary": dark.primary, "--primary-foreground": dark.onPrimary, "--accent": dark.accentText, "--success": dark.success, "--warning": dark.warning, "--danger": dark.danger,
  ...Object.fromEntries(([1, 2, 3, 4, 5, 6, 7] as const).map((n) => [`--chart-${n}`, drawn[`--color-series-${n}`]])),
  "--radius": "12px", "--font-sans": "system-ui, sans-serif", "--font-mono": "ui-monospace, monospace"
}

// Says how tall the page is and hands a pressed web link to Zorel: the frame itself can go nowhere.
const KIT = `addEventListener("click",function(e){var a=e.target.closest&&e.target.closest("a[href]");if(a&&/^https?:/i.test(a.href)&&a.getAttribute("href")[0]!=="#"){e.preventDefault();parent.postMessage({zorel:"link",href:a.href},"*")}});new ResizeObserver(function(){parent.postMessage({zorel:"height",height:document.documentElement.getBoundingClientRect().height},"*")}).observe(document.documentElement)`

/** What goes before the page, so its own styles win over ours; the parser takes the page's own doctype and <html> after it. */
const HEAD = `<!doctype html><meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>:root{${Object.entries(LOOK).map(([k, v]) => `${k}:${v}`).join(";")}}body{font-family:var(--font-sans)}</style><script>${KIT}</script>`

export const pageDocument = (html: string) => HEAD + html

/** What a page told the app, checked: it is written by whoever wrote the page. */
export function pageSaid(data: unknown): { readonly height: number } | { readonly link: string } | undefined {
  const said = data as { zorel?: unknown; height?: unknown; href?: unknown } | null | undefined
  if (said?.zorel === "height" && typeof said.height === "number" && Number.isFinite(said.height)) return { height: Math.ceil(said.height) }
  if (said?.zorel === "link" && typeof said.href === "string" && /^https?:\/\//i.test(said.href)) return { link: said.href.slice(0, 2000) }
  return undefined
}
