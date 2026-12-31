import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    all: "All", waiting: "Approve", unread: "New", filter: "Show", search: "Search conversations", connection: "Connection", everyConnection: "All connections", manage: "Manage connections",
    bring: "Bring a conversation", bringHint: "The others stay only on the phone.", bringLead: "Zorel reads a conversation only after you give it to an agent, and only from then on.",
    noneTitle: "No conversations here yet", noneHint: "Choose who an agent should answer. The rest of your WhatsApp stays on the phone.", noMatch: "Nothing found",
    noNumberTitle: "Answer your customers from here", noNumberHint: "Link a WhatsApp number and choose which conversations your agents answer.", connect: "Link a number",
    pickTitle: "Pick a conversation", you: "You", onPhone: "on the phone", youApproved: "you approved", hidden: "Hidden number", privateTo: "Only you and {agent}",
    asks: "{agent} asks before sending", alone: "{agent} answers without asking", yours: "You are answering until {time}", takeOver: "Take over", handBack: "Give back to {agent}",
    paused: "{agent} is stopped here until {time}", handBackNow: "Give back now", working: "{agent} is on it", to: "To {name}", destination: "Who you are writing to",
    writeTo: "Write to {name} on WhatsApp", guide: "Guide {agent} on this conversation", guideChange: "Tell {agent} what to change", offline: "{number} is not connected to WhatsApp.", openNumbers: "See the number", offlineWhy: "WhatsApp isn't connected",
    failed: "Didn't go", unconfirmed: "WhatsApp didn't confirm it: check on the phone", sending: "Sending", sent: "Sent", delivered: "Delivered", read: "Read",
    empty: "Messages show here from now on.", details: "Details", who: "Who answers", agent: "Agent", aloneTitle: "Answers without asking",
    aloneHint: "Only to who already wrote. If it uses anything from outside this conversation, it asks.", agentChat: "See the agent's work", remove: "Take it out of Zorel",
    removeTitle: "Take {name} out of Zorel?", removeBody: "The agent stops answering, and the messages kept here are erased. On the phone nothing changes.", removeAction: "Take out",
    person: "Person", personSearch: "Name or number", personNone: "Nobody with that name in this phone's contacts.", give: "Give to the agent", contactsFailed: "The phone's contacts couldn't be read. Only who already wrote is listed.",
    couldnt: "It didn't work. Try again.", back: "Conversations", more: "And {count} more: search by name.",
    image: "Photo", video: "Video", voice: "Voice message", audio: "Audio", document: "File", sticker: "Sticker", location: "Location", contact: "Contact", poll: "Poll", onThePhone: "open it on the phone"
  },
  "pt-BR": {
    all: "Todas", waiting: "Aprovar", unread: "Novas", filter: "Mostrar", search: "Buscar conversas", connection: "Conexão", everyConnection: "Todas as conexões", manage: "Gerenciar conexões",
    bring: "Trazer uma conversa", bringHint: "As outras ficam só no celular.", bringLead: "O Zorel só lê uma conversa depois que você a entrega a um agente, e só dali em diante.",
    noneTitle: "Nenhuma conversa aqui ainda", noneHint: "Escolha quem um agente deve atender. O resto do seu WhatsApp continua só no celular.", noMatch: "Nada encontrado",
    noNumberTitle: "Atenda seus contatos por aqui", noNumberHint: "Conecte um número do WhatsApp e escolha quais conversas seus agentes atendem.", connect: "Conectar número",
    pickTitle: "Escolha uma conversa", you: "Você", onPhone: "pelo celular", youApproved: "você aprovou", hidden: "Número oculto", privateTo: "Só você e {agent}",
    asks: "{agent} pergunta antes de enviar", alone: "{agent} responde sem perguntar", yours: "Você está atendendo até {time}", takeOver: "Assumir", handBack: "Devolver para {agent}",
    paused: "{agent} parou aqui até {time}", handBackNow: "Devolver agora", working: "{agent} está cuidando disso", to: "Para {name}", destination: "Para quem você está escrevendo",
    writeTo: "Escreva para {name} pelo WhatsApp", guide: "Oriente {agent} sobre esta conversa", guideChange: "Diga a {agent} o que mudar", offline: "{number} não está conectado ao WhatsApp.", openNumbers: "Ver o número", offlineWhy: "O WhatsApp não está conectado",
    failed: "Não foi enviada", unconfirmed: "O WhatsApp não confirmou: confira no celular", sending: "Enviando", sent: "Enviada", delivered: "Entregue", read: "Lida",
    empty: "As mensagens aparecem aqui a partir de agora.", details: "Detalhes", who: "Quem responde", agent: "Agente", aloneTitle: "Responde sem perguntar",
    aloneHint: "Só para quem já escreveu. Se usar algo de fora desta conversa, pergunta.", agentChat: "Ver o trabalho do agente", remove: "Tirar do Zorel",
    removeTitle: "Tirar {name} do Zorel?", removeBody: "O agente para de responder e as mensagens guardadas aqui são apagadas. No celular nada muda.", removeAction: "Tirar",
    person: "Pessoa", personSearch: "Nome ou número", personNone: "Ninguém com esse nome nos contatos deste celular.", give: "Entregar ao agente", contactsFailed: "Não deu para ler os contatos do celular. Aparece só quem já escreveu.",
    couldnt: "Não deu certo. Tente de novo.", back: "Conversas", more: "E mais {count}: busque pelo nome.",
    image: "Foto", video: "Vídeo", voice: "Mensagem de voz", audio: "Áudio", document: "Arquivo", sticker: "Figurinha", location: "Localização", contact: "Contato", poll: "Enquete", onThePhone: "abra no celular"
  }
})
