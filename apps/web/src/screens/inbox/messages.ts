// The diary's lines in the inbox (spec 059): who stopped, why, and what comes next.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    wants: "Wants to {action}",
    needs: "Needs {name} to go on",
    ifYes: "If you approve, {what}.",
    askChange: "Ask for a change",
    whatChange: "What should change?",
    failed: "{agent} couldn’t answer: {why}",
    failedNext: "{agent} couldn’t answer: {why}. Next try: {time}",
    failedYou: "{agent} stopped and needs you: {why}",
    again: "Zorel called {agent} again",
    stopped: "The team stopped and needs you: {why}",
    limit: "the account reached its usage limit",
    rate_limit: "the provider got too many requests",
    billing: "the provider reported a billing problem",
    unavailable: "the model was unavailable",
    auth: "the account needs to sign in again",
    network: "no connection to the provider",
    timeout: "the model took too long",
    error: "the model failed",
    loop: "it kept repeating the same thing",
    reply_limit: "the reply reached the agent’s token limit",
    own_budget: "the agent’s token budget ran out",
    restarted: "Zorel closed in the middle of a step",
    stall: "three rounds with no progress",
    budget: "the conversation reached its limit of turns"
  },
  "pt-BR": {
    wants: "Quer {action}",
    needs: "Precisa do {name} para continuar",
    ifYes: "Se permitir, {what}.",
    askChange: "Pedir mudança",
    whatChange: "O que deve mudar?",
    failed: "{agent} não conseguiu responder: {why}",
    failedNext: "{agent} não conseguiu responder: {why}. Nova tentativa: {time}",
    failedYou: "{agent} parou e precisa de você: {why}",
    again: "O Zorel chamou {agent} de novo",
    stopped: "O time parou e precisa de você: {why}",
    limit: "a conta atingiu o limite de uso",
    rate_limit: "o provedor recebeu pedidos demais",
    billing: "o provedor informou um problema de cobrança",
    unavailable: "o modelo estava indisponível",
    auth: "a conta precisa entrar de novo",
    network: "sem conexão com o provedor",
    timeout: "o modelo demorou demais",
    error: "o modelo falhou",
    loop: "repetia sempre a mesma coisa",
    reply_limit: "a resposta atingiu o limite de tokens do agente",
    own_budget: "o orçamento de tokens do agente acabou",
    restarted: "o Zorel fechou no meio de um passo",
    stall: "três rodadas sem avanço",
    budget: "a conversa atingiu o limite de passos"
  }
})

const WHY = ["limit", "rate_limit", "billing", "unavailable", "auth", "network", "timeout", "error", "loop", "reply_limit", "own_budget", "restarted", "stall", "budget"] as const

/** The reason in words; one a newer engine sends reads as a failure of the model. */
export const why = (reason: string) => m(WHY.find((w) => w === reason) ?? "error")
