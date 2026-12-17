// The first run's texts that are not in the shared catalog.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    helloLede: "Your first agent in a minute. What should I call you?",
    connectLede: "Agents use the subscription you already have.",
    noAi: "Without an AI your agent can't reply yet. You can connect one later, in Settings.",
    readFailed: "Couldn't check this computer. Check again, or go on and connect an AI later.",
    connectLater: "Connect later",
    askLede: "Write it your way, or start from one of these.",
    meetTitle: "This is your agent",
    create: "Create {name}",
    creating: "Creating {name}…",
    createFailed: "Couldn't create the agent. Try again.",
    agentName: "Agent's name",
    color: "Colour",
    colorOf: "Colour {n}",
    autonomy: "How much it does on its own"
  },
  "pt-BR": {
    helloLede: "Seu primeiro agente em um minuto. Como te chamo?",
    connectLede: "Os agentes usam a assinatura que você já tem.",
    noAi: "Sem uma IA, seu agente ainda não responde. Dá para conectar depois, em Ajustes.",
    readFailed: "Não deu para verificar este computador. Verifique de novo ou continue e conecte uma IA depois.",
    connectLater: "Conectar depois",
    askLede: "Escreva do seu jeito ou comece por um destes.",
    meetTitle: "Este é o seu agente",
    create: "Criar {name}",
    creating: "Criando {name}…",
    createFailed: "Não deu para criar o agente. Tente de novo.",
    agentName: "Nome do agente",
    color: "Cor",
    colorOf: "Cor {n}",
    autonomy: "Quanto faz sem perguntar"
  }
})
