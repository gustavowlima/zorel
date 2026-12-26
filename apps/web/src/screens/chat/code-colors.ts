// The colours of a reply's code, from the editor's own highlighter and theme (panels/code-look.ts). Heavy, so the chat
// imports it only when a finished code block is on screen.
import { getFiletypeFromFileName, getSharedHighlighter } from "@pierre/diffs"
import { CODE_OPTIONS } from "./panels/code-look"

export type CodeLine = ReadonlyArray<{ content: string; color?: string | undefined }>

/** The code's lines, cut by colour. `language`: what the fence says, an extension ("ts") or a name ("typescript"). */
export async function colored(text: string, language: string): Promise<ReadonlyArray<CodeLine>> {
  const byExtension = getFiletypeFromFileName(`x.${language}`)
  const lang = byExtension === "text" ? language : byExtension
  const { theme, preferredHighlighter } = CODE_OPTIONS
  const highlighter = await getSharedHighlighter({ themes: [theme], langs: [lang], preferredHighlighter })
  return highlighter.codeToTokens(text, { lang, theme }).tokens
}
