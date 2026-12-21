// Settings › Connectors › Google Calendar. It is not an MCP server: Zorel signs in to Google itself (the Agenda uses the same
// sign-in), but to the person it is a connector like the others: in the store, then in the connected list with Manage. This
// holds its state and its dialogs (the sign-in and the Google client) for the page.
import { t } from "@zorel/i18n"
import { type ReactNode, useState } from "react"
import { engine } from "../../../engine"
import { useResource } from "../../../state/resource"
import { GoogleClientDialog, useGoogleConnect } from "../../agenda/google"
import type { GoogleClientInfo } from "./types"

export interface GoogleConnector {
  /** Whether a Google account is connected, and which. */
  connected: boolean
  email: string | null
  /** Starts the sign-in (it asks for the Google client first when there is none). */
  connect: () => void
  disconnect: () => void
  /** Opens the dialog that sets which Google client Zorel signs in with. */
  openClient: () => void
  /** The dialogs and the sign-in's status line: render once on the page. */
  overlays: ReactNode
}

export function useGoogleConnector(onError: (text: string) => void): GoogleConnector {
  const google = useResource(engine.settingsB.google)
  const [client, setClient] = useState<GoogleClientInfo | null>(null)
  const reload = google.reload
  const sign = useGoogleConnect(reload)
  const account = google.state.kind === "ready" ? google.state.data : undefined
  const failed = () => onError(t("connectors.failed"))
  return {
    connected: account?.connected ?? false,
    email: account?.email ?? null,
    connect: () => void sign.start(),
    disconnect: () => void engine.settingsB.googleDisconnect().then(reload, failed),
    openClient: () => void engine.settingsB.googleClient().then(setClient, failed),
    overlays: (
      <>
        {sign.feedback}
        {client && <GoogleClientDialog info={client} onClose={() => setClient(null)} onSaved={() => (setClient(null), reload())} />}
        {sign.dialog}
      </>
    )
  }
}
