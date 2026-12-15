// What the version drawer shows for two saved versions of a document: per page (matched by id), the Markdown lines that were
// added or removed; a page only in one version is marked added or removed as a whole.
import { decodeDoc, diffDocs, type PageDiff } from "@zorel/doc-core"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { m } from "./messages"
import { pageLabel } from "./pages/page-model"

const decode = (bytes: Uint8Array) => decodeDoc(new TextDecoder().decode(bytes))
const BLOCK = { display: "block" } as const

function Lines({ lines }: { lines: PageDiff["lines"] }) {
  return (
    <>
      {lines.map((line, at) =>
        line.kind === "add" ? (
          <ins key={at} className="diff-ins" style={BLOCK}>
            {line.text || " "}
          </ins>
        ) : line.kind === "del" ? (
          <del key={at} className="diff-del" style={BLOCK}>
            {line.text || " "}
          </del>
        ) : (
          <div key={at}>{line.text || " "}</div>
        )
      )}
    </>
  )
}

const STATUS = { added: "diffPageAdded", removed: "diffPageRemoved", changed: "diffPageChanged", same: "diffPageSame" } as const

export function DocDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const pages = useMemo(() => diffDocs(decode(from.bytes), decode(to.bytes)), [from, to])
  if (pages.every((page) => page.status === "same")) return <p className="mem-prose">{m("diffNone")}</p>
  const several = pages.length > 1
  return (
    <div className="mem-prose" role="group" aria-label={`${m("diffRemoved")} / ${m("diffAdded")}`}>
      {pages.filter((page) => page.status !== "same").map((page) => (
        <section key={page.id} aria-label={pageLabel(page)}>
          {several && <h3 className="doc-diff-page">{pageLabel(page)} <span className="doc-diff-status">{m(STATUS[page.status])}</span></h3>}
          <Lines lines={page.lines} />
        </section>
      ))}
    </div>
  )
}
