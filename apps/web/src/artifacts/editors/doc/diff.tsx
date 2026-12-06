// What the version drawer shows for two saved versions of a document: the Markdown lines that were added or removed.
import { textDiff } from "@zorel/doc-core"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { m } from "./messages"

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const BLOCK = { display: "block" } as const

export function DocDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const lines = useMemo(() => textDiff(decode(from.bytes), decode(to.bytes)), [from, to])
  if (lines.every((line) => line.kind === "same")) return <p className="mem-prose">{m("diffNone")}</p>
  return (
    <div className="mem-prose" role="group" aria-label={`${m("diffRemoved")} / ${m("diffAdded")}`}>
      {lines.map((line, at) =>
        line.kind === "add" ? (
          <ins key={at} className="diff-ins" style={BLOCK}>
            {line.text || " "}
          </ins>
        ) : line.kind === "del" ? (
          <del key={at} className="diff-del" style={BLOCK}>
            {line.text || " "}
          </del>
        ) : (
          <div key={at}>{line.text || " "}</div>
        )
      )}
    </div>
  )
}
