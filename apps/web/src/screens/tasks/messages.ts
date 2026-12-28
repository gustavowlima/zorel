// Texts the Tasks screen needs that are not in the shared catalog yet (spec 036 phase 2).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    created: "created {time}",
    closedAt: "completed {time}",
    now: "Now",
    result: "Result",
    subtasks: "Subtasks",
    doneWhen: "Done when",
    noProof: "No proof yet",
    proven: "{done} of {total} proven",
    resize: "Resize the task",
    planned: "Not started yet. Once it starts, its work shows here.",
    elsewhere: "The work on this task is in the chat it came from.",
    reopen: "Reopen",
    openChat: "Open chat",
    menuLabel: "Task actions",
    deleteTitle: "Delete this task?",
    deleteBody: "“{title}” leaves the list, with any tasks it handed to other agents. Work in progress stops. The conversations stay.",
    updateFailed: "Couldn't update the task.",
    filters: "Filters",
    tasksList: "{name} tasks",
    boardHint: "Open statuses update automatically. Drag a task to Done to close it, or out of Done to reopen it.",
    dragHandle: "Drag to Done to close the task.",
    reopenHint: "Drag to any open column to reopen the task."
  },
  "pt-BR": {
    created: "criada {time}",
    closedAt: "concluída {time}",
    now: "Agora",
    result: "Resultado",
    subtasks: "Subtarefas",
    doneWhen: "Pronto quando",
    noProof: "Ainda sem comprovação",
    proven: "{done} de {total} comprovados",
    resize: "Redimensionar a tarefa",
    planned: "Ainda não começou. Ao iniciar, o trabalho aparece aqui.",
    elsewhere: "O trabalho desta tarefa está na conversa de origem.",
    reopen: "Reabrir",
    openChat: "Abrir conversa",
    menuLabel: "Ações da tarefa",
    deleteTitle: "Excluir esta tarefa?",
    deleteBody: "“{title}” sai da lista, junto com as tarefas que ela passou a outros agentes. O trabalho em andamento para. As conversas ficam.",
    updateFailed: "Não deu para atualizar a tarefa.",
    filters: "Filtros",
    tasksList: "Tarefas: {name}",
    boardHint: "Os estados das tarefas abertas mudam automaticamente. Arraste uma tarefa para Concluídas para fechar ou tire-a de lá para reabrir.",
    dragHandle: "Arraste para Concluídas para fechar a tarefa.",
    reopenHint: "Arraste para uma coluna de tarefas abertas para reabrir."
  }
})
