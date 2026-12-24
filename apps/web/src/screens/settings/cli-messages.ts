// Texts of an agent CLI's install under way, outside the shared catalog.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    starting: "Getting ready…",
    downloading: "Downloading from the official source. You can leave this page.",
    finishing: "Checking and putting it in place. This can take a minute.",
    progress: "Download of {name}",
    done: "Version {version} is installed."
  },
  "pt-BR": {
    starting: "Preparando…",
    downloading: "Baixando da fonte oficial. Você pode sair desta página.",
    finishing: "Conferindo e instalando. Pode levar um minuto.",
    progress: "Download de {name}",
    done: "Versão {version} instalada."
  }
})
