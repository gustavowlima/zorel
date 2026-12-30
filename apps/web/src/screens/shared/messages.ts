// Texts of the page a public link opens. The reader may not have Zorel, so nothing here assumes they know it.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    readOnly: "Read only",
    download: "Download",
    opening: "Opening the shared file",
    passwordTitle: "This link has a password",
    passwordHint: "Ask whoever sent it to you.",
    password: "Password",
    open: "Open",
    wrong: "That password is not right.",
    limited: "Too many tries. Wait a minute and try again.",
    goneTitle: "This link no longer opens",
    goneHint: "It expired, was turned off, or the address is incomplete. Ask for a new one.",
    failedTitle: "Could not open it",
    failedHint: "Check your connection and try again.",
    retry: "Try again"
  },
  "pt-BR": {
    readOnly: "Só leitura",
    download: "Baixar",
    opening: "Abrindo o arquivo compartilhado",
    passwordTitle: "Este link tem senha",
    passwordHint: "Peça a senha a quem enviou o link.",
    password: "Senha",
    open: "Abrir",
    wrong: "Essa senha não está certa.",
    limited: "Muitas tentativas. Espere um minuto e tente de novo.",
    goneTitle: "Este link não abre mais",
    goneHint: "Ele expirou, foi desligado ou o endereço está incompleto. Peça um novo.",
    failedTitle: "Não foi possível abrir",
    failedHint: "Confira a sua conexão e tente de novo.",
    retry: "Tentar de novo"
  }
})
