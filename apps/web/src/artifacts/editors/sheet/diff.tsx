// What the version drawer shows for two saved versions of a sheet: tabs added, removed or renamed, and the cells that
// changed (by stable ids, so an inserted row is not a change to the rows below it). A saved version is the server's JSON.
import { diffWorkbooks, findTab, toDisplay, type Cell, type Workbook } from "@zorel/sheet-core"
import { locale } from "@zorel/i18n"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { m } from "./messages"

const MAX_CHANGES = 200

/** The workbook of a saved version, or null when the bytes are not one of ours. */
export function workbookOf(bytes: Uint8Array): Workbook | null {
  try {
    const file = JSON.parse(new TextDecoder().decode(bytes)) as { format?: string; version?: number; workbook?: Workbook }
    return file.format === "zorel-sheet" && file.version === 1 && file.workbook ? file.workbook : null
  } catch {
    return null
  }
}

function show(wb: Workbook, tab: string, cell: Cell | undefined): string {
  if (!cell) return m("diffEmpty")
  if (cell.f === undefined) return cell.v === undefined || cell.v === null || cell.v === "" ? m("diffEmpty") : String(cell.v)
  const t = findTab(wb, tab) ?? wb.tabs[wb.tabOrder[0]!]!
  try {
    return `=${toDisplay(cell.f, { wb, tabId: t.id, locale: locale() })}`
  } catch {
    return `=${cell.f}`
  }
}

export function SheetDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const result = useMemo(() => {
    const [a, b] = [workbookOf(from.bytes), workbookOf(to.bytes)]
    return a && b ? { a, b, diff: diffWorkbooks(a, b) } : null
  }, [from, to])
  if (!result) return <p className="sheet-diff-note">{m("diffUnreadable")}</p>
  const { a, b, diff } = result
  const tabs = [...diff.tabsAdded.map((n) => `${n}: ${m("diffAdded")}`), ...diff.tabsRemoved.map((n) => `${n}: ${m("diffRemoved")}`), ...diff.tabsRenamed.map((t) => `${t.from} ${m("diffRenamed")} ${t.to}`)]
  if (!tabs.length && !diff.changes.length) return <p className="sheet-diff-note">{m("diffNone")}</p>
  return (
    <div className="sheet-diff">
      {tabs.length > 0 && (
        <ul aria-label={m("diffTabs")}>
          {tabs.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {diff.changes.length > 0 && (
        <table aria-label={m("diffCells")}>
          <tbody>
            {diff.changes.slice(0, MAX_CHANGES).map((c) => (
              <tr key={`${c.tab}!${c.a1}`}>
                <th scope="row">{`${c.tab}!${c.a1}`}</th>
                <td>
                  <del className="diff-del">{show(a, c.tab, c.before)}</del>
                </td>
                <td>
                  <ins className="diff-ins">{show(b, c.tab, c.after)}</ins>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {diff.changes.length > MAX_CHANGES && <p className="sheet-diff-note">{m("diffMore", { n: diff.changes.length - MAX_CHANGES })}</p>}
    </div>
  )
}
