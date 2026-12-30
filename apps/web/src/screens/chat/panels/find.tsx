// The Files tab's one search (find.rs): the files it names, at once, then the lines of code that have it, asked of the
// engine 200 ms after the last key or toggle; a newer search makes an older answer unwelcome. Code is grouped by file (a
// click folds the group), one row per matching line with the match marked. The arrows walk every result.
import { engine } from "../../../engine"
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { Button, Field, cx } from "@zorel/ui"
import { MatchCase, ChevronDown, ChevronRight, Regex, Sliders, WholeWord } from "@zorel/icons"
import { type ReactNode, type Ref, useEffect, useRef, useState } from "react"
import { ACTIVE_TOOL } from "../../../shell/top-bar"
import { filesNamed } from "./files-tree"
import { baseName, FileIcon, MONO, parentOf, StatusMark, Text, Tool } from "./ui"
import type { FindResult, WorkspaceFile } from "./types"

const DEBOUNCE_MS = 200
/** File names shown before "Show all", so the code stays in sight. */
const NAMES_SHOWN = 6
// shortcut: names past this are not listed, window the rows when someone needs to scroll more of them.
const NAMES_MAX = 200

/** The engine refused the query itself (a regular expression that does not compile). */
const badRequest = (error: unknown) => error instanceof EngineError && (error.body as { _tag?: string } | undefined)?._tag === "BadRequest"

export interface FindMatch {
  path: string
  line: number
  /** UTF-8 byte columns of the first match in the line. */
  start: number
  end: number
}

/** The search's own state, kept by the tab: opening a file and coming back finds it as it was. */
export function useFind(chatId: string) {
  const [text, setText] = useState("")
  const [flags, setFlags] = useState({ caseSensitive: false, wholeWord: false, regex: false })
  const [filters, setFilters] = useState(false)
  const [include, setInclude] = useState("")
  const [exclude, setExclude] = useState("")
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "ready"; result: FindResult } | { kind: "failed"; message: string }>({ kind: "idle" })
  const latest = useRef(0)

  useEffect(() => {
    const token = ++latest.current
    if (text.trim() === "") {
      setState({ kind: "idle" })
      return
    }
    setState((s) => (s.kind === "ready" ? s : { kind: "loading" }))
    const wait = setTimeout(() => {
      engine.panels
        .find(chatId, { text, ...flags, include: filters ? include : undefined, exclude: filters ? exclude : undefined })
        .then(
          (result) => token === latest.current && setState({ kind: "ready", result }),
          (error: unknown) => {
            console.warn("find in files", error)
            if (token === latest.current) setState({ kind: "failed", message: flags.regex && badRequest(error) ? t("explorer.findBadRegex") : t("explorer.findFailed") })
          }
        )
    }, DEBOUNCE_MS)
    return () => clearTimeout(wait)
  }, [chatId, text, flags, filters, include, exclude])

  return { text, setText, flags, setFlags, filters, setFilters, include, setInclude, exclude, setExclude, state }
}

/** Moves the focus among the results; false when there is none that way. */
export function focusResult(list: HTMLElement | null, delta: 1 | -1): boolean {
  const rows = [...(list?.querySelectorAll<HTMLElement>("[data-result]") ?? [])]
  const next = rows[rows.indexOf(document.activeElement as HTMLElement) + delta]
  next?.focus()
  return next !== undefined
}

interface FindResultsProps {
  ref: Ref<HTMLDivElement>
  find: ReturnType<typeof useFind>
  files: readonly WorkspaceFile[]
  /** The file open beside the results. */
  current: string | null
  onOpen: (match: FindMatch) => void
  onOpenFile: (path: string) => void
  onFileMenu: (path: string, event: React.MouseEvent) => void
  /** Up from the first result: back to the field. */
  onLeave: () => void
}

export function FindResults({ ref, find, files, current, onOpen, onOpenFile, onFileMenu, onLeave }: FindResultsProps) {
  const { text, flags, setFlags, filters, setFilters, state } = find
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const [allNames, setAllNames] = useState(false)
  useEffect(() => setAllNames(false), [text])

  const named = filesNamed(files, text)
  const names = named.slice(0, allNames ? NAMES_MAX : NAMES_SHOWN)
  const code = state.kind === "ready" ? state.result : null
  const toggle = (key: keyof typeof flags, label: string, icon: typeof Regex) => (
    <Tool icon={icon} label={label} className={ACTIVE_TOOL} aria-pressed={flags[key]} data-active={flags[key] || undefined} onPress={() => setFlags({ ...flags, [key]: !flags[key] })} />
  )
  const fold = (path: string) => {
    const next = new Set(folded)
    if (!next.delete(path)) next.add(path)
    setFolded(next)
  }
  const walk = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || !(event.target as HTMLElement).matches("[data-result]")) return
    event.preventDefault()
    if (!focusResult(event.currentTarget, event.key === "ArrowDown" ? 1 : -1) && event.key === "ArrowUp") onLeave()
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the arrows move the focus among the buttons inside, which work without them.
    <div ref={ref} className="flex-1 overflow-y-auto px-3 pb-3" onKeyDown={walk}>
      {named.length > 0 && (
        <section aria-label={t("workspace.files")}>
          <Heading title={t("workspace.files")} count={named.length} />
          {names.map((file) => (
            <button type="button" key={file.path} data-result className={ROW} data-selected={file.path === current || undefined} title={file.path} onClick={() => onOpenFile(file.path)} onContextMenu={(event) => onFileMenu(file.path, event)}>
              <FileIcon path={file.path} />
              <Place path={file.path} />
              {file.status && <StatusMark status={file.status} />}
            </button>
          ))}
          {names.length < named.length && !allNames && (
            <Button variant="link" size="xs" className="mx-2 my-1" onPress={() => setAllNames(true)}>
              {t("activity.showAll")}
            </Button>
          )}
        </section>
      )}
      <section aria-label={t("explorer.inCode")}>
        <Heading title={t("explorer.inCode")} count={code?.matches ?? null}>
          {toggle("caseSensitive", t("explorer.caseSensitive"), MatchCase)}
          {toggle("wholeWord", t("explorer.wholeWord"), WholeWord)}
          {toggle("regex", t("explorer.regex"), Regex)}
          <Tool icon={Sliders} label={t("explorer.filters")} className={ACTIVE_TOOL} aria-pressed={filters} data-active={filters || undefined} onPress={() => setFilters(!filters)} />
        </Heading>
        {filters && (
          <div className="flex flex-col gap-1.5 px-2 pt-1 pb-2">
            <Field label={t("explorer.include")} hideLabel placeholder={t("explorer.include")} value={find.include} onChange={find.setInclude} />
            <Field label={t("explorer.exclude")} hideLabel placeholder={t("explorer.exclude")} value={find.exclude} onChange={find.setExclude} />
          </div>
        )}
        <div role="status">
          {state.kind === "loading" && <Text className={NOTE}>{t("explorer.searching")}</Text>}
          {code?.files.length === 0 && <Text className={NOTE}>{t("explorer.findNone")}</Text>}
          {state.kind === "failed" && <Text tone="error" className={NOTE}>{state.message}</Text>}
          {code?.truncated && <Text tone="warn" className={NOTE}>{t("explorer.findTruncated")}</Text>}
        </div>
        {code?.files.map((file) => {
          const closed = folded.has(file.path)
          const Chevron = closed ? ChevronRight : ChevronDown
          return (
            <div key={file.path}>
              <button type="button" data-result className={ROW} aria-expanded={!closed} title={file.path} onClick={() => fold(file.path)}>
                <Chevron size={14} aria-hidden className="flex-none text-fg-muted" />
                <FileIcon path={file.path} />
                <Place path={file.path} />
                <Count>{file.lines.reduce((sum, line) => sum + line.ranges.length, 0)}</Count>
              </button>
              {!closed &&
                file.lines.map((line) => {
                  const first = line.ranges[0]
                  return (
                    <button
                      type="button"
                      key={line.line}
                      data-result
                      className={cx(ROW, "h-7 pl-3")}
                      onClick={() => first && onOpen({ path: file.path, line: line.line, start: line.offset + first.start, end: line.offset + first.end })}
                    >
                      <span className="min-w-7 flex-none text-right text-label text-fg-dim tabular-nums">{line.line}</span>
                      <span className={cx("min-w-0 truncate text-label", MONO)}>
                        <Marked preview={line.preview} ranges={line.ranges} />
                      </span>
                    </button>
                  )
                })}
            </div>
          )
        })}
      </section>
    </div>
  )
}

const ROW = "flex h-8 w-full cursor-default items-center gap-2 rounded-control bg-transparent px-2 text-left text-small text-fg-secondary [font-family:inherit] hover:bg-hover focus-visible:bg-select focus-visible:text-fg data-[selected]:bg-select data-[selected]:text-fg touch:min-h-11"
const NOTE = "px-2 py-1 text-small"

function Heading({ title, count, children }: { title: string; count: number | null; children?: ReactNode }) {
  return (
    <div className="flex h-9 items-center gap-2 pl-2">
      <span className="text-label font-medium text-fg-muted">{title}</span>
      {count !== null && <Count>{count}</Count>}
      <span className="flex-1" />
      <span className="flex gap-0.5">{children}</span>
    </div>
  )
}

const Count = ({ children }: { children: ReactNode }) => <span className="flex-none text-label text-fg-dim tabular-nums">{children}</span>

/** A file's name, then the folder it is in. */
const Place = ({ path }: { path: string }) => (
  <span className="flex min-w-0 flex-1 items-baseline gap-2">
    <span className="min-w-0 flex-none truncate">{baseName(path)}</span>
    <span className="min-w-0 truncate text-label text-fg-dim">{parentOf(path)}</span>
  </span>
)

/** The line's preview with its matches marked; ranges are UTF-8 bytes of the preview. */
function Marked({ preview, ranges }: { preview: string; ranges: ReadonlyArray<{ start: number; end: number }> }) {
  const bytes = new TextEncoder().encode(preview)
  const decode = (from: number, to: number) => new TextDecoder().decode(bytes.slice(from, to))
  const parts: Array<{ text: string; hit: boolean }> = []
  let at = 0
  for (const range of ranges) {
    if (range.start > at) parts.push({ text: decode(at, range.start), hit: false })
    parts.push({ text: decode(range.start, range.end), hit: true })
    at = range.end
  }
  if (at < bytes.length) parts.push({ text: decode(at, bytes.length), hit: false })
  return (
    <>
      {/* biome-ignore lint/suspicious/noArrayIndexKey: parts are consecutive slices of one string and have no id. */}
      {parts.map((part, i) => (part.hit ? <mark key={i} className="rounded-tag bg-accent-soft text-accent-text">{part.text}</mark> : part.text))}
    </>
  )
}
