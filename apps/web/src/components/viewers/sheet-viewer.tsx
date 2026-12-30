// csv and xlsx, read-only: tabs, a windowed grid (the rows in view only) with column letters and row numbers, and a
// line saying when the server cut rows, columns or sheets. Lazy: the grid is only loaded when a sheet is opened.
import { SHEET_LIMITS } from "@zorel/client"
import { colLabel } from "@zorel/sheet-core"
import { useState } from "react"
import { VirtualRows } from "../virtual-rows"
import { t } from "@zorel/i18n"
import { CenterSpinner, cx } from "@zorel/ui"
import { Failed } from "../loaded"
import { useResource } from "../../state/resource"
import { m } from "./messages"
import { Unsupported } from "./unsupported"
import type { ViewerProps } from "./types"

// A row of the grid: its columns come from the inline template; the cells are hairline boxes, the row and column headers a step brighter.
const HEADERS = "[&>[role=columnheader]]:bg-control [&>[role=columnheader]]:text-center [&>[role=columnheader]]:text-fg-muted [&>[role=rowheader]]:bg-control [&>[role=rowheader]]:text-center [&>[role=rowheader]]:text-fg-muted"
const ROW = cx("grid w-max min-w-full border-b border-border [&>span]:truncate [&>span]:border-r [&>span]:border-border [&>span]:px-2 [&>span]:py-1", HEADERS)

export default function SheetViewer({ source }: ViewerProps) {
  const { state, reload } = useResource(async () => (source.sheet ? await source.sheet() : null))
  const [at, setAt] = useState(0)
  if (state.kind === "loading") return <CenterSpinner label={t("common.loading")} />
  if (state.kind === "failed") return <Failed onRetry={reload} detail={state.message} />
  if (!state.data) return <Unsupported source={source} reason="cantShow" />
  const { tabs, truncatedTabs } = state.data
  const tab = tabs[Math.min(at, tabs.length - 1)]
  if (!tab) return <Unsupported source={source} reason="empty" />
  const cols = Math.max(1, ...tab.rows.map((r) => r.length))
  const labels = Array.from({ length: cols }, (_, c) => colLabel(c))
  const template = { gridTemplateColumns: `48px repeat(${cols}, minmax(96px, 240px))` }
  const cut = [
    tab.truncatedRows ? m("truncated", { rows: SHEET_LIMITS.rows }) : "",
    tab.truncatedCols ? m("truncatedCols", { cols: SHEET_LIMITS.cols }) : "",
    truncatedTabs ? m("truncatedTabs", { tabs: SHEET_LIMITS.tabs }) : ""
  ].filter(Boolean)
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {tabs.length > 1 && (
        <div className="flex flex-none gap-1 overflow-x-auto px-2 py-1.5" role="tablist" aria-label={m("sheetTabs")}>
          {tabs.map((t, i) => (
            <button key={t.name} type="button" role="tab" className="h-(--control-h-sm) rounded-control-sm bg-transparent px-3 text-body-xs text-fg-muted font-[family-name:inherit] aria-selected:bg-control aria-selected:text-fg hover:bg-hover touch:h-11" aria-selected={i === at} data-selected={i === at || undefined} onClick={() => setAt(i)}>
              {t.name}
            </button>
          ))}
        </div>
      )}
      {tab.rows.length === 0 ? (
        <Unsupported source={source} reason="empty" />
      ) : (
        // biome-ignore-start lint/a11y/useSemanticElements: a windowed grid of divs: a `table` cannot be virtualised, so the ARIA grid roles carry the structure.
        // biome-ignore-start lint/a11y/useFocusableInteractive: rows and cells are read-only; the grid itself takes focus (tabIndex 0) and the keyboard scrolls it.
        <div className="min-h-0 flex-1 overflow-auto bg-canvas text-small" role="grid" aria-label={m("grid", { name: tab.name })} aria-rowcount={tab.rows.length + 1} aria-colcount={cols + 1} tabIndex={0}>
          <div className={cx(ROW, "sticky top-0 z-1")} role="row" style={template}>
            <span role="columnheader" />
            {labels.map((label) => (
              <span key={label} role="columnheader">{label}</span>
            ))}
          </div>
          <VirtualRows
            key={tab.name}
            items={tab.rows}
            getKey={(_, i) => String(i)}
            estimate={28}
            rowRole="none"
            render={(row, i) => (
              <div className={ROW} role="row" style={template}>
                <span role="rowheader">{i + 1}</span>
                {labels.map((label, c) => (
                  <span key={label} role="gridcell">{row[c] ?? ""}</span>
                ))}
              </div>
            )}
          />
        </div>
        // biome-ignore-end lint/a11y/useFocusableInteractive: see the matching start
        // biome-ignore-end lint/a11y/useSemanticElements: see the matching start
      )}
      {cut.length > 0 && <p className="m-0 flex-none border-t border-border px-3 py-1.5 text-small text-fg-muted" role="status">{cut.join(" · ")}</p>}
    </div>
  )
}
