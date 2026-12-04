// The message box (GPUI `screens/composer.rs`; prototype Inicio/Chat): a raised card with the text (Enter sends, Shift+Enter
// breaks the line, grows to 8 lines), files to attach (+, up to 10, 20 MB each), the round send button, and under the box
// a tools slot. It only collects: whoever owns it decides what sending means (create the chat, send, or queue) through
// `onSubmit`, and can hand the text back when sending failed (`restore`).
// Two symbols open a list: @ names an agent, a team or a project's file; a / at a line's start runs a command. The + menu
// holds the rest: attach files (Ctrl/⌘U), call someone, use a skill (its list, searched as you type) and what the screen
// adds. ↑/↓ move, Enter or Tab pick, Esc closes. Files come by the + menu, Ctrl/⌘U, a drop, or a paste of files or an image.
import { t } from "@zorel/i18n"
import { AgentFace, IconButton, Menu, Spinner, hueColor } from "@zorel/ui"
import { ArrowUp, File as FileIcon, FileDiff, Layers, Minimize2, Plus, Square, SquarePen, SquareTerminal, Users, X, Zap } from "lucide-react"
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type Ref } from "react"
import "./composer.css"
import { MAX_FILES, admit, handleSpans, isPicture, rank, sigilOf, triggerAt, type Icon, type MenuOption, type Trigger } from "./rules"

/** What the person sends: the text and the files chosen. */
export interface Draft {
  text: string
  files: File[]
}

export interface MessageBoxHandle {
  focus(): void
  /** Adds a paragraph at the end of the box (a file's path, a terminal's selection) and focuses it. */
  append(text: string): void
  /** Puts a queued or rewound message back (its text and its files replace the box's) and focuses it. */
  setDraft(draft: Draft): void
  /** Sending failed: the text (and files) come back and the reason shows under the box. */
  restore(draft: Draft, error: string): void
}

export interface MessageBoxProps {
  /** The hint shown while the box is empty (a chat names who answers: "Reply to Ana…"). */
  placeholder: string
  /** Home's box: two lines high at rest and a larger type. */
  large?: boolean
  /** What each menu offers here (the chat's people, skills, commands). */
  sources?: (trigger: Trigger) => MenuOption[]
  /** What the + menu adds (summarize, a new chat, what changed…). */
  more?: MenuOption[]
  /** Why the box cannot send what is typed (nobody is in the chat yet), or null. Send and Enter wait for it to clear. */
  blocked?: (text: string) => string | null
  /** A reply runs: the send button says the message joins the queue. */
  queueing?: boolean
  /** A reply runs and can be stopped: a Stop button shows beside Send. */
  onStop?: () => void
  onSubmit: (draft: Draft) => void
  /** Inside the bottom bar, between + and send (Home: project, who answers, the model). */
  bar?: ReactNode
  /** Under the box (the chat's model and context). */
  tools?: ReactNode
  initialText?: string
  /** Every change of the text (the chat keeps it as a draft). */
  onTextChange?: (text: string) => void
  autoFocus?: boolean
  ref?: Ref<MessageBoxHandle>
}

const ICONS: Record<Icon, typeof FileIcon> = { file: FileIcon, users: Users, zap: Zap, layers: Layers, minimize: Minimize2, "new-chat": SquarePen, diff: FileDiff, terminal: SquareTerminal }

function MarkView({ mark }: { mark: MenuOption["mark"] }) {
  if (mark.kind === "face") return <AgentFace color={mark.color} position={mark.position} size={18} />
  const Glyph = ICONS[mark.icon]
  return <Glyph size={16} strokeWidth={1.6} aria-hidden />
}

interface Pending {
  key: string
  file: File
  url: string | undefined
}

let counter = 0
const preview = (file: File): string | undefined => (isPicture(file.name) && typeof URL.createObjectURL === "function" ? URL.createObjectURL(file) : undefined)
const release = (pending: Pending) => pending.url && typeof URL.revokeObjectURL === "function" && URL.revokeObjectURL(pending.url)

interface OpenMenu {
  trigger: Trigger
  start: number
  options: MenuOption[]
  selected: number
}

/** The chip a handle in the text wears: the agent's hue wash, or a neutral one. */
function chipStyle(mark: MenuOption["mark"]): React.CSSProperties {
  if (mark.kind !== "face") return { background: "var(--color-bg-control)" }
  const hue = hueColor(mark.color, mark.position)
  return { background: `color-mix(in srgb, ${hue} 18%, var(--color-bg-raised))`, color: hue }
}

export function MessageBox({ placeholder, large = false, sources, more = [], blocked, queueing = false, onStop, onSubmit, bar, tools, initialText = "", onTextChange, autoFocus = false, ref }: MessageBoxProps) {
  const [text, setText] = useState(initialText)
  const [files, setFiles] = useState<Pending[]>([])
  const [error, setError] = useState<string | null>(null)
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [dropping, setDropping] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const forced = useRef<{ trigger: Trigger; start: number } | null>(null)
  const cursorTo = useRef<number | null>(null)
  const filesRef = useRef(files)
  filesRef.current = files
  const listId = useId()

  const source = useCallback((trigger: Trigger) => sources?.(trigger) ?? [], [sources])

  // The box grows with its text up to 8 lines (the cap is in the CSS).
  useLayoutEffect(() => {
    const el = area.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
    if (cursorTo.current !== null) {
      el.setSelectionRange(cursorTo.current, cursorTo.current)
      cursorTo.current = null
    }
  }, [text])
  useEffect(() => {
    if (autoFocus) area.current?.focus()
  }, [autoFocus])
  useEffect(() => () => filesRef.current.forEach(release), [])
  useEffect(() => { onTextChange?.(text) }, [text])

  const write = (next: string, cursor: number = next.length) => {
    cursorTo.current = cursor
    setText(next)
  }

  const focus = () => area.current?.focus()
  const typed = text.trim()
  const why = blocked?.(typed) ?? null
  const canSend = (typed !== "" || files.length > 0) && why === null

  /** Opens, narrows or closes the menu for what is under the cursor. */
  const follow = (value: string, cursor: number, previous: OpenMenu | null) => {
    let hit: { trigger: Trigger; start: number; query: string } | undefined
    const f = forced.current
    if (f) {
      const inside = value.slice(f.start, cursor)
      if (cursor >= f.start && !/\s/.test(inside)) hit = { trigger: f.trigger, start: f.start, query: inside }
      else forced.current = null
    }
    hit ??= triggerAt(value, cursor)
    if (!hit) return setMenu(null)
    const options = rank(source(hit.trigger), hit.query)
    if (options.length === 0) return setMenu(null)
    const selected = previous && previous.trigger === hit.trigger ? Math.min(previous.selected, options.length - 1) : 0
    setMenu({ trigger: hit.trigger, start: hit.start, options, selected })
  }

  /** Puts the option in the text ("@handle", "$handle", "/name ") or runs Zorel's command, and closes the menu. */
  const pick = (index?: number) => {
    if (!menu) return
    const option = menu.options[index ?? menu.selected]
    if (!option) return
    const cursor = area.current?.selectionStart ?? text.length
    const [head, tail] = [text.slice(0, menu.start), text.slice(cursor)]
    setMenu(null)
    forced.current = null
    if (option.run) {
      write(head + tail, head.length) // its "/word" leaves the text
      const run = option.run
      setTimeout(run, 0) // after this update, as the option may update the box itself
    } else {
      const word = menu.trigger === "command" ? `/${option.id} ` : `${sigilOf(menu.trigger)}${option.id} `
      write(head + word + tail, head.length + word.length)
    }
    focus()
  }

  const attach = (incoming: File[]) => {
    if (incoming.length === 0) return
    const { accepted, tooBig } = admit(filesRef.current.map((p) => ({ name: p.file.name, size: p.file.size })), incoming.map((f) => ({ name: f.name, size: f.size })))
    if (tooBig !== undefined) setError(t("composer.tooBig", { name: tooBig }))
    setFiles((held) => [...held, ...accepted.map((i): Pending => ({ key: `f${++counter}`, file: incoming[i]!, url: preview(incoming[i]!) }))].slice(0, MAX_FILES))
  }
  const removeFile = (key: string) =>
    setFiles((held) => {
      held.filter((p) => p.key === key).forEach(release)
      return held.filter((p) => p.key !== key)
    })

  const submit = () => {
    if (!canSend) return
    const sent = files.map((p) => p.file)
    files.forEach(release)
    const body = typed === "" ? t("composer.seeAttachments") : typed
    setFiles([])
    setError(null)
    setMenu(null)
    forced.current = null
    write("", 0)
    onSubmit({ text: body, files: sent })
  }

  useImperativeHandle(ref, () => ({
    focus,
    append: (more) => {
      const now = text.trimEnd()
      write(now === "" ? more : `${now}\n\n${more}`)
      focus()
    },
    setDraft: (draft) => {
      files.forEach(release)
      setFiles(draft.files.map((file) => ({ key: `f${++counter}`, file, url: preview(file) })))
      setError(null)
      write(draft.text)
      focus()
    },
    restore: (draft, reason) => {
      setFiles(draft.files.map((file) => ({ key: `f${++counter}`, file, url: preview(file) })))
      write(draft.text)
      setError(reason)
    }
  }))

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === "u") {
      event.preventDefault()
      picker.current?.click()
      return
    }
    if (menu) {
      const step = (by: number) => setMenu({ ...menu, selected: (menu.selected + by + menu.options.length) % menu.options.length })
      if (event.key === "ArrowDown") return void (event.preventDefault(), step(1))
      if (event.key === "ArrowUp") return void (event.preventDefault(), step(-1))
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") return void (event.preventDefault(), pick())
      if (event.key === "Escape") return void (event.preventDefault(), setMenu(null), (forced.current = null))
    }
    if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  // A paste of files attaches them before the box pastes text; a picture keeps its text (a copy from a page may carry both).
  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...event.clipboardData.files]
    if (pasted.length === 0) return
    attach(pasted)
    if (pasted.some((f) => !isPicture(f.name) && !f.type.startsWith("image/"))) event.preventDefault()
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault()
    setDropping(false)
    attach([...event.dataTransfer.files])
  }
  const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files")

  // The + menu: attach, call someone, use a skill, then what the screen adds.
  const hasSkills = useMemo(() => source("skill").length > 0, [source])
  const extra = more.filter((o) => o.run)
  const entries = [
    { id: "attach", label: t("composer.more.attach") },
    { id: "call", label: t("composer.more.call") },
    ...(hasSkills ? [{ id: "skill", label: t("composer.more.skill") }] : []),
    ...extra.map((o) => ({ id: `more:${o.id}`, label: o.label }))
  ]
  const onMore = (id: string) => {
    if (id === "attach") return picker.current?.click()
    if (id === "call") {
      const cursor = area.current?.selectionStart ?? text.length
      const afterSpace = cursor === 0 || /\s/.test(text[cursor - 1] ?? " ")
      const insert = afterSpace ? "@" : " @"
      const next = text.slice(0, cursor) + insert + text.slice(cursor)
      write(next, cursor + insert.length)
      follow(next, cursor + insert.length, null)
      return focus()
    }
    if (id === "skill") {
      const cursor = area.current?.selectionStart ?? text.length
      forced.current = { trigger: "skill", start: cursor }
      follow(text, cursor, null)
      return focus()
    }
    extra.find((o) => `more:${o.id}` === id)?.run?.()
  }

  // The text with its handles worn as chips, drawn behind the (transparent) text field so the metrics match exactly.
  const segments = useMemo(() => {
    const spans: Array<{ from: number; to: number; mark: MenuOption["mark"] }> = []
    for (const trigger of ["mention", "skill"] as const) {
      for (const option of source(trigger)) {
        for (const [from, to] of handleSpans(text, sigilOf(trigger), option.id)) {
          if (!spans.some((s) => from < s.to && to > s.from)) spans.push({ from, to, mark: option.mark })
        }
      }
    }
    spans.sort((a, b) => a.from - b.from)
    const out: ReactNode[] = []
    let at = 0
    for (const s of spans) {
      out.push(text.slice(at, s.from), <span key={s.from} className="zr-box-chip" style={chipStyle(s.mark)}>{text.slice(s.from, s.to)}</span>)
      at = s.to
    }
    out.push(text.slice(at), "​")
    return out
  }, [text, source])

  const showDrop = dropping
  return (
    <div className="zr-box">
      {menu && (
        <div className="zr-box-list" role="listbox" id={listId} aria-label={menu.trigger === "command" ? t("composer.commands") : menu.trigger === "skill" ? t("composer.skills") : t("composer.agents")}>
          {menu.options.map((o, i) => (
            <div
              key={`${o.id}-${i}`}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === menu.selected}
              className="zr-box-option"
              onMouseMove={() => i !== menu.selected && setMenu({ ...menu, selected: i })}
              onMouseDown={(event) => {
                event.preventDefault() // the text keeps its focus
                pick(i)
              }}
            >
              <span className="zr-box-option-mark"><MarkView mark={o.mark} /></span>
              <span className="zr-box-option-text">
                <span className="zr-box-option-label">{o.label}</span>
                {o.hint && <span className="zr-box-option-hint">{o.hint}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
      <div
        className={`zr-box-card${showDrop ? " zr-box-dropping" : ""}${large ? " zr-box-large" : ""}`}
        data-testid="composer-box"
        onDragEnter={(event) => hasFiles(event) && setDropping(true)}
        onDragOver={(event) => hasFiles(event) && event.preventDefault()}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)}
        onDrop={onDrop}
      >
        {files.length > 0 && (
          <ul className="zr-box-files" aria-label={t("composer.attach")}>
            {files.map((p) => (
              <li key={p.key} className={p.url ? "zr-box-picture" : "zr-box-file"}>
                {p.url ? <img src={p.url} alt={p.file.name} /> : (
                  <>
                    <FileIcon size={14} aria-hidden />
                    <span className="zr-box-file-name">{p.file.name}</span>
                  </>
                )}
                <IconButton icon={X} label={t("composer.removeFile", { name: p.file.name })} onPress={() => removeFile(p.key)} />
              </li>
            ))}
          </ul>
        )}
        <div className="zr-box-text">
          <div className="zr-box-mirror" aria-hidden>{segments}</div>
          <textarea
            ref={area}
            className="zr-box-input"
            rows={large ? 2 : 1}
            value={text}
            placeholder={placeholder}
            aria-label={t("composer.label")}
            aria-autocomplete="list"
            aria-controls={menu ? listId : undefined}
            aria-activedescendant={menu ? `${listId}-${menu.selected}` : undefined}
            onChange={(event) => {
              setText(event.target.value)
              follow(event.target.value, event.target.selectionStart, menu)
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            onBlur={() => {
              setMenu(null)
              forced.current = null
            }}
          />
        </div>
        <div className="zr-box-bar">
          <Menu trigger={<IconButton icon={Plus} label={t("composer.more.label")} />} items={entries} onAction={onMore} />
          <div className="zr-box-bar-slot">{bar}</div>
          {onStop && <IconButton icon={Square} label={t("composer.stop")} onPress={onStop} />}
          <IconButton icon={ArrowUp} label={queueing ? t("composer.queue") : t("composer.send")} variant={canSend ? "primary" : "secondary"} isDisabled={!canSend} onPress={submit} />
        </div>
        <input ref={picker} type="file" multiple hidden tabIndex={-1} data-testid="composer-file-input" onChange={(event) => (attach([...(event.target.files ?? [])]), (event.target.value = ""))} />
        {showDrop && <div className="zr-box-drop">{t("composer.dropHere")}</div>}
      </div>
      {tools && <div className="zr-box-tools">{tools}</div>}
      {why && <p className="zr-box-why">{why}</p>}
      {error && <p className="zr-box-error" role="alert">{error}</p>}
    </div>
  )
}

export { Spinner }
