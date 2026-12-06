// csv and xlsx, read-only: tabs, a windowed grid (the rows in view only) with column letters and row numbers, and a
// line saying when the server cut rows, columns or sheets. Lazy: the grid is only loaded when a sheet is opened.
import { SHEET_LIMITS } from "@zorel/client"
import { colLabel } from "@zorel/sheet-core"
import { useState } from "react"
import { VirtualRows } from "../virtual-rows"
import { Failed, Loading } from "../loaded"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

export default function SheetViewer({ source }: ViewerProps) {
  const { state, reload } = useResource(async () => (source.sheet ? await source.sheet() : null))
  const [at, setAt] = useState(0)
  if (state.kind === "loading") return <Loading />
  if (state.kind === "failed") return <Failed onRetry={reload} />
  if (!state.data) return <Unsupported source={source} title={m("cantShow")} />
  const { tabs, truncatedTabs } = state.data
  const tab = tabs[Math.min(at, tabs.length - 1)]
  if (!tab) return <Unsupported source={source} title={m("emptySheet")} />
  const cols = Math.max(1, ...tab.rows.map((r) => r.length))
  const template = { gridTemplateColumns: `48px repeat(${cols}, minmax(96px, 240px))` }
  const cut = [
    tab.truncatedRows ? m("truncated", { rows: SHEET_LIMITS.rows }) : "",
    tab.truncatedCols ? m("truncatedCols", { cols: SHEET_LIMITS.cols }) : "",
    truncatedTabs ? m("truncatedTabs", { tabs: SHEET_LIMITS.tabs }) : ""
  ].filter(Boolean)
  return (
    <div className="vw-sheet">
      {tabs.length > 1 && (
        <div className="vw-sheet-tabs" role="tablist" aria-label={m("sheetTabs")}>
          {tabs.map((t, i) => (
            <button key={t.name} type="button" role="tab" aria-selected={i === at} data-selected={i === at || undefined} onClick={() => setAt(i)}>
              {t.name}
            </button>
          ))}
        </div>
      )}
      {tab.rows.length === 0 ? (
        <Unsupported source={source} title={m("emptySheet")} />
      ) : (
        <div className="vw-grid" role="grid" aria-label={m("grid", { name: tab.name })} aria-rowcount={tab.rows.length + 1} aria-colcount={cols + 1} tabIndex={0}>
          <div className="vw-row vw-head" role="row" style={template}>
            <span role="columnheader" />
            {Array.from({ length: cols }, (_, c) => (
              <span key={c} role="columnheader">{colLabel(c)}</span>
            ))}
          </div>
          <VirtualRows
            key={tab.name}
            items={tab.rows}
            getKey={(_, i) => String(i)}
            estimate={28}
            rowRole="none"
            render={(row, i) => (
              <div className="vw-row" role="row" style={template}>
                <span role="rowheader">{i + 1}</span>
                {Array.from({ length: cols }, (_, c) => (
                  <span key={c} role="gridcell">{row[c] ?? ""}</span>
                ))}
              </div>
            )}
          />
        </div>
      )}
      {cut.length > 0 && <p className="vw-cut" role="status">{cut.join(" · ")}</p>}
    </div>
  )
}
