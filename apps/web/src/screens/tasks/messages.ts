// Texts the Tasks screen needs that are not in the shared catalog yet (spec 036 phase 2).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    reopen: "Reopen",
    updateFailed: "Couldn't update the task.",
    filters: "Filters",
    tasksList: "{name} tasks",
    boardHint: "Open statuses update automatically. Drag a task to Done to close it, or out of Done to reopen it.",
    dragHandle: "Drag to Done to close the task.",
    reopenHint: "Drag to any open column to reopen the task."
  },
  "pt-BR": {
    reopen: "Reabrir",
    updateFailed: "Não deu para atualizar a tarefa.",
    filters: "Filtros",
    tasksList: "Tarefas: {name}",
    boardHint: "Os estados das tarefas abertas mudam automaticamente. Arraste uma tarefa para Concluídas para fechar ou tire-a de lá para reabrir.",
    dragHandle: "Arraste para Concluídas para fechar a tarefa.",
    reopenHint: "Arraste para uma coluna de tarefas abertas para reabrir."
  }
})
