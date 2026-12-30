// The first run's texts that are not in the shared catalog.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    helloTitle: "What should I call you?",
    helloLede: "Your first agent is ready in a minute.",
    you: "you",
    aiTitle: "Give {name} an AI",
    aiFound: "I found an AI for {name}",
    connectLede: "Use one you already have. One is enough.",
    noAi: "Without an AI, {name} can't reply yet. You can connect one later, in Settings.",
    readFailed: "Couldn't check this computer. Check again, or go on and connect an AI later.",
    createWithout: "Create {name}, connect later",
    askLede: "Tap an option or write it your way.",
    meetTitle: "Meet {name}",
    meetLede: "It is all chosen already. Change only what you want.",
    look: "Name and colour",
    alone: "On its own",
    asks: "Asks",
    create: "Create {name}",
    creating: "Creating {name}…",
    createFailed: "Couldn't create the agent. Try again.",
    agentName: "Agent's name",
    color: "Colour",
    colorOf: "Colour {n}",
    autonomy: "How much it does on its own"
  },
  "pt-BR": {
    helloTitle: "Como te chamo?",
    helloLede: "Seu primeiro agente fica pronto em um minuto.",
    you: "você",
    aiTitle: "Dê uma IA para {name}",
    aiFound: "Achei uma IA para {name}",
    connectLede: "Use uma que você já tem. Uma basta.",
    noAi: "Sem uma IA, {name} ainda não responde. Dá para conectar depois, em Ajustes.",
    readFailed: "Não deu para verificar este computador. Verifique de novo ou continue e conecte uma IA depois.",
    createWithout: "Criar {name} e conectar depois",
    askLede: "Toque em uma opção ou escreva do seu jeito.",
    meetTitle: "Conheça {name}",
    meetLede: "Já está tudo escolhido. Mude só o que quiser.",
    look: "Nome e cor",
    alone: "Sozinho",
    asks: "Pergunta",
    create: "Criar {name}",
    creating: "Criando {name}…",
    createFailed: "Não deu para criar o agente. Tente de novo.",
    agentName: "Nome do agente",
    color: "Cor",
    colorOf: "Cor {n}",
    autonomy: "Quanto faz sem perguntar"
  }
})
