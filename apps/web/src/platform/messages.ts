// The reason shown where a control needs the desktop app (the web build cannot do it).
import { defineMessages } from "../state/messages"

export const platformText = defineMessages({
  en: { needsDevice: "Pairing needs the desktop app: a browser holds no device key." },
  "pt-BR": { needsDevice: "O pareamento precisa do aplicativo para computador: o navegador não tem chave de dispositivo." }
})
