// A reply's Markdown (react-markdown, GFM, never raw HTML). Streaming-safe: the text is cut into blocks (model/blocks.ts)
// and a closed block renders once; only the open tail is read again as the reply grows. Agent mentions are chips, a link
// to a task (`#/chat/<id>`) is a chip that opens it, an image shows its alt text (never its source), a code block names
// its language and copies its text.
import { hueColor } from "@zorel/ui"
import { t } from "@zorel/i18n"
import { Check, Copy, PanelRight } from "lucide-react"
import { Children, createContext, isValidElement, memo, useContext, useState, type CSSProperties, type ReactNode } from "react"
import ReactMarkdown, { type Components } from "react-markdown"
import remarkGfm from "remark-gfm"
import { definitions, endsInFence, splitBlocks } from "./model/blocks"
import { taskName } from "./model/labels"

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

const MENTION = /(?<![\p{L}\p{N}_.-])@([\p{L}\p{N}][\p{L}\p{N}_-]*)/gu
const SAFE_LINK = /^(https?:|mailto:)/i

export const copyText = (text: string): Promise<void> => navigator.clipboard.writeText(text)

function Mention({ person }: { person: MentionPerson }) {
  const env = useContext(Env)
  return (
    <button type="button" className="chat-mention" style={{ "--hue": hueColor(person.color, person.position) } as CSSProperties} onClick={() => env?.openAgent(person.id)}>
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

function Inline({ tag: Tag, children, ...rest }: { tag: "p" | "li" | "td" | "th" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "strong" | "em"; children?: ReactNode }) {
  const env = useContext(Env)
  return <Tag {...rest}>{withMentions(children, env)}</Tag>
}

function Link({ href, children }: { href?: string | undefined; children?: ReactNode }) {
  const env = useContext(Env)
  const task = href && /^#\/chat\/([\p{L}\p{N}_-]+)$/u.exec(href)?.[1]
  if (task) {
    const title = env?.titles.get(task)
    return (
      <button type="button" className="chat-task-chip" onClick={() => env?.openTask(task)}>
        <PanelRight size={13} strokeWidth={1.6} aria-hidden />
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

function CodeBlock({ children }: { children?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const code = Children.toArray(children).find(isValidElement) as { props: { className?: string; children?: ReactNode } } | undefined
  const language = /language-([\w+-]+)/.exec(code?.props.className ?? "")?.[1]
  const text = textOf(code?.props.children).replace(/\n$/, "")
  const copy = () =>
    copyText(text).then(
      () => {
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      },
      (error: unknown) => console.error("copy failed", error)
    )
  return (
    <div className="chat-code">
      <div className="chat-code-head">
        <span>{language ?? ""}</span>
        <button type="button" className="chat-code-copy" onClick={copy} aria-label={copied ? t("common.copied") : t("common.copy")}>
          {copied ? <Check size={13} strokeWidth={1.6} aria-hidden /> : <Copy size={13} strokeWidth={1.6} aria-hidden />}
        </button>
      </div>
      {/* Focusable so a keyboard can scroll it sideways (no focus ring: the app has none by design). */}
      <pre tabIndex={0} role="region" aria-label={t("common.codeRegion")}>{children}</pre>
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
  pre: CodeBlock,
  img: ({ alt }) => <span>{alt}</span>,
  table: ({ children }) => (
    <div className="chat-table" tabIndex={0} role="region" aria-label={t("common.tableRegion")}>
      <table>{children}</table>
    </div>
  )
}

// `defs`: the message's link reference and footnote definitions, appended so a block resolves those defined in another
// block. A plain string, so a memoized block renders again only when the set of definitions changes.
const Block = memo(function Block({ text, defs }: { text: string; defs: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {defs && !endsInFence(text) ? `${text}\n\n${defs}` : text}
    </ReactMarkdown>
  )
})

/** Markdown text. `streaming`: the text still grows (only its last block is read again). */
export function Markdown({ text }: { text: string }) {
  const { closed, open } = splitBlocks(text)
  // Definitions usually come last, in the tail, so every block sees them all. The string changes only while a definition
  // line is being written: just then the closed blocks render again, otherwise they stay memoized.
  const defs = definitions([...closed, open])
  return (
    <div className="chat-md">
      {closed.map((block, i) => (
        <Block key={i} text={block} defs={defs} />
      ))}
      {open.trim() ? <Block text={open} defs={defs} /> : null}
    </div>
  )
}
