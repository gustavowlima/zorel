// "Export to Google Sheets": a copy of the live sheet in the person's own Drive. The first time Google asks them to allow it, in
// the tab reserved by the click (after an await the browser would block a new one). Without that stop the copy opens in the tab;
// after it the tab is Google's, out of this page's reach, so the note's "Open" is the way to the copy.
import { locale, t } from "@zorel/i18n"
import { Close } from "@zorel/icons"
import { Button, IconButton } from "@zorel/ui"
import { useState } from "react"
import { engine } from "../../engine"
import { platform } from "../../platform"
import { refusalMessage } from "../../screens/agenda/api"
import { openExternal, reserveGoogleLogin } from "../../screens/agenda/external"
import { useGoogleConnect } from "../../screens/agenda/google"
import { ActionToast, Toast } from "../../screens/toast"
import { m } from "./messages"

type State = { kind: "idle" | "sending" } | { kind: "done"; url: string } | { kind: "failed"; message: string }
/** undefined = outside a browser, which opens addresses itself; null = no tab to use. */
type Tab = Window | null | undefined

export function useGoogleSheets(artifactId: string) {
  const [state, setState] = useState<State>({ kind: "idle" })
  const close = () => setState({ kind: "idle" })

  const create = async (tab: Tab, asked: boolean) => {
    setState({ kind: "sending" })
    try {
      const { url } = await engine.artifacts.toGoogleSheets(artifactId, locale())
      setState({ kind: "done", url })
      if (tab === undefined) await openExternal(url)
      else if (tab && !tab.closed) tab.location.replace(url)
    } catch (error) {
      const reason = (error as { body?: { reason?: unknown } } | null)?.body?.reason
      if (reason === "connect" && !asked) {
        close()
        return void google.start(true, tab)
      }
      console.error("google sheets:", error)
      tab?.close()
      setState({ kind: "failed", message: reason === "connect" ? m("sheetsNotAllowed") : reason === "api_disabled" ? m("sheetsApiOff") : (refusalMessage(error) ?? m("sheetsFailed")) })
    }
  }
  const google = useGoogleConnect(() => void create(platform.kind === "web" ? null : undefined, true), "drive")

  return {
    send: () => {
      if (state.kind !== "sending" && !google.busy) void create(reserveGoogleLogin(), false)
    },
    overlays: (
      <>
        {google.feedback}
        {google.dialog}
        {state.kind === "failed" && <ActionToast feedback={{ message: state.message, tone: "error" }} onClose={close} />}
        {(state.kind === "sending" || state.kind === "done") && (
          <Toast className="fixed inset-x-0 bottom-6 mx-auto w-max max-w-[calc(100%-2rem)] gap-2 py-2 pr-2 pl-4 text-small">
            <span>{m(state.kind === "done" ? "sheetsDone" : "sheetsSending")}</span>
            {state.kind === "done" && <Button variant="secondary" size="sm" onPress={() => void openExternal(state.url)}>{m("sheetsOpen")}</Button>}
            {state.kind === "done" && <IconButton icon={Close} label={t("common.close")} size="xs" onPress={close} />}
          </Toast>
        )}
      </>
    )
  }
}
