// Small pieces the panels share: +/− counts, a status letter (never colour alone), empty state,
// and the file icon.
import { t } from "@zorel/i18n"
import { File, FileCode, FileImage, FileJson, FileText, Folder } from "lucide-react"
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
      <strong>{title}</strong>
      {hint && <span>{hint}</span>}
    </div>
  )
}

const CODE = new Set(["ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "kt", "swift", "c", "h", "cpp", "css", "html", "sh", "rb", "php", "vue", "svelte"])
const TEXT = new Set(["md", "txt", "mdx", "rst", "log"])
const IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp", "svg", "ico"])
const DATA = new Set(["json", "toml", "yaml", "yml", "lock"])

/** The icon of a path by its extension (apps/desktop/src/ui/file_kind.rs keeps the full table; this is its families). */
export function FileIcon({ path, folder = false, size = 14 }: { path: string; folder?: boolean; size?: number }) {
  const extension = path.includes(".") ? (path.split(".").pop() ?? "").toLowerCase() : ""
  const Icon = folder ? Folder : CODE.has(extension) ? FileCode : TEXT.has(extension) ? FileText : IMAGE.has(extension) ? FileImage : DATA.has(extension) ? FileJson : File
  return <Icon size={size} strokeWidth={1.6} aria-hidden className="pn-file-icon" />
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
