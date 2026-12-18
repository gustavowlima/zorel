// Texts the chat screen needs that the shared catalog does not carry yet (spec 036 phase 2). Portuguese from the GPUI
// app's locales (`apps/desktop/locales/pt-BR.json`); the find bar's texts are new to this screen.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    stopSame: "An agent kept giving the same answer, so the conversation stopped here.",
    stopTime: "The agents worked for two hours without you, so the conversation stopped here.",
    stopMentions: "Only the first 3 named were called: {to} wasn't.",
    findPlaceholder: "Find in this chat",
    findLabel: "Find in this chat",
    findNone: "No message with this text.",
    findCount: "{at} of {total}",
    findPrev: "Previous match",
    findNext: "Next match",
    findClose: "Close the search",
    jumpToLatest: "Jump to the latest message",
    railLabel: "Jump to one of your messages",
    members: "Agents in this chat",
    transcript: "Conversation",
    queueTitle: "Waiting to send",
    slotComposer: "The message box is ported by another part of the migration.",
    slotPanels: "The side panels are ported by another part of the migration.",
    slotTray: "Decisions waiting for you are ported by another part of the migration.",
    chatMissing: "This chat is not here any more.",
    attachment: "Attachment: {name}"
  },
  "pt-BR": {
    stopSame: "Um agente repetiu a mesma resposta, então a conversa parou aqui.",
    stopTime: "Os agentes trabalharam por duas horas sem você, então a conversa parou aqui.",
    stopMentions: "Só os 3 primeiros citados foram chamados: {to} ficou de fora.",
    findPlaceholder: "Buscar nesta conversa",
    findLabel: "Buscar nesta conversa",
    findNone: "Nenhuma mensagem com esse texto.",
    findCount: "{at} de {total}",
    findPrev: "Resultado anterior",
    findNext: "Próximo resultado",
    findClose: "Fechar a busca",
    jumpToLatest: "Ir para a última mensagem",
    railLabel: "Ir para uma das suas mensagens",
    members: "Agentes nesta conversa",
    transcript: "Conversa",
    queueTitle: "Aguardando envio",
    slotComposer: "A caixa de mensagem é portada por outra parte da migração.",
    slotPanels: "Os painéis laterais são portados por outra parte da migração.",
    slotTray: "As decisões que esperam por você são portadas por outra parte da migração.",
    chatMissing: "Este chat não existe mais.",
    attachment: "Anexo: {name}"
  }
})
