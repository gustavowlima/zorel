// What a data table block needs from the document that holds it: which document that is (the owner is the one the table is
// "owned by"), and whether the person may change it. A React context from the editor, read by the node view.
import { createContext, useContext } from "react"

export interface DataTableHost {
  readonly docId: string
  readonly editable: boolean
}

export const DataTableContext = createContext<DataTableHost | null>(null)
export const useDataTableHost = () => useContext(DataTableContext)
