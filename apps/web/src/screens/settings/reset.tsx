// Settings › Storage › Reset Zorel: erases everything Zorel keeps on this computer, after a dialog that says what goes and
// what stays, offers the export first and asks for a typed word. The engine does it (apps/server reset.ts): it stops the
// agents and leaves a marker, the app opens again, and the new engine erases before it opens anything. Only the desktop
// app's own engine has the route: on a team server or in a browser it answers 404 and this block isn't shown.
import { formatNumber, t } from "@zorel/i18n"
import { Button, Dialog, DialogActions, DialogBody, DialogForm, Field, Note, SettingRow, SettingsGroup } from "@zorel/ui"
import { useEffect, useState } from "react"
import { platform } from "../../platform"
import { platformTransport } from "../../platform-transport"
import { logFailure } from "./parts"
import { m } from "./reset-messages"
import { shell } from "./shell"

const ROUTE = "/api/workspace/reset"
// WebKit writes localStorage to disk about half a second after a change: closing sooner could bring the old one back.
const STORAGE_WRITTEN_MS = 1000

/** `reopen`: asked for, but the app couldn't open itself again; the person does. */
type Step = "asking" | "working" | "reopen"

export function ResetZorel() {
  const [copies, setCopies] = useState<number | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (platform.kind !== "tauri") return
    platformTransport.request("GET", ROUTE).then((answer) => setCopies((answer as { copies: number }).copies), (e: unknown) => console.debug("reset: not on this Zorel", e))
  }, [])
  if (copies === null) return null
  return (
    <SettingsGroup title={m("group")}>
      <SettingRow title={m("title")} hint={m("hint")} control={<Button variant="danger" size="sm" onPress={() => setOpen(true)}>{m("open")}</Button>} />
      {open && <ResetDialog copies={copies} onClose={() => setOpen(false)} />}
    </SettingsGroup>
  )
}

function ResetDialog({ copies, onClose }: { copies: number; onClose: () => void }) {
  const [step, setStep] = useState<Step>("asking")
  const [typed, setTyped] = useState("")
  const [exported, setExported] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const sure = typed.trim().toLowerCase() === m("word")

  const exportFirst = () => {
    setFailed(null)
    shell.exportWorkspace().then(setExported, (e) => {
      logFailure("reset: export")(e)
      setFailed(t("storage.move.exportFailed"))
    })
  }
  const reset = async () => {
    if (!sure || step !== "asking") return
    setStep("working")
    setFailed(null)
    try {
      await platformTransport.request("POST", ROUTE, {})
    } catch (e) {
      logFailure("reset")(e)
      setFailed(m("failed"))
      return setStep("asking")
    }
    // The engine's part is certain from here. This computer's own choices go too: the page's, and the shell's notices.
    localStorage.clear()
    await shell.setNotifyPrefs({ enabled: true, sound: false }).catch(logFailure("reset: notices"))
    await new Promise((done) => setTimeout(done, STORAGE_WRITTEN_MS))
    await shell.reopen().catch((e) => {
      logFailure("reset: reopen")(e)
      setStep("reopen")
    })
  }

  return (
    <Dialog title={m("ask")} isOpen onClose={() => step === "asking" && onClose()}>
      {step === "asking" ? (
        <DialogForm onSubmit={(e) => { e.preventDefault(); void reset() }}>
          <DialogBody>{m("intro")}</DialogBody>
          <List title={m("goes")} items={[m("goesWork"), m("goesFiles"), m("goesKeys"), m("goesApp")]} />
          {copies > 0 && <Note tone="warning" className="p-0! text-small!">{m(copies === 1 ? "copy" : "copies", { count: formatNumber(copies) })}</Note>}
          <List title={m("stays")} items={[m("staysProjects"), m("staysTools"), m("staysExports")]} />
          <SettingRow className="rounded-block bg-control px-4" title={exported ? m("exported") : m("backup")} hint={t("storage.move.exportHint")}
            control={<Button size="sm" onPress={exportFirst}>{t("storage.move.exportAction")}</Button>} />
          <Field label={m("type", { word: m("word") })} value={typed} onChange={setTyped} autoComplete="off" spellCheck="false" />
          {failed && <Note tone="danger" className="p-0! text-small!">{failed}</Note>}
          <DialogActions>
            <Button variant="ghost" onPress={onClose}>{t("common.cancel")}</Button>
            <Button variant="danger" type="submit" isDisabled={!sure}>{m("confirm")}</Button>
          </DialogActions>
        </DialogForm>
      ) : (
        <p role="status" className="m-0 text-small leading-small text-fg-secondary">{m(step)}</p>
      )}
    </Dialog>
  )
}

function List({ title, items }: { title: string; items: readonly string[] }) {
  return (
    <section className="flex flex-col gap-1 text-small leading-small">
      <h3 className="m-0 text-small font-semibold text-fg">{title}</h3>
      <ul className="m-0 flex flex-col gap-0.5 pl-4.5 text-fg-secondary">
        {items.map((item) => <li key={item}>{item}</li>)}
      </ul>
    </section>
  )
}
