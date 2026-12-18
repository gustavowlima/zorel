// The version drawer's list of changes shared by the sheet and the table: lines for what was added, removed or renamed, and a
// table of the cells that changed (capped, with a note for the rest). The kind's own Diff builds the text and passes it in.
import type { ReactNode } from "react"
import { cx } from "@zorel/ui"

const MAX_CHANGES = 200
const CELL = "border-b border-border px-2 py-1 text-left font-normal wrap-anywhere"

/** One quiet line (nothing changed, unreadable, record counts). */
export const DiffNote = ({ children }: { children: ReactNode }) => <p className="m-0 text-small text-fg-muted">{children}</p>

export interface ChangeRow { readonly key: string; readonly head: string; readonly before: string; readonly after: string }

export function ChangesView({ lines, linesLabel, rows, rowsLabel, more, note, nowrapHead }: {
  readonly lines: readonly string[]
  readonly linesLabel: string
  readonly rows: readonly ChangeRow[]
  readonly rowsLabel: string
  /** The note for the rows past the cap, given how many. */
  readonly more: (n: number) => string
  /** A line between the two (the table's record counts). */
  readonly note?: ReactNode
  readonly nowrapHead?: boolean
}) {
  return (
    <div className="flex flex-col gap-3 text-small">
      {lines.length > 0 && (
        <ul aria-label={linesLabel} className="m-0 pl-4.5">
          {lines.map((line) => <li key={line}>{line}</li>)}
        </ul>
      )}
      {note}
      {rows.length > 0 && (
        <table aria-label={rowsLabel} className="w-full border-collapse">
          <tbody>
            {rows.slice(0, MAX_CHANGES).map((r) => (
              <tr key={r.key}>
                <th scope="row" className={cx(CELL, "text-fg-muted", nowrapHead && "whitespace-nowrap")}>{r.head}</th>
                <td className={CELL}><del className="diff-del">{r.before}</del></td>
                <td className={CELL}><ins className="diff-ins">{r.after}</ins></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rows.length > MAX_CHANGES && <DiffNote>{more(rows.length - MAX_CHANGES)}</DiffNote>}
    </div>
  )
}
