// Texts of the side panel that are not in the shared catalog.
import { defineMessages } from "../../../state/messages"

export const m = defineMessages({
  en: {
    steps: "Steps",
    results: "Results",
    changes: "Changes",
    stepsReady: "{ready} of {total} steps ready",
    noSteps: "When the team splits a request into steps, they show up here.",
    noResults: "What the team makes in this chat shows up here.",
    fileChanges: "File changes"
  },
  "pt-BR": {
    steps: "Passos",
    results: "Resultados",
    changes: "Alterações",
    stepsReady: "{ready} de {total} passos prontos",
    noSteps: "Quando o time dividir um pedido em passos, eles aparecem aqui.",
    noResults: "O que o time fizer nesta conversa aparece aqui.",
    fileChanges: "Alterações nos arquivos"
  }
})
