import { t } from "@zorel/i18n"
import * as SecureStore from "expo-secure-store"
import { useEffect, useState } from "react"
import { ExampleChips } from "./coachmark"
import { EXAMPLES } from "./tips"
import { Button } from "./ui-buttons"
import { Field } from "./ui-controls"
import { Sheet } from "./ui-feedback"
import { T } from "./ui-text"

const KEY = "zorel.firstRunDevice"

export function useFirstRun(deviceId: string | undefined) {
  const [seen, setSeen] = useState<string>()
  useEffect(() => {
    if (!deviceId) return
    let current = true
    SecureStore.getItemAsync(KEY).then(
      (stored) => { if (current) setSeen(stored ?? "") },
      () => { if (current) setSeen("") }
    )
    return () => { current = false }
  }, [deviceId])
  return {
    done: seen === deviceId && deviceId !== undefined,
    open: !!deviceId && seen !== undefined && seen !== deviceId,
    finish: () => {
      if (!deviceId) return
      setSeen(deviceId)
      void SecureStore.setItemAsync(KEY, deviceId).catch((error) => console.warn("first run: could not save", error))
    }
  }
}

export function FirstRun({ open, onClose, onDraft, hasAgent }: { open: boolean; onClose: () => void; onDraft: (draft: string) => void; hasAgent: boolean }) {
  const [ask, setAsk] = useState(false)
  const [draft, setDraft] = useState("")
  const finish = (text: string) => {
    if (text.trim()) onDraft(text.trim())
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={t(ask ? "firstRun.askTitleAnon" : "firstRun.helloTitle")} closeLabel={t("firstRun.skip")} leading={{ label: t("firstRun.skip"), onPress: onClose }}>
      {!ask ? (
        <>
          <T kind="body" tone="secondary">{t(hasAgent ? "mobile.firstRun.intro" : "mobile.firstRun.setup")}</T>
          <Button label={t(hasAgent ? "firstRun.continue" : "firstRun.enter")} onPress={hasAgent ? () => setAsk(true) : onClose} />
        </>
      ) : (
        <>
          <Field label={t("firstRun.askName")} placeholder={t("firstRun.askPlaceholder")} value={draft} onChangeText={setDraft} />
          <ExampleChips ids={EXAMPLES} onPick={setDraft} />
          <Button label={t("firstRun.enter")} onPress={() => finish(draft)} />
          <Button label={t("firstRun.back")} variant="ghost" onPress={() => setAsk(false)} />
        </>
      )}
    </Sheet>
  )
}
