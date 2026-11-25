// The sheet "Decide or control" (design spec M4–M6 §0.3, component ConfirmAct): the verb as title, what happens in one
// sentence, an optional preview (Git's files), then "{Verb} with Face ID" and Cancel. Confirming asks the phone's lock,
// then runs the action signed (signed.ts): one confirmation, one action. Errors stay in the sheet, which stays open:
// the lock failed, the phone's clock, no permission, offline. Offline, the button is off ("Needs a connection").
import { t } from "@zorel/i18n"
import { type ReactNode, useEffect, useState } from "react"
import { View } from "react-native"
import { confirmIdentity, type Unlock, unlockKind } from "./biometric.ts"
import { useLink } from "./link.tsx"
import { type Confirmation, type ConfirmProblem, problemOf, signedAction } from "./signed.ts"
import { space } from "./theme.ts"
import { Button } from "./ui-buttons.tsx"
import { Notice, Sheet } from "./ui-feedback.tsx"
import { T } from "./ui-text.tsx"

// The button names the phone's lock ("Take over with Face ID").
export const withLock = (verb: string, unlock: Unlock | undefined) => (unlock && unlock !== "none" ? t(`mobile.pending.with.${unlock}`, { action: verb }) : verb)

type Props = {
  open: boolean
  title: string // "Take over the browser?"
  consequence: string // what happens, after "If you confirm: "
  verb: string // the button's verb ("Take over")
  preview?: ReactNode
  ready?: boolean // false: something in the preview is still missing (a commit's message)
  onConfirm: (c: Confirmation) => Promise<void> // runs after the lock, with this action's right to sign
  onClose: () => void
  onCancelled?: () => void // the lock said no (the browser keeps watching)
}

export function ConfirmAct({ open, title, consequence, verb, preview, ready = true, onConfirm, onClose, onCancelled }: Props) {
  const { state, report } = useLink()
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<ConfirmProblem | undefined>(undefined)
  const [unlock, setUnlock] = useState<Unlock | undefined>(undefined)
  const offline = state !== "live"

  useEffect(() => {
    if (!open) return
    setProblem(undefined)
    unlockKind().then(setUnlock, () => setUnlock("none"))
  }, [open])

  const confirm = async () => {
    setBusy(true)
    setProblem(undefined)
    const ok = await confirmIdentity(title, t("mobile.cancel")).catch(() => "failed" as const)
    if (ok !== "ok") {
      setBusy(false)
      setProblem(ok === "none" ? "noLock" : "lockFailed")
      if (ok === "failed") onCancelled?.()
      return
    }
    try {
      await signedAction(onConfirm)
      setBusy(false)
      onClose()
    } catch (e) {
      report(e)
      setBusy(false)
      setProblem(problemOf(e))
    }
  }

  return (
    <Sheet open={open} onClose={busy ? () => {} : onClose} title={title} closeLabel={t("mobile.cancel")}>
      <T kind="body" tone="secondary">
        {t("mobile.confirm.ifConfirm", { consequence })}
      </T>
      {preview}
      {problem && <Notice tone="danger" text={t(`mobile.confirm.${problem}`)} />}
      <View style={{ gap: space.s }}>
        <Button
          label={offline ? t("mobile.confirm.needsConnection") : problem === "offline" ? t("mobile.connect.retry") : withLock(verb, unlock)}
          busy={busy}
          disabled={offline || !ready}
          onPress={() => void confirm()}
        />
        <Button variant="link" label={t("mobile.cancel")} disabled={busy} onPress={onClose} />
      </View>
    </Sheet>
  )
}
