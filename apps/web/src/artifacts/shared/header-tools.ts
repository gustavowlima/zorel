// Where the frame's header takes the tools of the open editor (the table's search, fields and New record). Null: the editor draws them itself.
import { createContext } from "react"

export const HeaderTools = createContext<HTMLElement | null>(null)
