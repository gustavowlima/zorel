import { agentDraftFailure } from "@zorel/client"
import { locale } from "@zorel/i18n"
import { defineMessages } from "./messages"

const messages = defineMessages({
  en: {
    reset: "Usage becomes available again at {time}.",
    "limit": "This model’s account reached its usage limit. Wait for it to reset or choose another model.",
    "rate_limit": "The provider received too many requests. Wait a moment and try again.",
    "billing": "The provider reported insufficient credits or a billing issue. Check the provider account or choose another model.",
    "unavailable": "This model is temporarily unavailable. Choose another model or try again later.",
    "auth": "The provider couldn’t authenticate the account. Reconnect it in Settings or choose another model.",
    "network": "The server couldn’t connect to the model provider. Try again.",
    "timeout": "The model took too long to respond. Try again or choose another model.",
  },
  "pt-BR": {
    reset: "Previsão de renovação do limite: {time}.",
    "limit": "A conta deste modelo atingiu o limite de uso. Aguarde a renovação ou escolha outro modelo.",
    "rate_limit": "O provedor recebeu muitas solicitações. Aguarde um momento e tente de novo.",
    "billing": "O provedor informou falta de créditos ou um problema de cobrança. Confira a conta ou escolha outro modelo.",
    "unavailable": "Este modelo está indisponível no momento. Escolha outro modelo ou tente mais tarde.",
    "auth": "O provedor não conseguiu autenticar a conta. Reconecte-a em Ajustes ou escolha outro modelo.",
    "network": "O servidor não conseguiu se conectar ao provedor do modelo. Tente de novo.",
    "timeout": "O modelo demorou demais para responder. Tente de novo ou escolha outro modelo.",
  }
})

type Reason = Exclude<Parameters<typeof messages>[0], "reset">

export function modelFailureMessage(reason: Reason, until?: number | null): string {
  const hint = until != null && until > Date.now()
    ? ` ${messages("reset", { time: new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(until) })}`
    : ""
  return messages(reason) + hint
}

const draftMessages = defineMessages({
  en: {
    invalid_request: "Choose a valid model in Settings and try again.",
    invalid_response: "The model returned an unusable suggestion. Try a shorter request or choose another model.",
    provider_error: "The model provider couldn’t complete the request. Try again or choose another model."
  },
  "pt-BR": {
    invalid_request: "Escolha um modelo válido em Ajustes e tente de novo.",
    invalid_response: "A sugestão retornada pelo modelo não pôde ser usada. Tente um pedido mais curto ou escolha outro modelo.",
    provider_error: "O provedor do modelo não conseguiu concluir o pedido. Tente de novo ou escolha outro modelo."
  }
})

export function draftFailureMessage(error: unknown, fallback: string): string {
  const failure = agentDraftFailure(error)
  const reason = failure?.reason
  if (!reason) return fallback
  if (reason === "invalid_request" || reason === "invalid_response" || reason === "provider_error") return draftMessages(reason)
  return modelFailureMessage(reason, failure.until)
}
