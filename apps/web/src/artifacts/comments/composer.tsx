// The box a comment is written in: a text area, the @ list of people and agents that can open the artifact, Mod+Enter to send,
// Esc to cancel. The text is sent as soon as it is written (the store shows it at once); a refusal gives it back with the reason.
// A mention the engine refuses (`mention_no_access`) is named, with a way to share the artifact with them.
import { commentError, MAX_BODY } from "@zorel/client"
import { ArrowUp, Close, ImagePlus } from "@zorel/icons"
import { AgentFace, Button, cx, FloatingPanel, IconButton, MenuList, MenuRow, PersonAvatar } from "@zorel/ui"
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { IS_MAC } from "../../platform/is-mac"
import { IMAGE_TOKEN } from "./image-token"
import { keys } from "../shared/shortcut"
import type { Who } from "../shell/use-who"
import { filterTargets, insertMention, mentionQuery, type Picked, toBody, toDisplay } from "./mention-text"
import type { MentionTarget } from "./mention-targets"
import { m } from "./messages"

interface Props {
  /** A stored body (with tokens) to edit; empty for a new comment. */
  initial?: string
  placeholder?: string
  submitLabel: string
  label: string
  targets: readonly MentionTarget[]
  find: (kind: "person" | "agent", id: string) => Who
  /** Sends the body (tokens in). A rejection puts the text back and shows why. */
  onSubmit: (body: string) => Promise<unknown>
  onCancel?: (() => void) | undefined
  /** The engine named people without access: the way to share the artifact with them. */
  onShare?: (() => void) | undefined
  autoFocus?: boolean
  /** One line in a rounded field with a round send button (a comment placed on the content); Enter sends, Shift+Enter breaks the line. */
  pill?: boolean
  /** One line until it has the focus or words in it; Cancel and Esc empty it and fold it back (a thread's reply). */
  inline?: boolean
  /** Says whether words are left in the box. */
  onDraft?: ((has: boolean) => void) | undefined
  /** Uploads a picture for the comment and says its id (the pill shows an attach button when given). */
  onAttach?: ((file: File) => Promise<{ id: string; name: string }>) | undefined
}

// A problem line under the box: what went wrong, and sometimes a button to fix it.
const ERROR = "m-0 flex flex-wrap items-center gap-1 text-small text-danger"

const MAC = IS_MAC

export function Composer({ initial = "", placeholder, submitLabel, label, targets, find, onSubmit, onCancel, onShare, autoFocus, pill, inline, onDraft, onAttach }: Props) {
  const start = useMemo(() => toDisplay(initial, find), [])
  const [text, setText] = useState(start.text)
  const [picked, setPicked] = useState<Picked[]>(start.picked)
  const [caret, setCaret] = useState(0)
  const [active, setActive] = useState(0)
  const [closed, setClosed] = useState(false)
  const [attached, setAttached] = useState<Array<{ id: string; name: string }>>([])
  const [attaching, setAttaching] = useState(false)
  const files = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<{ message: string; names?: string } | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const list = useId()
  const pendingCaret = useRef<number | null>(null)
  const [focused, setFocused] = useState(false)
  const folded = !!inline && !focused && !text && !error
  const has = text !== ""
  useEffect(() => onDraft?.(has), [has])
  const cancel = inline
    ? () => {
        setText("")
        setPicked([])
        setError(null)
        setFocused(false)
        // the focus may be on the Cancel button, which the fold takes away
        ;(document.activeElement as HTMLElement | null)?.blur()
      }
    : onCancel

  const query = closed ? null : mentionQuery(text, caret)
  const options = query ? filterTargets(targets, query.query) : []
  const open = query !== null
  const body = toBody(text.trim(), picked) + attached.map((a) => `\n${IMAGE_TOKEN}${a.id}`).join("")
  const tooLong = body.length > MAX_BODY
  /** The pill opens into a card with its tools once something is typed. */
  const grown = !!pill && (text.length > 0 || attached.length > 0)

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !area.current) return
    area.current.setSelectionRange(pendingCaret.current, pendingCaret.current)
    pendingCaret.current = null
  })

  const choose = (target: MentionTarget) => {
    if (!query) return
    const next = insertMention(text, query.start, caret, target)
    setText(next.text)
    setPicked((now) => (now.some((p) => p.kind === target.kind && p.id === target.id) ? now : [...now, { kind: target.kind, id: target.id, name: target.name }]))
    setCaret(next.caret)
    pendingCaret.current = next.caret
    setActive(0)
    area.current?.focus()
  }

  const send = async () => {
    if ((!text.trim() && attached.length === 0) || tooLong) return
    const keep = { text, picked, attached }
    setError(null)
    setText("")
    setPicked([])
    setAttached([])
    try {
      await onSubmit(body)
    } catch (e) {
      setText(keep.text)
      setPicked(keep.picked)
      setAttached(keep.attached)
      const known = commentError(e)
      if (known?.code === "mention_no_access") setError({ message: m("noAccess", { names: "" }), names: (known.mentions ?? []).map((r) => find(r.kind, r.id).name).join(", ") })
      else setError({ message: known?.message || m("failed") })
    }
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (open && options.length > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault()
        setActive((i) => (i + (event.key === "ArrowDown" ? 1 : options.length - 1)) % options.length)
        return
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        choose(options[Math.min(active, options.length - 1)]!)
        return
      }
    }
    if (event.key === "Escape") {
      event.stopPropagation() // the drawer closes on Escape: this one is only the picker or the composer
      event.preventDefault()
      if (open) setClosed(true)
      else cancel?.()
      return
    }
    if (event.key === "Enter" && (pill ? !event.shiftKey : event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void send()
    }
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only watches the focus leave the box and its buttons.
    <div className="flex flex-col gap-2" onFocus={() => setFocused(true)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}>
      <div ref={box} className={cx("relative", pill && (grown ? "flex flex-col rounded-control border border-border-floating bg-float focus-within:border-border-field-focus shadow-float" : "flex items-end gap-2 rounded-control border border-border-floating bg-float focus-within:border-border-field-focus py-2 pr-2 pl-4 shadow-float"))}>
      <textarea
        ref={area}
        className={cx(
          "block field-sizing-content w-full resize-none overflow-y-auto text-body text-fg outline-none [font:inherit]",
          !pill && !folded && "min-h-16",
          !pill && "max-h-48 rounded-item border border-border-strong bg-field px-3 py-2 transition-[background-color,border-color] duration-(--dur-fast) ease-out hover:not-focus:border-border-floating focus:border-border-field-focus motion-reduce:transition-none",
          pill && "border-0 bg-transparent",
          pill && !grown && "max-h-32 min-h-6 p-0",
          pill && grown && "max-h-40 min-h-12 px-4 pt-3 pb-2"
        )}
        aria-label={label}
        placeholder={placeholder ?? m("placeholder")}
        value={text}
        // biome-ignore lint/a11y/noAutofocus: the box opens from the user's own action (reply, edit), so focus belongs in it.
        autoFocus={autoFocus}
        rows={pill || folded ? 1 : 2}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={list}
        aria-autocomplete="list"
        aria-activedescendant={open && options.length > 0 ? `${list}-${active}` : undefined}
        onChange={(event) => {
          setText(event.target.value)
          setCaret(event.target.selectionStart)
          setActive(0)
          setClosed(false)
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onKeyDown={onKeyDown}
      />
      {open && box.current && (
        // Focus stays in the textarea: a press on a row must not take it (aria-activedescendant points at the option).
        <FloatingPanel anchor={box.current} placement="bottom-start" gap={4} style={{ width: box.current.offsetWidth }} onMouseDown={(event) => event.preventDefault()}>
          <MenuList id={list} label={m("mentions")} role="listbox">
            {options.length === 0 && <li role="none" className="p-2 text-label text-fg-dim">{m("mentionsEmpty")}</li>}
            {options.map((target, i) => (
              <MenuRow key={`${target.kind}:${target.id}`} id={`${list}-${i}`} role="option" label={target.name}
                mark={target.kind === "agent" ? <AgentFace name={target.name} color={target.color} size={20} /> : <PersonAvatar name={target.name} color={target.color} size={20} />}
                trailing={target.kind === "agent" ? m("mentionAgent") : m("mentionPerson")}
                active={i === active} onHover={() => setActive(i)} onPress={() => choose(target)} />
            ))}
          </MenuList>
        </FloatingPanel>
      )}
      {pill && (
        <>
          {attached.length > 0 && (
            <ul className="m-0 flex list-none flex-wrap gap-1.5 px-4 pb-2 [&_li]:min-w-0">
              {attached.map((a) => (
                <li key={a.id} className="flex max-w-full items-center gap-1 rounded-tag bg-control py-0.5 pr-0.5 pl-2 text-label text-fg-secondary">
                  <span className="min-w-0 truncate">{a.name}</span>
                  <IconButton icon={Close} size="sm" label={m("detach")} onPress={() => setAttached((all) => all.filter((x) => x.id !== a.id))} />
                </li>
              ))}
            </ul>
          )}
          <div className={grown ? "flex items-center gap-1 border-t border-border px-2.5 py-1.5" : "contents"}>
            {grown && onAttach && (
              <>
                <IconButton icon={ImagePlus} label={m("attach")} isDisabled={attaching} onPress={() => files.current?.click()} />
                <input
                  ref={files}
                  type="file"
                  accept="image/*"
                  hidden
                  aria-hidden
                  tabIndex={-1}
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    e.target.value = ""
                    if (!file) return
                    setAttaching(true)
                    onAttach(file).then((got) => setAttached((all) => [...all, got]), () => setError({ message: m("attachFailed") })).finally(() => setAttaching(false))
                  }}
                />
              </>
            )}
            {grown && <span className="flex-1" />}
            <IconButton icon={ArrowUp} label={submitLabel} className="flex-none rounded-full bg-primary text-on-primary disabled:bg-control disabled:text-fg-dim" isDisabled={(!text.trim() && attached.length === 0) || tooLong} onPress={() => void send()} />
          </div>
        </>
      )}
      </div>
      {error && (
        <p role="alert" className={ERROR}>
          {error.names ? m("noAccess", { names: error.names }) : error.message}
          {error.names && onShare && <Button variant="link" size="sm" onPress={onShare}>{m("noAccessAction")}</Button>}
        </p>
      )}
      {tooLong && <p role="alert" className={ERROR}>{m("tooLong", { n: MAX_BODY })}</p>}
      {!pill && !folded && <div className="flex items-center justify-end gap-2">
        <span className="mr-auto whitespace-nowrap text-label text-fg-dim">{m("hint", { chord: keys("Mod+Enter", MAC) })}</span>
        {cancel && <Button size="sm" onPress={cancel}>{m("cancel")}</Button>}
        <Button variant="primary" size="sm" isDisabled={!text.trim() || tooLong} onPress={() => void send()}>{submitLabel}</Button>
      </div>}
    </div>
  )
}
