// A brand's tile: its logo from public/brand/<kind>/<id>.svg on the light logo tile (design ConnectorCard lXk2TF_GNm:
// most marks are black-on-transparent), else the name's initial on the caller's own tile. The logo is decorative: the
// name always sits next to it.

/** The shipped logos, by the file names in public/brand/<kind>/ (keep in step when adding a file). */
export const LOGOS = {
  connectors: ["airtable", "atlassian", "canva", "clickup", "figma", "github", "huggingface", "intercom", "linear", "notion", "paypal", "sentry", "square", "stripe", "supabase", "todoist", "vercel", "webflow", "wix"],
  providers: ["antigravity", "claude", "codex", "gemini", "lmstudio", "ollama", "opencode", "openrouter"]
} as const satisfies Record<string, readonly string[]>

export type LogoKind = keyof typeof LOGOS

/** "Hugging Face" / "hugging-face" → "huggingface": ids and names compare on letters and digits only. */
const keyOf = (word: string) => word.toLowerCase().replace(/[^a-z0-9]/g, "")

/** The first of `candidates` (ids, then names) that has a logo of this kind. */
export function logoOf(kind: LogoKind, candidates: readonly (string | undefined)[]): string | null {
  const known: readonly string[] = LOGOS[kind]
  return candidates.map((c) => keyOf(c ?? "")).find((k) => known.includes(k)) ?? null
}

/** A file under public/: relative to the page's base, so it works under Vite's `base: "./"`, the engine and Tauri. */
export const publicUrl = (path: string) => `${import.meta.env.BASE_URL}${path}`

export function LogoTile({ kind, name, ids = [], className }: { kind: LogoKind; name: string; ids?: readonly (string | undefined)[]; className: string }) {
  const logo = logoOf(kind, [...ids, name])
  if (!logo) return <span className={className} aria-hidden>{name.slice(0, 1).toUpperCase()}</span>
  return (
    <span className={`${className} logo-tile`} aria-hidden>
      <img className="logo-tile-img" src={publicUrl(`brand/${kind}/${logo}.svg`)} alt="" draggable={false} />
    </span>
  )
}
