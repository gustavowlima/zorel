// Small pieces the panels share: +/− counts, a status letter (never colour alone), empty state,
// and the file icon.
import { t } from "@zorel/i18n"
import { EmptyState } from "@zorel/ui"
import { File, FileCode, FileImage, FileJson, FileText, Folder, Inbox, type LucideIcon } from "lucide-react"
import { publicUrl } from "../../../components/logo-tile"
import type { FileStatus } from "./types"

export function Delta({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="pn-delta">
      <span className="pn-add">+{Math.round(added)}</span>
      <span className="pn-del">−{Math.round(removed)}</span>
    </span>
  )
}

const LETTER: Record<FileStatus, { letter: string; className: string; name: () => string }> = {
  added: { letter: "A", className: "pn-add", name: () => t("workspace.added") },
  modified: { letter: "M", className: "pn-mod", name: () => t("workspace.modified") },
  deleted: { letter: "D", className: "pn-del", name: () => t("workspace.deleted") }
}

/** A changed file's status as its letter (A, M, D) in a fixed column, named for assistive tech. */
export function StatusMark({ status }: { status: FileStatus }) {
  const { letter, className, name } = LETTER[status]
  return (
    <span className={`pn-status ${className}`} role="img" aria-label={name()}>
      {letter}
    </span>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="pn-empty">
      <EmptyState icon={Inbox} title={title} {...(hint ? { hint } : {})} />
    </div>
  )
}

const FAMILIES: [LucideIcon, string[]][] = [
  [FileCode, ["ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "kt", "swift", "c", "h", "cpp", "css", "html", "sh", "rb", "php", "vue", "svelte"]],
  [FileText, ["md", "txt", "mdx", "rst", "log"]],
  [FileImage, ["png", "jpg", "jpeg", "gif", "webp", "svg", "ico"]],
  [FileJson, ["json", "toml", "yaml", "yml", "lock"]]
]
const ICON_BY_EXT = new Map(FAMILIES.flatMap(([icon, exts]) => exts.map((e) => [e, icon] as const)))

// The coloured file-type marks in public/brand/filetypes/, by whole file name first, then by extension.
const SVG_BY_NAME: Record<string, string> = { dockerfile: "docker", "readme.md": "readme", license: "license", ".gitignore": "git", ".editorconfig": "editorconfig", "package.json": "node", "tsconfig.json": "tsconfig", "bun.lock": "bun", "bun.lockb": "bun" }
const SVG_BY_EXT: Record<string, string> = {
  ts: "ts", mts: "ts", cts: "ts", tsx: "react-ts", js: "js", mjs: "js", cjs: "js", jsx: "react", py: "python", rs: "rust", go: "go", java: "java", kt: "kotlin",
  swift: "swift", c: "c", h: "h", cpp: "cplus", cc: "cplus", hpp: "cplus", cs: "csharp", rb: "ruby", php: "php", vue: "vue", svelte: "svelte", lua: "lua", zig: "zig",
  ex: "elixir", exs: "elixir", sh: "shell", bash: "shell", zsh: "shell", fish: "shell", scss: "sass", sass: "sass", md: "markdown", mdx: "markdown", txt: "text",
  json: "brackets-yellow", yaml: "yaml", yml: "yaml", toml: "gear", ini: "gear", lock: "lock", csv: "csv", pdf: "pdf", svg: "svg", sql: "database", db: "database",
  sqlite: "database", patch: "patch", diff: "patch", png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", ico: "image", mp3: "audio", wav: "audio",
  ogg: "audio", m4a: "audio", mp4: "video", mov: "video", webm: "video", zip: "compressed", gz: "compressed", tar: "compressed", tgz: "compressed", "7z": "compressed"
}

/** The icon of a path: its coloured file-type mark when Zorel ships one, else a lucide icon of its family. */
export function FileIcon({ path, folder = false, size = 14 }: { path: string; folder?: boolean; size?: number }) {
  const name = baseName(path).toLowerCase()
  const extension = name.includes(".") ? (name.split(".").pop() ?? "") : ""
  const svg = folder ? undefined : (SVG_BY_NAME[name] ?? SVG_BY_EXT[extension])
  if (svg) return <img src={publicUrl(`brand/filetypes/${svg}.svg`)} width={size} height={size} alt="" aria-hidden draggable={false} className="pn-file-icon" />
  const Icon = folder ? Folder : (ICON_BY_EXT.get(extension) ?? File)
  return <Icon size={size} strokeWidth={1.6} aria-hidden className="pn-file-icon" />
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
