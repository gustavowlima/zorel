// One file's diff, drawn by the same engine as the Files editor (the language's colours, the changed words marked). The "+"
// beside a line, or a drag over the line numbers, picks lines and opens a comment that goes to the message box (side.rs).
import type { SelectedLineRange } from "@pierre/diffs"
import { type FileDiffOptions, PatchDiff } from "@pierre/diffs/react"
import { t } from "@zorel/i18n"
import { Button, Field } from "@zorel/ui"
import { useMemo, useState } from "react"
import { CODE_OPTIONS, LOOK, speak } from "./code-look"
import { commentParagraph, lineAt, parseDiff, patchOf } from "./diff"
import { Actions } from "./ui"

export function DiffView({ path, patch, onAddToChat }: { path: string; patch: string; onAddToChat: (text: string) => void }) {
  useState(speak)
  const lines = useMemo(() => parseDiff(patch), [patch])
  const whole = useMemo(() => patchOf(path, lines), [path, lines])
  const [picked, setPicked] = useState<SelectedLineRange | null>(null)
  const [text, setText] = useState("")

  const from = picked ? lineAt(lines, picked.start, picked.side) : -1
  const to = picked ? lineAt(lines, picked.end, picked.endSide ?? picked.side) : -1
  // The box opens under the lowest line picked, whichever way the drag went.
  const under = from < 0 || to < 0 ? undefined : lines[Math.max(from, to)]
  const close = () => {
    setPicked(null)
    setText("")
  }
  const send = () => {
    const paragraph = commentParagraph(path, lines, from, to, text.trim())
    if (paragraph) onAddToChat(paragraph)
    close()
  }

  const commenting = under !== undefined
  const options = useMemo<FileDiffOptions<undefined, undefined>>(
    () => ({
      ...CODE_OPTIONS,
      diffStyle: "unified",
      diffIndicators: "bars",
      hunkSeparators: "line-info-basic",
      lineDiffType: "word",
      overflow: "wrap",
      enableLineSelection: !commenting,
      enableGutterUtility: !commenting,
      onGutterUtilityClick: setPicked,
      onLineSelectionEnd: setPicked
    }),
    [commenting]
  )
  return (
    <PatchDiff
      patch={whole}
      options={options}
      style={LOOK}
      className="block"
      selectedLines={picked}
      lineAnnotations={under ? [under.kind === "removed" ? { side: "deletions", lineNumber: under.old ?? 0 } : { side: "additions", lineNumber: under.new ?? 0 }] : []}
      renderAnnotation={() => (
        <div className="flex flex-col gap-2 border-y border-border bg-surface p-2.5 whitespace-normal [font-family:system-ui,-apple-system,'Segoe_UI',sans-serif]">
          {/* biome-ignore lint/a11y/noAutofocus: the box appears after the person chose a line to comment on, so it takes focus. */}
          <Field label={t("diff.comment")} hideLabel multiline autoFocus placeholder={t("diff.commentHint")} value={text} onChange={setText} />
          <Actions>
            <Button size="sm" onPress={close}>
              {t("common.cancel")}
            </Button>
            <Button size="sm" isDisabled={text.trim() === ""} onPress={send}>
              {t("diff.addComment")}
            </Button>
          </Actions>
        </div>
      )}
    />
  )
}
