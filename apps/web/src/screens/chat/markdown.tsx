// A reply's Markdown (react-markdown, GFM, never raw HTML). Streaming-safe: the text is cut into blocks (model/blocks.ts)
// and a closed block renders once; only the open tail is read again as the reply grows. Agent mentions are chips, a link
// to a task (`#/chat/<id>`) is a chip that opens it, an image shows its alt text (never its source), a code block names
// its language, copies its text and, once closed, takes the editor's colours; a finished one that is an SVG or a Mermaid diagram is drawn.
import { cx, hueColor } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Check, Copy, PanelRight } from "@zorel/icons"
import { Children, createContext, Fragment, isValidElement, memo, useContext, useEffect, useState, type CSSProperties, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { drawingOf } from "@zorel/ui/drawing/svg"
import { DrawingBlock } from "../../components/viewers/drawing"
import type { CodeLine } from "./code-colors"
import { definitions, endsInFence, splitBlocks } from "./model/blocks"
import { taskName } from "./model/labels"
import { BARE, MONO } from "./rows/parts"

interface MentionPerson {
  id: string
  name: string
  color: string | null | undefined
  position: number
}
export interface MarkdownEnv {
  /** Mentionable agents by lower-cased handle. */
  people: ReadonlyMap<string, MentionPerson>
  /** The chats' titles by id, for the task chips. */
  titles: ReadonlyMap<string, string>
  openAgent: (agentId: string) => void
  openTask: (chatId: string) => void
}

const Env = createContext<MarkdownEnv | undefined>(undefined)
export const MarkdownProvider = Env.Provider

/** A mention or a task link: a round chip. A mention is the agent's own colour (--hue): its tint on a wash of it. */
const CHIP = cx(BARE, "inline-flex items-center rounded-full px-2")
const MENTION_CHIP = cx(
  CHIP,
  "bg-[color-mix(in_srgb,var(--hue)_16%,transparent)] text-[color-mix(in_srgb,var(--hue)_70%,white)]",
  "supports-[color:oklch(from_red_l_c_h)]:text-[oklch(from_var(--hue)_calc(l_+_(1_-_l)_*_.28)_c_h)]"
)
const TASK_CHIP = cx(CHIP, "gap-1.25 bg-accent-soft text-accent-text")
/** What the reply's elements look like (the Markdown renders them, so their classes live here, not in a stylesheet). */
const HEADING = "m-0 text-lead leading-lead font-semibold"
const SMALL_HEADING = "m-0 font-semibold"
const CELL = "border border-border px-2.5 py-1 text-left"
const TAG_CLASS: Partial<Record<InlineTag, string>> = { p: "m-0", h1: HEADING, h2: HEADING, h3: HEADING, h4: SMALL_HEADING, h5: SMALL_HEADING, h6: SMALL_HEADING, td: CELL, th: CELL }

const MENTION = /(?<![\p{L}\p{N}_.-])@([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu
const SAFE_LINK = /^(https?:|mailto:)/i

export const copyText = (text: string): Promise<void> => navigator.clipboard.writeText(text)

function Mention({ person }: { person: MentionPerson }) {
  const env = useContext(Env)
  return (
    <button type="button" data-mention className={MENTION_CHIP} style={{ "--hue": hueColor(person.color, person.position) } as CSSProperties} onClick={() => env?.openAgent(person.id)}>
      @{person.name}
    </button>
  )
}

/** Plain text with the mentions of known agents turned into chips. */
function withMentions(children: ReactNode, env: MarkdownEnv | undefined): ReactNode {
  if (!env || env.people.size === 0) return children
  return Children.map(children, (child) => {
    if (typeof child !== "string") return child
    const parts: ReactNode[] = []
    let last = 0
    for (const match of child.matchAll(MENTION)) {
      const person = env.people.get(match[1]!.toLowerCase())
      if (!person) continue
      parts.push(child.slice(last, match.index), <Mention key={match.index} person={person} />)
      last = match.index + match[0].length
    }
    return parts.length === 0 ? child : [...parts, child.slice(last)]
  })
}

type InlineTag = "p" | "li" | "td" | "th" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "strong" | "em"

function Inline({ tag: Tag, children, ...rest }: { tag: InlineTag; children?: ReactNode }) {
  const env = useContext(Env)
  return <Tag {...rest} className={TAG_CLASS[Tag]}>{withMentions(children, env)}</Tag>
}

function Link({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  const env = useContext(Env)
  const task = href && /^#\/chat\/([\p{L}\p{N}_-]+)$/u.exec(href)?.[1]
  if (task) {
    const title = env?.titles.get(task)
    return (
      <button type="button" className={TASK_CHIP} onClick={() => env?.openTask(task)}>
        <PanelRight size={16} aria-hidden />
        {title ? t("task.openNamed", { title: taskName(title) }) : children}
      </button>
    )
  }
  // Only web and mail links open; anything else stays text.
  if (!href || !SAFE_LINK.test(href)) return <>{children}</>
  return (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  )
}

const textOf = (node: ReactNode): string => (typeof node === "string" ? node : Array.isArray(node) ? node.map(textOf).join("") : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "")

/** The block's code fence is still open: a drawing waits for its last line, the code shows meanwhile. */
const Writing = createContext(false)

/** The block's lines in the editor's colours; undefined (plain text) while it is written, while the colours load, or without a known language. */
function useColors(text: string, language: string | undefined): ReadonlyArray<CodeLine> | undefined {
  const [colors, setColors] = useState<{ text: string; lines: ReadonlyArray<CodeLine> }>()
  useEffect(() => {
    if (!language) return
    let gone = false
    import("./code-colors")
      .then((m) => m.colored(text, language))
      .then((lines) => gone || setColors({ text, lines }), (error: unknown) => console.warn("code colours failed", error))
    return () => {
      gone = true
    }
  }, [text, language])
  return colors?.text === text ? colors.lines : undefined
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const writing = useContext(Writing)
  const code = Children.toArray(children).find(isValidElement) as { props: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w+-]+)/.exec(code?.props.className ?? "")?.[1]
  const text = textOf(code?.props.children).replace(/\n$/, "")
  const lines = useColors(text, writing ? undefined : language)
  const copy = () =>
    copyText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      },
      (error: unknown) => console.error("copy failed", error)
    )
  const body = (
    // Focusable so a keyboard can scroll it sideways (no focus ring: the app has none by design).
    // biome-ignore lint/a11y/useSemanticElements: a pre cannot become a section; the region role names the scroll area.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: focus lets a keyboard scroll the code sideways.
    <pre className={cx("m-0 overflow-x-auto px-3 pt-1.5 pb-2.5 text-small leading-small", MONO)} tabIndex={0} role="region" aria-label={t("common.codeRegion")}>
      {lines ? (
        <code>
          {lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: the lines of a finished text, in a fixed order.
            <Fragment key={i}>
              {i > 0 ? "\n" : null}
              {/* biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a finished line, in a fixed order. */}
              {line.map((piece, n) => <span key={n} style={{ color: piece.color }}>{piece.content}</span>)}
            </Fragment>
          ))}
        </code>
      ) : children}
    </pre>
  )
  const drawing = writing ? undefined : drawingOf(language, text)
  if (drawing) return <DrawingBlock kind={drawing} text={text} copied={copied} onCopy={copy} code={body} />
  return (
    <div className="overflow-hidden rounded-block bg-code">
      <div className="flex min-h-(--control-h-xs) items-center justify-between pt-1 pr-2 pl-3 text-small text-fg-dim">
        <span>{language ?? ""}</span>
        <button type="button" className={cx(BARE, "inline-flex rounded-control-sm p-1 text-fg-muted hover:bg-hover hover:text-fg")} onClick={copy} aria-label={copied ? t("common.copied") : t("common.copy")}>
          {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        </button>
      </div>
      {body}
    </div>
  )
}

const inline = (tag: Parameters<typeof Inline>[0]["tag"]) => (props: { children?: ReactNode }) => <Inline tag={tag}>{props.children}</Inline>
const components: Components = {
  p: inline("p"),
  li: inline("li"),
  td: inline("td"),
  th: inline("th"),
  h1: inline("h1"),
  h2: inline("h2"),
  h3: inline("h3"),
  h4: inline("h4"),
  h5: inline("h5"),
  h6: inline("h6"),
  strong: inline("strong"),
  em: inline("em"),
  a: Link,
  ul: ({ children }) => <ul className="m-0 pl-5.5">{children}</ul>,
  ol: ({ children }) => <ol className="m-0 pl-5.5">{children}</ol>,
  blockquote: ({ children }) => <blockquote className="m-0 border-l-2 border-border-strong pl-3 text-fg-secondary">{children}</blockquote>,
  pre: CodeBlock,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => (
    // biome-ignore lint/a11y/useSemanticElements: the region role names the scrollable table wrapper.
    // biome-ignore lint/a11y/noNoninteractiveTabindex: focus lets a keyboard scroll the table sideways.
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("common.tableRegion")}>
      <table className="border-collapse">{children}</table>
    </div>
  )
}

// `defs`: the message's link reference and footnote definitions, appended so a block resolves those defined in another
// block. A plain string, so a memoized block renders again only when the set of definitions changes.
const Block = memo(function Block({ text, defs }: { text: string; defs: string }) {
  return (
    <Writing.Provider value={endsInFence(text)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {defs && !endsInFence(text) ? `${text}\n\n${defs}` : text}
      </ReactMarkdown>
    </Writing.Provider>
  )
})

// The text of a reply. Inline code is the one element the components below do not own (a block's code sits in its <pre>).
const MD = cx("flex min-w-0 flex-col gap-2 wrap-anywhere", "[&_:not(pre)>code]:rounded-tag [&_:not(pre)>code]:bg-code [&_:not(pre)>code]:px-1.25 [&_:not(pre)>code]:py-px [&_:not(pre)>code]:text-[0.92em]", "[&_:not(pre)>code]:[font-family:var(--font-mono,ui-monospace,monospace)]")
/** A reply's text sits in a bubble (a column child of the reply, not inside a card). */
const BUBBLE = "max-w-[min(100%,--spacing(190))] self-start rounded-bubble rounded-tl-[4px] bg-surface px-3.5 py-2.5 text-fg"

/** Markdown text. `streaming`: the text still grows (only its last block is read again). */
export function Markdown({ text, bubble = false }: { text: string; bubble?: boolean }) {
  const { closed, open } = splitBlocks(text)
  // Definitions usually come last, in the tail, so every block sees them all. The string changes only while a definition
  // line is being written: just then the closed blocks render again, otherwise they stay memoized.
  const defs = definitions([...closed, open])
  return (
    <div className={cx(MD, bubble && BUBBLE)}>
      {closed.map((block, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: blocks are positional chunks of the stream: the closed list only grows and the text can repeat.
        <Block key={i} text={block} defs={defs} />
      ))}
      {open.trim() ? <Block text={open} defs={defs} /> : null}
    </div>
  )
}
