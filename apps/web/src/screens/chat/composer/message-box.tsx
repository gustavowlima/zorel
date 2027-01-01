// The message box (GPUI `screens/composer.rs`; prototype Inicio/Chat): one raised box with +, the text (Enter sends,
// Shift+Enter breaks the line, on a touch screen it breaks it, grows to 8 lines), the owner's tools and Send; files up to
// 10, 20 MB each. On a phone the tools go on a second line. It only collects: whoever owns it decides what sending means (create the chat, send, or queue) through
// `onSubmit`, and can hand the text back when sending failed (`restore`).
// Two symbols open a list: @ names an agent, a team or a project's file; a / at a line's start runs a command. The + menu
// holds the rest: attach files (Ctrl/⌘U), call someone, use a skill (its list, searched as you type) and what the screen
// adds. ↑/↓ move, Enter or Tab pick, Esc closes. Files come by the + menu, Ctrl/⌘U, a drop, or a paste of files or an image.
import { t } from "@zorel/i18n"
import { AgentFace, FloatingPanel, IconButton, Menu, MenuList, MenuRow, Spinner, hueColor, cx } from "@zorel/ui"
import { ArrowUp, FileIcon, Diff, Layers, Collapse, Plus, Rectangle, Pencil, TerminalWindow, People, Close, Bolt } from "@zorel/icons"
import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ClipboardEvent, type DragEvent, type KeyboardEvent, type ReactNode, type Ref } from "react"
import { touchScreen } from "../../../platform/web-app"
import { useShortcut } from "../../../shell/shortcuts"
import { Dictate } from "./dictate"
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
  /** Calls someone at the start of what is written ("@handle …"). */
  call(handle: string): void
  /** Puts a queued or rewound message back (its text and its files replace the box's) and focuses it. */
  setDraft(draft: Draft): void
  /** Sending failed: the text (and files) come back and the reason shows under the box. */
  restore(draft: Draft, error: string): void
}

export interface MessageBoxProps {
  /** The hint shown while the box is empty (a chat names who answers: "Reply to Ana…"). */
  placeholder: string
  /** Home's box: taller at rest. */
  large?: boolean
  /** Only words go from here: no + menu, no files. */
  textOnly?: boolean
  /** Words that stay inside, beside a conversation with someone else: a dashed outline, as the notes there. */
  aside?: boolean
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
  /** Inside the box, over the text (the message being answered). */
  above?: ReactNode
  /** Esc with no list open. */
  onEscape?: (() => void) | undefined
  /** At the top of the box (the context chips of a chat beside an artifact). */
  bar?: ReactNode
  /** Under the text (who answers, the model, the context ring). On a phone a chat's box shows them only while it is in use. */
  tools?: ReactNode
  /** In the tools' place, always in sight: what is missing before anyone can answer. */
  notice?: ReactNode
  initialText?: string
  initialFiles?: File[]
  /** Every change of the text or of the files (Home keeps what wasn't sent). */
  onDraftChange?: (draft: Draft) => void
  /** Every change of the text (the chat keeps it as a draft). */
  onTextChange?: (text: string) => void
  autoFocus?: boolean
  ref?: Ref<MessageBoxHandle>
}

const ICONS: Record<Icon, typeof FileIcon> = { file: FileIcon, users: People, zap: Bolt, layers: Layers, minimize: Collapse, "new-chat": Pencil, diff: Diff, terminal: TerminalWindow }

function MarkView({ mark }: { mark: MenuOption["mark"] }) {
  if (mark.kind === "face") return <AgentFace name={mark.name} color={mark.color} position={mark.position} size={18} />
  const Glyph = ICONS[mark.icon]
  return <Glyph size={16} aria-hidden />
}

/** The text field and its mirror share one grid cell and the same metrics, so the chips drawn behind the text line up with it.
    A touch screen's fields are 16px (styles.css): the mirror too, or the caret leaves the letters. */
const BOX_LAYER = "col-start-1 row-start-1 m-0 min-w-0 border-0 p-0 [font:inherit] leading-[inherit] tracking-[inherit] [overflow-wrap:anywhere] whitespace-pre-wrap"
const FILE_CHIP = "flex h-(--control-h-sm) items-center gap-1.5 rounded-control bg-control pr-1 pl-2.5 text-small text-fg-secondary"
/** On a phone the tools fold away until the box (or a list one of them opened) is in use. */
const FOLDED = "phone:invisible phone:grid-rows-[0fr] phone:transition-[grid-template-rows,visibility] phone:duration-(--dur-fast) phone:ease-out motion-reduce:transition-none phone:group-focus-within/box:visible phone:group-focus-within/box:grid-rows-[1fr] phone:has-[[aria-expanded=true]]:visible phone:has-[[aria-expanded=true]]:grid-rows-[1fr]"
/** + and Send: 32px, 44px under a finger. */
const SIDE = "size-8 min-w-0 flex-none touch:size-11"
const PICTURE = "relative size-14 overflow-hidden rounded-item border border-border bg-control"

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

export function MessageBox({ placeholder, large = false, textOnly = false, aside = false, sources, more = [], blocked, queueing = false, onStop, onSubmit, above, onEscape, bar, tools, notice, initialText = "", initialFiles, onTextChange, onDraftChange, autoFocus = false, ref }: MessageBoxProps) {
  const [text, setText] = useState(initialText)
  const [files, setFiles] = useState<Pending[]>(() => (initialFiles ?? []).map((file) => ({ key: `f${++counter}`, file, url: preview(file) })))
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [dictating, setDictating] = useState(false)
  const [menu, setMenu] = useState<OpenMenu | null>(null)
  const [dropping, setDropping] = useState(false)
  const area = useRef<HTMLTextAreaElement>(null)
  const wrap = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  // Mod+U from the box opens the file picker.
  useShortcut("attach", () => picker.current?.click(), { target: area, enabled: !textOnly })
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
    if (autoFocus && !touchScreen()) area.current?.focus() // on a phone the person comes to read: a tap opens the box
  }, [autoFocus])
  useEffect(() => () => filesRef.current.forEach(release), [])
  useEffect(() => { onTextChange?.(text) }, [text])
  useEffect(() => { onDraftChange?.({ text, files: files.map((p) => p.file) }) }, [text, files])

  const write = (next: string, cursor: number = next.length) => {
    cursorTo.current = cursor
    setText(next)
  }

  const focus = () => area.current?.focus()
  const typed = text.trim()
  const why = files.length > MAX_FILES ? t("home.suggestions.fileLimit", { max: MAX_FILES }) : blocked?.(typed) ?? null
  const canSend = (typed !== "" || files.length > 0) && why === null && !dictating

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

  /** What was dictated goes where the cursor is, as its own words. */
  const say = (words: string) => {
    const now = area.current?.value ?? ""
    const at = area.current?.selectionStart ?? now.length
    const [head, tail] = [now.slice(0, at), now.slice(at)]
    const said = `${/\S$/.test(head) ? " " : ""}${words}${/^\S/.test(tail) ? " " : ""}`
    write(head + said + tail, at + said.length)
    focus()
  }

  const attach = (incoming: File[]) => {
    if (textOnly || incoming.length === 0 || filesRef.current.length >= MAX_FILES) return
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
    setNote(null)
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
    call: (handle) => {
      write(`@${handle} ${text}`)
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
      files.forEach(release)
      setFiles(draft.files.map((file) => ({ key: `f${++counter}`, file, url: preview(file) })))
      write(draft.text)
      setError(reason)
    }
  }))

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu) {
      const step = (by: number) => setMenu({ ...menu, selected: (menu.selected + by + menu.options.length) % menu.options.length })
      if (event.key === "ArrowDown") return void (event.preventDefault(), step(1))
      if (event.key === "ArrowUp") return void (event.preventDefault(), step(-1))
      if ((event.key === "Enter" && !event.shiftKey) || event.key === "Tab") return void (event.preventDefault(), pick())
      if (event.key === "Escape") {
        event.preventDefault()
        setMenu(null)
        forced.current = null
        return
      }
    }
    if (event.key === "Escape") onEscape?.()
    if (event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing && !touchScreen()) {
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
  const hasFiles = (event: DragEvent) => !textOnly && [...event.dataTransfer.types].includes("Files")

  // The + menu: attach, call someone, use a skill, then what the screen adds.
  const hasSkills = useMemo(() => source("skill").length > 0, [source])
  const extra = more.filter((o) => o.run)
  const entries = [
    { id: "attach", label: t("composer.more.attach") },
    { id: "call", label: t("composer.more.call") },
    ...(hasSkills ? [{ id: "skill", label: t("composer.more.skill") }] : []),
    ...extra.map((o) => ({ id: `more:${o.id}`, label: o.label, ...(o.mark.kind === "icon" && { icon: ICONS[o.mark.icon] }) }))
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
      out.push(text.slice(at, s.from), <span key={s.from} data-chip className="rounded-tag" style={chipStyle(s.mark)}>{text.slice(s.from, s.to)}</span>)
      at = s.to
    }
    out.push(text.slice(at), "​")
    return out
  }, [text, source])

  const showDrop = dropping
  return (
    <div ref={wrap} className="relative flex flex-col gap-1">
      {menu && wrap.current && (
        // Focus stays in the text box: a press on a row must not take it (aria-activedescendant points at the option).
        <FloatingPanel anchor={wrap.current} placement="top-start" gap={6} style={{ width: Math.min(420, wrap.current.offsetWidth) }} onMouseDown={(event) => event.preventDefault()}>
          <MenuList id={listId} label={menu.trigger === "command" ? t("composer.commands") : menu.trigger === "skill" ? t("composer.skills") : t("composer.agents")} role="listbox">
            {menu.options.map((o, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: option ids can repeat across sources; the list is rebuilt whole on each change.
              <MenuRow key={`${o.id}-${i}`} id={`${listId}-${i}`} role="option" mark={<MarkView mark={o.mark} />} label={o.label} {...(o.hint && { description: o.hint })}
                active={i === menu.selected} onHover={() => i !== menu.selected && setMenu({ ...menu, selected: i })} onPress={() => pick(i)} />
            ))}
          </MenuList>
        </FloatingPanel>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: drop target for files: drag events have no keyboard equivalent, the attach button covers it. */}
      <div
        className={cx(
          "group/box relative flex flex-col rounded-sheet border border-border bg-surface",
          showDrop && "inset-ring inset-ring-accent-line"
        )}
        data-testid="composer-box"
        onMouseDownCapture={(event) => event.target !== area.current && touchScreen() && event.preventDefault()} // Send keeps the keyboard open
        onDragEnter={(event) => hasFiles(event) && setDropping(true)}
        onDragOver={(event) => hasFiles(event) && event.preventDefault()}
        onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)}
        onDrop={onDrop}
      >
        {/* Two layers: what you say, and under it where it goes and who does it. */}
        <div className={cx("-m-px flex flex-col rounded-[inherit] border p-3", aside ? "border-dashed border-border-strong bg-surface" : "border-border bg-raised", !large && "phone:p-1.5")}>
        {above}
        {bar ? <div className="flex flex-wrap items-center gap-2 pb-2">{bar}</div> : null}
        {files.length > 0 && (
          <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0 pb-2" aria-label={t("composer.attach")}>
            {files.map((p) => (
              <li key={p.key} className={p.url ? PICTURE : FILE_CHIP}>
                {p.url ? <img src={p.url} alt={p.file.name} className="size-full object-cover" /> : (
                  <>
                    <FileIcon size={16} aria-hidden />
                    <span className="max-w-[180px] truncate">{p.file.name}</span>
                  </>
                )}
                <IconButton icon={Close} label={t("composer.removeFile", { name: p.file.name })} className={p.url ? "absolute top-0.5 right-0.5 bg-control" : undefined} onPress={() => removeFile(p.key)} />
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-end gap-1">
        {!textOnly && <Menu trigger={<IconButton icon={Plus} iconSize={20} label={t("composer.more.label")} className={cx(SIDE, "text-fg-muted")} />} items={entries} onAction={onMore} />}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: a tap on the padding goes to its field, which the keyboard reaches itself. */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the same. */}
        <div onClick={focus} className={cx("grid min-w-0 flex-1 px-1.5 touch:text-[length:max(16px,var(--type,16px))]", "content-start text-lead leading-lead", large ? "order-first min-h-16 basis-full pt-2" : "not-phone:order-first not-phone:basis-full not-phone:pt-1 not-phone:pb-2 phone:basis-40 phone:py-[calc((var(--control-h-lg)-1lh)/2)] phone:text-body phone:leading-body")}>
          <div className={cx(BOX_LAYER, "pointer-events-none text-fg")} aria-hidden>{segments}</div>
          <textarea
            ref={area}
            className={cx(BOX_LAYER, "max-h-[calc(8*1lh)] resize-none overflow-y-auto bg-transparent text-transparent caret-now outline-none placeholder:text-fg-muted")}
            rows={1}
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
            // Leaving the box closes the list, so coming back to a "/" or an "@" left there opens it again (not while a text just
            // written is on its way to the field: what wrote it opens its own list).
            onFocus={(event) => cursorTo.current === null && follow(event.target.value, event.target.selectionStart, menu)}
            onBlur={() => {
              setMenu(null)
              forced.current = null
            }}
          />
        </div>
                <div className={cx("ml-auto flex flex-1 items-end gap-1", !large && "phone:contents")}>
          {onStop && <IconButton icon={Rectangle} label={t("composer.stop")} className={cx(SIDE, "ml-auto text-fg-muted [&_svg]:fill-current")} onPress={onStop} />}
          <Dictate className={SIDE} onText={say} onNote={setNote} onActive={setDictating} />
          {!dictating && <IconButton icon={ArrowUp} iconSize={20} label={queueing ? t("composer.queue") : t("composer.send")} className={cx(SIDE, !canSend && "bg-control")} variant={canSend ? "primary" : "ghost"} isDisabled={!canSend} onPress={submit} />}
        </div>
        </div>
        </div>
        {notice ? <div className="flex min-w-0 items-center px-3 py-1.5">{notice}</div> : tools && (
          <div className={cx("grid", !large && FOLDED)}>
            <div className="min-h-0 overflow-hidden"><div className="flex min-w-0 items-center gap-1 px-2 py-1.5">{tools}</div></div>
          </div>
        )}
        <input ref={picker} type="file" multiple hidden tabIndex={-1} data-testid="composer-file-input" onChange={(event) => {
          attach([...(event.target.files ?? [])])
          event.target.value = ""
        }} />
        {showDrop && <div className="absolute inset-0 flex items-center justify-center rounded-[inherit] bg-raised text-body text-fg-secondary">{t("composer.dropHere")}</div>}
      </div>
      {why && <p className="m-0 px-1 text-fg-muted">{why}</p>}
      {note && <p className="m-0 px-1 text-fg-muted" role="status">{note}</p>}
      {error && <p className="m-0 px-1 text-danger" role="alert">{error}</p>}
    </div>
  )
}

export { Spinner }
