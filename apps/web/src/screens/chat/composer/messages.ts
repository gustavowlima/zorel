// Texts the composer needs that the shared catalog does not have yet.
import { defineMessages } from "../../../state/messages"

export const m = defineMessages({
  en: { stopFailed: "Couldn't stop the reply.", modelFailed: "Couldn't change the model.", pending: "Waiting for your decision", noReply: "Don't reply to this message", model: "Model", contextUsed: "Context used", queueFailed: "The queued message wasn't sent. Press Send now to try again, edit it or remove it." },
  "pt-BR": { stopFailed: "Não foi possível parar a resposta.", modelFailed: "Não foi possível trocar o modelo.", pending: "Aguardando sua decisão", noReply: "Não responder a esta mensagem", model: "Modelo", contextUsed: "Contexto usado", queueFailed: "A mensagem da fila não foi enviada. Use Enviar agora para tentar de novo, edite ou remova." }
})
