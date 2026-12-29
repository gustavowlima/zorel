// Texts of the Conversa panel (spec 044, plan 3.6).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    panel: "Conversation about “{title}”",
    pick: "Choose a conversation",
    pickNone: "Choose a conversation",
    origin: "Source conversation",
    otherChats: "Other conversations",
    backToOrigin: "Back to the source conversation",
    newChat: "New conversation about this artifact",
    newFailed: "Couldn't start the conversation",
    draftPlaceholder: "Ask about this artifact",
    sending: "Sending",
    close: "Close the conversation",
    emptyTitle: "No conversation yet",
    emptyHint: "Start one about this artifact, or pick an earlier chat.",
    start: "Start a conversation",
    selection: "Selection",
    clearSelection: "Remove the selection",
    changes: "{count} changes by the agent",
    changesOne: "1 change by the agent",
    undoAll: "Undo all",
    undoFailed: "Couldn't undo the changes"
  },
  "pt-BR": {
    panel: "Conversa sobre “{title}”",
    pick: "Escolher conversa",
    pickNone: "Escolher conversa",
    origin: "Conversa de origem",
    otherChats: "Outras conversas",
    backToOrigin: "Voltar à conversa de origem",
    newChat: "Nova conversa sobre este artefato",
    newFailed: "Não foi possível começar a conversa",
    draftPlaceholder: "Pergunte sobre este artefato",
    sending: "Enviando",
    close: "Fechar a conversa",
    emptyTitle: "Nenhuma conversa ainda",
    emptyHint: "Comece uma sobre este artefato ou escolha um chat anterior.",
    start: "Começar uma conversa",
    selection: "Seleção",
    clearSelection: "Remover a seleção",
    changes: "{count} mudanças do agente",
    changesOne: "1 mudança do agente",
    undoAll: "Desfazer tudo",
    undoFailed: "Não foi possível desfazer as mudanças"
  }
})
