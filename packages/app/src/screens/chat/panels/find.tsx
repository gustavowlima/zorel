// Find in files (apps/desktop/src/screens/chat/find.rs): the chat's folder searched line by line. Each keystroke or
// toggle waits 200 ms, then asks the engine; a newer search makes an older answer unwelcome. Results are grouped by
// file (a click folds the group), one row per matching line with the match marked.
import { engine } from "../../../engine"
import { EngineError } from "@zorel/client"
import { t } from "@zorel/i18n"
import { IconButton } from "@zorel/ui"
import { CaseSensitive, ChevronDown, ChevronRight, Regex, SlidersHorizontal, WholeWord } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { baseName, FileIcon } from "./ui"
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
    <IconButton icon={Icon} label={label} aria-pressed={flags[key]} data-on={flags[key] || undefined} onPress={() => setFlags({ ...flags, [key]: !flags[key] })} />
  )
  return (
    <div className="pn-find">
      <div className="pn-find-bar">
        <input ref={field} className="zr-input" type="search" aria-label={t("explorer.findPlaceholder")} placeholder={t("explorer.findPlaceholder")} value={text} onChange={(e) => setText(e.target.value)} />
        {toggle("caseSensitive", t("explorer.caseSensitive"), CaseSensitive)}
        {toggle("wholeWord", t("explorer.wholeWord"), WholeWord)}
        {toggle("regex", t("explorer.regex"), Regex)}
        <IconButton icon={SlidersHorizontal} label={t("explorer.filters")} aria-pressed={filters} data-on={filters || undefined} onPress={() => setFilters(!filters)} />
      </div>
      {filters && (
        <div className="pn-stack">
          <input className="zr-input" aria-label={t("explorer.include")} placeholder={t("explorer.include")} value={include} onChange={(e) => setInclude(e.target.value)} />
          <input className="zr-input" aria-label={t("explorer.exclude")} placeholder={t("explorer.exclude")} value={exclude} onChange={(e) => setExclude(e.target.value)} />
        </div>
      )}
      <div className="pn-find-results" aria-live="polite">
        {state.kind === "loading" && <Loading label={t("common.loading")} />}
        {state.kind === "failed" && <p className="pn-error pn-pad">{state.message}</p>}
        {state.kind === "ready" && state.result.files.length === 0 && <p className="pn-muted pn-pad">{t("explorer.findNone")}</p>}
        {state.kind === "ready" && state.result.files.length > 0 && (
          <>
            <p className="pn-muted pn-pad">
              {t("explorer.findResults", { count: state.result.matches })} {t("explorer.findInFiles", { count: state.result.files.length })}
            </p>
            {state.result.truncated && <p className="pn-warn pn-pad">{t("explorer.findTruncated")}</p>}
            {state.result.files.map((file) => {
              const closed = folded.has(file.path)
              const count = file.lines.reduce((sum, line) => sum + line.ranges.length, 0)
              return (
                <div key={file.path}>
                  <button
                    className="pn-find-file"
                    aria-expanded={!closed}
                    onClick={() => {
                      const next = new Set(folded)
                      if (closed) next.delete(file.path)
                      else next.add(file.path)
                      setFolded(next)
                    }}
                  >
                    {closed ? <ChevronRight size={14} aria-hidden /> : <ChevronDown size={14} aria-hidden />}
                    <FileIcon path={file.path} />
                    <span className="pn-truncate">{baseName(file.path)}</span>
                    <span className="pn-muted pn-truncate pn-grow">{file.path}</span>
                    <span className="pn-count">{count}</span>
                  </button>
                  {!closed &&
                    file.lines.map((line) => {
                      const first = line.ranges[0]
                      return (
                        <button
                          key={line.line}
                          className="pn-find-line"
                          onClick={() => first && onOpen({ path: file.path, line: line.line, start: line.offset + first.start, end: line.offset + first.end })}
                        >
                          <span className="pn-num">{line.line}</span>
                          <span className="pn-mono pn-truncate">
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
      {parts.map((part, i) => (part.hit ? <mark key={i}>{part.text}</mark> : part.text))}
    </>
  )
}
