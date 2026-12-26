// Small pieces the panels share: +/− counts, a status letter (never colour alone), empty state,
// and the file icon.
import { t } from "@zorel/i18n"
import { EmptyState, IconButton, type IconButtonProps, ScrollRow, Tooltip, cx } from "@zorel/ui"
import { type ReactNode, useEffect, useRef } from "react"
import { FileIcon as File, FileIcon as FileCode, FileImage, FileIcon as FileJson, DocumentIcon, Folder, type ZIcon } from "@zorel/icons"
import { publicUrl } from "../../../components/logo-tile"
import type { FileStatus } from "./types"

// ponytail: no --font-mono token yet, so the monospace stack lives here once (a token would replace it).
export const MONO = "font-[ui-monospace,SF_Mono,Menlo,Consolas,monospace]"

const TONES = { muted: "text-body text-fg-muted", error: "text-small text-danger", ok: "text-small text-success", warn: "text-small text-warning" } as const

/** A line of text in one of the panel tones (muted note, error, success, warning); `as` picks the element. */
export function Text({ tone = "muted", as: Tag = "p", className, children, ...rest }: { tone?: keyof typeof TONES; as?: "p" | "span" | "div"; className?: string; children?: ReactNode; role?: string }) {
  return (
    <Tag {...rest} className={cx("m-0", TONES[tone], className)}>
      {children}
    </Tag>
  )
}

/** A vertical stack of sections with the panel's own padding. */
export function PanelBody({ children, padded = true }: { children: ReactNode; padded?: boolean }) {
  return <div className={cx("flex flex-col gap-4", padded && "p-4")}>{children}</div>
}

/** A right-aligned row of buttons (`start` aligns them to the left). */
export function Actions({ children, start = false, className }: { children: ReactNode; start?: boolean; className?: string }) {
  return <div className={cx("flex items-center gap-2", start ? "justify-start" : "justify-end", className)}>{children}</div>
}

/** A list without bullets; `cards` spaces its items apart. */
export function Rows({ children, cards = false, className, ...rest }: { children: ReactNode; cards?: boolean; className?: string; "aria-label"?: string }) {
  return (
    <ul {...rest} className={cx("m-0 flex list-none flex-col p-0", cards && "gap-2", className)}>
      {children}
    </ul>
  )
}

const ROW = "flex w-full min-h-(--control-h) items-center gap-2 rounded-row px-2 py-1 text-left text-body text-fg-secondary"
/** A row that does not press (an `li` of a list). */
export const STATIC_ROW = ROW
/** A row that presses: hover and the selected state (`data-selected`) tint it. Works on a React Aria Button and on a plain button. */
export const PRESS_ROW = cx(ROW, "bg-transparent hover:bg-hover data-[hovered]:bg-hover data-[selected]:bg-select data-[selected]:text-fg")

/** A Button that fills a row keeps still: the press that shrinks a button would open a gap at the row's ends. */
export const STILL = "data-[pressed]:scale-100 data-[hovered]:not-data-[disabled]:translate-y-0"

/** The initials of a person in a small disc. */
export function Initials({ children }: { children: ReactNode }) {
  return <span className="inline-flex size-7 flex-none items-center justify-center rounded-full bg-control text-label font-semibold text-fg-secondary">{children}</span>
}

export const TAB_CHIP =
  "inline-flex h-(--control-h-sm) max-w-45 flex-none items-center rounded-control-sm pl-3 text-body-xs text-fg-muted hover:bg-hover data-[ended]:text-fg-dim data-[selected]:bg-surface data-[selected]:text-fg"

/** An action of a panel's own bar: its icon, and its name on hover (`hint` adds the keys). */
export function Tool({ hint, ...button }: IconButtonProps & { hint?: string }) {
  return (
    <Tooltip text={hint ? `${button.label} (${hint})` : button.label}>
      <IconButton size="xs" {...button} />
    </Tooltip>
  )
}

/** A tab of a panel strip: a pill holding a label button and, beside it, a close button. `selected` and `ended` ride on data attributes. */
export function TabChip({ selected = false, ended = false, className, children, ...rest }: { selected?: boolean; ended?: boolean; className?: string; children: ReactNode; role?: string; onContextMenu?: (e: React.MouseEvent) => void }) {
  return (
    <span
      {...rest}
      data-selected={selected || undefined}
      data-ended={ended || undefined}
      className={cx(TAB_CHIP, className)}
    >
      {children}
    </span>
  )
}

/** A row of tabs: arrows and a soft fade where it hides more, and the tab shown (`active`) always in sight. */
export function TabStrip({ label, active, className, children }: { label: string; active: string | null | undefined; className?: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    strip.current?.querySelector("[role=tab][aria-selected=true]")?.scrollIntoView?.({ block: "nearest", inline: "nearest" })
  }, [active])
  return (
    <div ref={strip} role="tablist" aria-label={label} className={cx("min-w-0 flex-1", className)}>
      <ScrollRow labels={{ back: t("explorer.tabsBack"), forward: t("explorer.tabsForward") }} className="[&_[role=tab]]:scroll-mx-20 [&_.zr-scrollrow-inner]:gap-1">
        {children}
      </ScrollRow>
    </div>
  )
}

const TAB_LABEL = "inline-flex min-w-0 cursor-default items-center gap-2 bg-transparent p-0 text-inherit [font:inherit]"
/** The label button inside a <TabChip> (the element that carries role=tab). */
export function TabLabel({ className, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...props} className={cx(TAB_LABEL, className)} />
}

export function Delta({ added, removed }: { added: number; removed: number }) {
  return (
    <span className="inline-flex flex-none gap-1.5 text-small">
      <span className="text-success">+{Math.round(added)}</span>
      <span className="text-danger">−{Math.round(removed)}</span>
    </span>
  )
}

const LETTER: Record<FileStatus, { letter: string; className: string; name: () => string }> = {
  added: { letter: "A", className: "text-success", name: () => t("workspace.added") },
  modified: { letter: "M", className: "text-warning", name: () => t("workspace.modified") },
  deleted: { letter: "D", className: "text-danger", name: () => t("workspace.deleted") }
}

/** A changed file's status as its letter (A, M, D) in a fixed column, named for assistive tech. */
export function StatusMark({ status }: { status: FileStatus }) {
  const { letter, className, name } = LETTER[status]
  return (
    <span className={cx("inline-block w-3.5 flex-none text-center text-small font-semibold", className)} role="img" aria-label={name()}>
      {letter}
    </span>
  )
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 px-4 py-8 text-center">
      <EmptyState scene="terminal" title={title} {...(hint ? { hint } : {})} />
    </div>
  )
}

const FAMILIES: [ZIcon, string[]][] = [
  [FileCode, ["ts", "tsx", "js", "jsx", "mjs", "cjs", "rs", "py", "go", "java", "kt", "swift", "c", "h", "cpp", "css", "html", "sh", "rb", "php", "vue", "svelte"]],
  [DocumentIcon, ["md", "txt", "mdx", "rst", "log"]],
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

/** The icon of a path: its coloured file-type mark when Zorel ships one, else an icon of its family. */
export function FileIcon({ path, folder = false, size = 14 }: { path: string; folder?: boolean; size?: number }) {
  const name = baseName(path).toLowerCase()
  const extension = name.includes(".") ? (name.split(".").pop() ?? "") : ""
  const svg = folder ? undefined : (SVG_BY_NAME[name] ?? SVG_BY_EXT[extension])
  if (svg) return <img src={publicUrl(`brand/filetypes/${svg}.svg`)} width={size} height={size} alt="" aria-hidden draggable={false} className="flex-none text-fg-muted" />
  const Icon = folder ? Folder : (ICON_BY_EXT.get(extension) ?? File)
  return <Icon size={size} aria-hidden className="flex-none text-fg-muted" />
}

export const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1)
export const parentOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "")
