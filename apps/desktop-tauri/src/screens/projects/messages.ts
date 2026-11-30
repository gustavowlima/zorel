// Texts this screen needs that the shared catalog writes in another syntax: `project.addFull` there uses `%{max}`.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: { addFull: "A project holds at most {max} added agents. Remove one to add another.", projectsSub: "Each project has its chats, its folder and its team." },
  "pt-BR": { addFull: "Um projeto tem no máximo {max} agentes adicionados. Tire um para adicionar outro.", projectsSub: "Cada projeto tem suas conversas, sua pasta e sua equipe." }
})
