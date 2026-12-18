// What the version drawer shows for two saved versions of a sheet: tabs added, removed or renamed, and the cells that
// changed (by stable ids, so an inserted row is not a change to the rows below it). A saved version is the server's JSON.
import { diffWorkbooks, findTab, toDisplay, type Cell, type Workbook } from "@zorel/sheet-core"
import { locale } from "@zorel/i18n"
import { useMemo } from "react"
import type { Snapshot } from "../../shell/types"
import { ChangesView, DiffNote } from "../changes-view"
import { m } from "./messages"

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

/** The first version diffs against nothing: no bytes at all is an empty workbook, not an unreadable one. */
const snapshotWorkbook = (s: Snapshot): Workbook | null => (s.bytes.length === 0 ? { tabOrder: [], tabs: {} } : workbookOf(s.bytes))

export function SheetDiff({ from, to }: { from: Snapshot; to: Snapshot }) {
  const result = useMemo(() => {
    const [a, b] = [snapshotWorkbook(from), snapshotWorkbook(to)]
    return a && b ? { a, b, diff: diffWorkbooks(a, b) } : null
  }, [from, to])
  if (!result) return <DiffNote>{m("diffUnreadable")}</DiffNote>
  const { a, b, diff } = result
  const tabs = [...diff.tabsAdded.map((n) => `${n}: ${m("diffAdded")}`), ...diff.tabsRemoved.map((n) => `${n}: ${m("diffRemoved")}`), ...diff.tabsRenamed.map((t) => `${t.from} ${m("diffRenamed")} ${t.to}`)]
  if (!tabs.length && !diff.changes.length) return <DiffNote>{m("diffNone")}</DiffNote>
  const rows = diff.changes.map((c) => ({ key: `${c.tab}!${c.a1}`, head: `${c.tab}!${c.a1}`, before: show(a, c.tab, c.before), after: show(b, c.tab, c.after) }))
  return <ChangesView lines={tabs} linesLabel={m("diffTabs")} rows={rows} rowsLabel={m("diffCells")} more={(n) => m("diffMore", { n })} nowrapHead />
}
