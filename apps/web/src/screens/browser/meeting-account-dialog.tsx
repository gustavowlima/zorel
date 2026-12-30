import { t } from "@zorel/i18n"
import { Close, ExternalLink } from "@zorel/icons"
import { Dialog, DialogActions, DialogBody, IconButton, buttonStyles, cx } from "@zorel/ui"
import { useState } from "react"
import { defineMessages } from "../../state/messages"
import { BrowserPanel } from "./browser-panel"

export const meetingAccountText = defineMessages({
  en: {
    connected: "Zorel Notes connected to Google.",
    required: "Zorel Notes only joins meetings after you sign it in to Google.",
    authenticate: "Authenticate Zorel Notes",
    reauthenticate: "Sign in again",
    reauthenticateNotes: "Reauthenticate Zorel Notes",
    sessionNeedsSignIn: "Google requires a new sign-in for Zorel Notes.",
    accountInstructions: "Sign in to Google with the dedicated Zorel Notes account, then save the session.",
    saveAccount: "Save session",
    savingAccount: "Saving…",
    signInIncomplete: "Finish signing in to Google before saving.",
    signInClosed: "The login browser closed. Open it again to continue.",
    signInFailed: "Couldn’t open the login browser.",
    desktopUnavailable: "The login browser’s screen didn’t start on the Zorel server. Try again.",
    programsMissing: "The Zorel server is missing {programs} to open the login browser.",
    programsInstall: "The Zorel server is missing {programs} to open the login browser. Run this on it and open this window again: sudo {command}",
    sessionRejected: "Google did not accept the saved session in the meeting bot. Sign in again to retry.",
    sessionSavedUnverified: "Session saved. The bot will check access when joining the meeting.",
    sessionUnavailable: "Couldn’t save the Google session. Close this window and sign in again.",
    browserRejected: "Google blocked sign-in",
    browserRejectedHint: "Google rejected the browser used by Zorel Notes to protect your account.",
    browserHelp: "Google sign-in help",
  },
  "pt-BR": {
    connected: "Zorel Notes conectado ao Google.",
    required: "O Zorel Notes só entra em reuniões depois de autenticado no Google.",
    authenticate: "Autenticar Zorel Notes",
    reauthenticate: "Autenticar novamente",
    reauthenticateNotes: "Reautenticar Zorel Notes",
    sessionNeedsSignIn: "O Google exige um novo login para o Zorel Notes.",
    accountInstructions: "Entre no Google com a conta dedicada ao Zorel Notes e salve a sessão.",
    saveAccount: "Salvar sessão",
    savingAccount: "Salvando…",
    signInIncomplete: "Conclua o login no Google antes de salvar.",
    signInClosed: "O navegador de login foi fechado. Abra novamente para continuar.",
    signInFailed: "Não foi possível abrir o navegador de login.",
    desktopUnavailable: "A tela do navegador de login não iniciou no servidor do Zorel. Tente de novo.",
    programsMissing: "Falta {programs} no servidor do Zorel para abrir o navegador de login.",
    programsInstall: "Falta {programs} no servidor do Zorel para abrir o navegador de login. Rode nele e abra esta janela de novo: sudo {command}",
    sessionRejected: "O Google não aceitou a sessão no navegador do bot. Autentique novamente para tentar outra vez.",
    sessionSavedUnverified: "Sessão salva. O bot vai verificar o acesso ao entrar na reunião.",
    sessionUnavailable: "Não foi possível salvar a sessão do Google. Feche esta janela e autentique novamente.",
    browserRejected: "O Google bloqueou o login",
    browserRejectedHint: "Para proteger sua conta, o Google recusou o navegador interno do Zorel Notes.",
    browserHelp: "Ajuda do Google sobre login",
  }
})

const signInErrors: Record<string, "signInIncomplete" | "sessionUnavailable" | "desktopUnavailable" | "signInClosed" | "sessionRejected"> = {
  sign_in_incomplete: "signInIncomplete",
  sign_in_session_unavailable: "sessionUnavailable",
  sign_in_session_rejected: "sessionRejected",
  desktop_unavailable: "desktopUnavailable",
  closed: "signInClosed"
}

export function MeetingAccountDialog({ onClose, onSaved }: { onClose: () => void; onSaved: (verified: boolean) => void }) {
  const [expanded, setExpanded] = useState(false)
  const [rejected, setRejected] = useState(false)
  if (rejected) return (
    <Dialog title={meetingAccountText("browserRejected")} isOpen onClose={onClose} closeLabel={t("common.close")}>
      <DialogBody role="alert">{meetingAccountText("browserRejectedHint")}</DialogBody>
      <DialogActions>
        <a className={buttonStyles()} href="https://support.google.com/accounts/answer/7675428" target="_blank" rel="noreferrer">
          <ExternalLink size={16} aria-hidden />{meetingAccountText("browserHelp")}
        </a>
      </DialogActions>
    </Dialog>
  )
  return (
    <Dialog title={meetingAccountText("authenticate")} width={expanded ? 1920 : 920} isOpen
      onClose={expanded ? () => setExpanded(false) : onClose}
      className="[&_.zr-modal-fit]:overflow-hidden [&_.zr-modal-fit]:transition-none"
      contentClassName={cx("gap-3 px-4 py-4 sm:px-5",
        expanded ? "h-(--dialog-room)" : "h-[min(42rem,var(--dialog-room))]")}
      header={(title) => (
      <div className="flex items-start justify-between gap-3">
        {title}
        <IconButton icon={Close} label={t("common.close")} onPress={onClose} />
      </div>
    )}>
      <DialogBody>{meetingAccountText("accountInstructions")}</DialogBody>
      <BrowserPanel chatId="" agentName={() => ""} meetingAccount={{
        expanded,
        onExpand: () => setExpanded((current) => !current),
        saveLabel: meetingAccountText("saveAccount"),
        savingLabel: meetingAccountText("savingAccount"),
        errorText: (reason, missing) => missing
          ? meetingAccountText(missing.command ? "programsInstall" : "programsMissing", { programs: missing.programs, command: missing.command ?? "" })
          : meetingAccountText(signInErrors[reason] ?? "signInFailed"),
        onSaved,
        onRejected: () => setRejected(true)
      }} />
    </Dialog>
  )
}
