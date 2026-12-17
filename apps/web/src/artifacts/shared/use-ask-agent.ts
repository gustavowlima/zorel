// The "ask the agent" plumbing every editor repeats: report the selection to the shell, open the Conversa panel, and clear
// the selection when the editor goes away. `publish` is for selection changes; `ask` for the editor's own ask button.
import type { SelectionContext } from "@zorel/client"
import { useCallback, useEffect, useRef } from "react"
import type { EditorProps } from "../shell/types"

export function useAskAgent({ onSelection, onAsk }: Pick<EditorProps, "onSelection" | "onAsk">) {
  const latest = useRef({ onSelection, onAsk })
  latest.current = { onSelection, onAsk }
  useEffect(() => () => latest.current.onSelection(null), [])
  const publish = useCallback((ctx: SelectionContext | null) => latest.current.onSelection(ctx), [])
  /** With a selection (`ctx`): reports it and opens the panel with its chip. Without: opens the panel, or closes it when it is open. */
  const ask = useCallback((ctx?: SelectionContext | null) => {
    if (ctx) latest.current.onSelection(ctx)
    latest.current.onAsk?.(ctx ? "open" : "toggle")
  }, [])
  return { publish, ask }
}
