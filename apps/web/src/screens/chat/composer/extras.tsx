// What the host of a Composer hands it from further up, so it is not a prop on every layer between: the context chips
// for the box's bar and the artifact open beside the chat (the Conversa panel). A Composer outside one reads neither.
import type { SelectionContext } from "@zorel/client"
import { createContext, useContext, type ReactNode } from "react"

export interface ComposerExtras {
  /** Inside the box's bottom bar, before the model picker. */
  readonly bar?: ReactNode
  /** The artifact open beside the chat and its selection: sent with each message as structured context. */
  readonly artifact?: SelectionContext | null | undefined
}

const Extras = createContext<ComposerExtras>({})
export const ComposerExtrasProvider = Extras.Provider
export const useComposerExtras = (): ComposerExtras => useContext(Extras)
