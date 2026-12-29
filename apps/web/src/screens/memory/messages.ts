// Texts of the memory screens that are not in the shared catalog yet (spec 036 phase 2).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    failed: "Couldn't do that. Try again.",
    teachFailed: "Zorel couldn't save this now. Your words are still here: try again in a moment, or restart Zorel if it keeps happening.",
    teachRefused: "Nothing was saved: the project or agent this is about no longer exists. Pick another owner.",
    teachTaken: "These exact words are already kept here as something else, such as a skill. Say it another way.",
    move: "Move…",
    seeFacts: "See the facts",
    linkUrl: "Link address",
    taskDone: "Done",
    toolbar: "Format the page",
    receiptLabel: "Last change",
    example: "I prefer reports in Portuguese",
    useExample: "Use example: “{example}”",
    savedTo: "Saved to: {owner}. Nothing is kept until you confirm."
  },
  "pt-BR": {
    failed: "Não foi possível. Tente de novo.",
    teachFailed: "O Zorel não conseguiu salvar agora. Seu texto continua aqui: tente de novo em instantes ou reinicie o Zorel se continuar.",
    teachRefused: "Nada foi salvo: o projeto ou agente deste texto não existe mais. Escolha outro dono.",
    teachTaken: "Estas palavras exatas já estão guardadas aqui de outra forma, como uma habilidade. Diga de outro jeito.",
    move: "Mover…",
    seeFacts: "Ver os fatos",
    linkUrl: "Endereço do link",
    taskDone: "Feito",
    toolbar: "Formatar a página",
    receiptLabel: "Última alteração",
    example: "Prefiro relatórios em português",
    useExample: "Usar exemplo: “{example}”",
    savedTo: "Será guardado em: {owner}. Nada é guardado sem você confirmar."
  }
})
