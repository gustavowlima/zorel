// Texts the Tasks screen needs that are not in the shared catalog yet (spec 036 phase 2).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    reopen: "Reopen",
    updateFailed: "Couldn't update the task.",
    filters: "Filters",
    tasksList: "{name} tasks",
    dragHandle: "Drag to Done to close it"
  },
  "pt-BR": {
    reopen: "Reabrir",
    updateFailed: "Não deu para atualizar a tarefa.",
    filters: "Filtros",
    tasksList: "Tarefas: {name}",
    dragHandle: "Arraste para Concluídas para fechar"
  }
})
