// The one frame of everything that waits for the person (spec 021): its kind's icon in amber, what it asks, what it holds, what a yes
// does, and the buttons at the end, whatever asked. In a chat it is a card with an amber ring, in Notifications a flat row, and in a dialog bare.
import { cx } from "@zorel/ui"
import { Clock, CommentIcon, DocumentIcon, Globe, Help, Key, People, Plug, Terminal, Wrench, type ZIcon } from "@zorel/icons"
import type { ReactNode } from "react"
import { isConnect, isLoginRequest, type RequestBody } from "../../shell/rules"
import type { Approval } from "../../shell/types"
import { ENTER, WAIT_CARD } from "../chat/rows/parts"

export type RequestLook = "card" | "list" | "bare"
const LOOKS: Record<RequestLook, string> = {
  card: cx("w-full max-w-150 self-start p-4", WAIT_CARD, ENTER),
  list: "px-5 py-4 phone:px-4",
  bare: ""
}

/** By the words the server gave it (its title's key); then by its kind. */
const BY_TITLE: readonly [RegExp, ZIcon][] = [
  [/\.(createRoutine|routine\w+|reminder|removeRoutine)$/, Clock],
  [/\.connector$/, Plug],
  [/\.vault\w+$/, Key],
  [/\.browser$/, Globe],
  [/\.whatsapp$/, CommentIcon],
  [/\.page$/, DocumentIcon]
]
const BY_KIND: Record<Approval["kind"], ZIcon> = { command: Terminal, edit: DocumentIcon, network: Globe, question: Help, tool: Wrench }
export function requestIcon(a: Approval): ZIcon {
  if (a.proposal) return People
  if (isConnect(a)) return Plug
  if (isLoginRequest(a)) return Key
  const key = a.title?.key ?? ""
  return BY_TITLE.find(([is]) => is.test(key))?.[1] ?? BY_KIND[a.kind]
}

/** The box what it asks stands in. */
export const REQUEST_BOX = "rounded-item border border-border bg-field"

interface RequestFrameProps {
  look?: RequestLook
  label: string
  icon: ZIcon
  title: string
  titleClass?: string
  /** Small lines under the title: whose it is and where, or what is missing. */
  under?: ReactNode
  /** At the end of the title's line. */
  end?: ReactNode
  /** What a yes does, and what a reviewer said. */
  notes?: ReadonlyArray<string | undefined>
  children?: ReactNode
  actions: ReactNode
}

export function RequestFrame({ look = "card", label, icon: Icon, title, titleClass, under, end, notes = [], children, actions }: RequestFrameProps) {
  const said = notes.filter((note) => note)
  return (
    <section aria-label={label} className={cx("flex min-w-0 flex-col gap-3", LOOKS[look])}>
      <div className="flex items-start gap-3">
        <span className="inline-flex size-8 flex-none items-center justify-center rounded-item bg-warning-soft text-warning" aria-hidden><Icon size={16} /></span>
        <div className="flex min-h-8 min-w-0 flex-1 flex-col justify-center gap-0.5">
          <p className={cx("m-0 text-body leading-5 font-semibold text-fg wrap-anywhere", titleClass)}>{title}</p>
          {under}
        </div>
        {end}
      </div>
      {children}
      {said.length > 0 && <div className="flex flex-col gap-0.5 text-small leading-small text-fg-muted">{said.map((note) => <p key={note} className="m-0 wrap-anywhere">{note}</p>)}</div>}
      <div className="flex flex-wrap items-center justify-end gap-2 [&>[data-variant=ghost]:first-child]:-ml-2.5">{actions}</div>
    </section>
  )
}

/** A line's own ground in a change: what it takes out, what it puts in. */
const diffLine = (line: string) => (line.startsWith("- ") ? "bg-danger-soft" : line.startsWith("+ ") ? "bg-success-soft" : "text-fg-muted")
/** Beyond this a value stands under its name, over the whole width. */
const INLINE_CHARS = 60

/** Exactly what a yes lets happen, whole: a long one scrolls, nothing is left out without saying so. */
export function RequestContent({ body }: { body: RequestBody }) {
  const box = cx(REQUEST_BOX, "max-h-60 overflow-auto text-small leading-5 text-fg")
  if (body.look === "fields") {
    return (
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a long request scrolls, and the keyboard must reach its end.
      <dl className={cx(box, "m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 px-3.5 py-2.5 select-text")} tabIndex={0}>
        {body.fields.map(([name, value]) => {
          const wide = value.length > INLINE_CHARS || value.includes("\n")
          return (
            <div key={name} className={wide ? "col-span-2 flex flex-col" : "col-span-2 grid grid-cols-subgrid"}>
              <dt className="text-fg-muted wrap-anywhere">{name}</dt>
              <dd className="m-0 whitespace-pre-wrap wrap-anywhere">{value}</dd>
            </div>
          )
        })}
      </dl>
    )
  }
  const text = body.look === "diff" ? body.text.split("\n").map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: the lines are positional (the same one can repeat) and have no id.
    <span key={i} className={cx("block min-h-5 px-3.5", diffLine(line))}>{line}</span>
  )) : body.text
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a long request scrolls, and the keyboard must reach its end.
    <pre className={cx(box, "m-0 py-2.5 whitespace-pre-wrap wrap-anywhere", body.look !== "diff" && "px-3.5", body.look === "text" ? "font-sans" : "font-mono")} tabIndex={0}>{text}</pre>
  )
}
