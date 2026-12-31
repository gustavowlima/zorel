// The find bar's words, shared by the document and the sheet.
import { defineMessages } from "../../../state/messages"

export const m = defineMessages({
  en: {
    options: "Find options",
    label: "Find in this artifact",
    placeholder: "Find",
    count: "{at} of {total}",
    none: "No results",
    prev: "Previous match",
    next: "Next match",
    close: "Close the search",
    matchCase: "Match case",
    replaceToggle: "Show replace",
    replaceLabel: "Replace with",
    replacePlaceholder: "Replace with",
    replaceOne: "Replace",
    replaceAll: "Replace all"
  },
  "pt-BR": {
    options: "Opções da busca",
    label: "Buscar neste artefato",
    placeholder: "Buscar",
    count: "{at} de {total}",
    none: "Nenhum resultado",
    prev: "Resultado anterior",
    next: "Próximo resultado",
    close: "Fechar a busca",
    matchCase: "Diferenciar maiúsculas",
    replaceToggle: "Mostrar substituir",
    replaceLabel: "Substituir por",
    replacePlaceholder: "Substituir por",
    replaceOne: "Substituir",
    replaceAll: "Substituir tudo"
  }
})
