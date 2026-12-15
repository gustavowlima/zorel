// Find in files (apps/desktop/src/screens/chat/find.rs): the chat's folder searched line by line. Each keystroke or
// toggle waits 200 ms, then asks the engine; a newer search makes an older answer unwelcome. Results are grouped by
// file (a click folds the group), one row per matching line with the match marked.
import { engine } from "../../../engine"
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { IconButton, SearchField, cx } from "@zorel/ui"
import { MatchCase, ChevronDown, ChevronRight, Regex, Sliders, WholeWord } from "@zorel/icons"
import { useEffect, useRef, useState } from "react"
import { baseName, FileIcon, MONO, Text } from "./ui"
import { Loading } from "../../../components/loaded"
import type { FindResult } from "./types"

const DEBOUNCE_MS = 200

/** The engine refused the query itself (a regular expression that does not compile). */
const badRequest = (error: unknown) => error instanceof EngineError && (error.body as { _tag?: string } | undefined)?._tag === "BadRequest"

export interface FindMatch {
  path: string
  line: number
  /** UTF-8 byte columns of the first match in the line. */
  start: number
  end: number
}

interface FindViewProps {
  chatId: string
  onOpen: (match: FindMatch) => void
  /** Ctrl/⌘+Shift+F from the tab focuses the field: the tab bumps this number. */
  focusSignal: number
}

export function FindView({ chatId, onOpen, focusSignal }: FindViewProps) {
  const [text, setText] = useState("")
  const [flags, setFlags] = useState({ caseSensitive: false, wholeWord: false, regex: false })
  const [filters, setFilters] = useState(false)
  const [include, setInclude] = useState("")
  const [exclude, setExclude] = useState("")
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "ready"; result: FindResult } | { kind: "failed"; message: string }>({ kind: "idle" })
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set())
  const latest = useRef(0)
  const field = useRef<HTMLInputElement>(null)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `focusSignal` is only a trigger: a new value focuses the field.
  useEffect(() => field.current?.focus(), [focusSignal])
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

  const toggle = (key: keyof typeof flags, label: string, Icon: typeof Regex) => (
    <IconButton className={ON} icon={Icon} label={label} aria-pressed={flags[key]} data-on={flags[key] || undefined} onPress={() => setFlags({ ...flags, [key]: !flags[key] })} />
  )
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-1 px-3 py-2">
        <SearchField fill inputRef={field} label={t("explorer.findPlaceholder")} value={text} onChange={setText} />
        {toggle("caseSensitive", t("explorer.caseSensitive"), MatchCase)}
        {toggle("wholeWord", t("explorer.wholeWord"), WholeWord)}
        {toggle("regex", t("explorer.regex"), Regex)}
        <IconButton className={ON} icon={Sliders} label={t("explorer.filters")} aria-pressed={filters} data-on={filters || undefined} onPress={() => setFilters(!filters)} />
      </div>
      {filters && (
        <div className="flex flex-col gap-2">
          <input className="zr-input" aria-label={t("explorer.include")} placeholder={t("explorer.include")} value={include} onChange={(e) => setInclude(e.target.value)} />
          <input className="zr-input" aria-label={t("explorer.exclude")} placeholder={t("explorer.exclude")} value={exclude} onChange={(e) => setExclude(e.target.value)} />
        </div>
      )}
      <div className="flex-1 overflow-y-auto" aria-live="polite">
        {state.kind === "loading" && <Loading label={t("common.loading")} />}
        {state.kind === "failed" && <Text tone="error" className="p-4">{state.message}</Text>}
        {state.kind === "ready" && state.result.files.length === 0 && <Text className="p-4">{t("explorer.findNone")}</Text>}
        {state.kind === "ready" && state.result.files.length > 0 && (
          <>
            <Text className="p-4">
              {t("explorer.findResults", { count: state.result.matches })} {t("explorer.findInFiles", { count: state.result.files.length })}
            </Text>
            {state.result.truncated && <Text tone="warn" className="p-4">{t("explorer.findTruncated")}</Text>}
            {state.result.files.map((file) => {
              const closed = folded.has(file.path)
              const count = file.lines.reduce((sum, line) => sum + line.ranges.length, 0)
              return (
                <div key={file.path}>
                  <button
                    type="button"
                    className={FIND_ROW}
                    aria-expanded={!closed}
                    onClick={() => {
                      const next = new Set(folded)
                      if (closed) next.delete(file.path)
                      else next.add(file.path)
                      setFolded(next)
                    }}
                  >
                    {closed ? <ChevronRight size={16} aria-hidden /> : <ChevronDown size={16} aria-hidden />}
                    <FileIcon path={file.path} />
                    <span className="min-w-0 truncate">{baseName(file.path)}</span>
                    <Text as="span" className="min-w-0 flex-1 truncate">{file.path}</Text>
                    <span className="text-small text-fg-muted">{count}</span>
                  </button>
                  {!closed &&
                    file.lines.map((line) => {
                      const first = line.ranges[0]
                      return (
                        <button
                          type="button"
                          key={line.line}
                          className={cx(FIND_ROW, "pl-8 text-small")}
                          onClick={() => first && onOpen({ path: file.path, line: line.line, start: line.offset + first.start, end: line.offset + first.end })}
                        >
                          <span className="w-9 flex-none pr-1.5 text-right text-fg-dim">{line.line}</span>
                          <span className={cx("min-w-0 truncate text-small", MONO)}>
                            <Marked preview={line.preview} ranges={line.ranges} />
                          </span>
                        </button>
                      )
                    })}
                </div>
              )
            })}
          </>
        )}
      </div>
    </div>
  )
}

const FIND_ROW = "flex min-h-(--control-h-sm) w-full items-center gap-1.5 bg-transparent px-3 py-1 text-left text-fg-secondary [font:inherit] hover:bg-hover"
const ON = "data-[on]:bg-accent-soft data-[on]:text-accent-text"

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
