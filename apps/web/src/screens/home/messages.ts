// Home's own texts: the greeting, the rows that wait, the right column and what each general idea gives back.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    morning: "Good morning, {name}.",
    afternoon: "Good afternoon, {name}.",
    evening: "Good evening, {name}.",
    seeInbox: "Open the inbox",
    seeRequest: "See request",
    request: "request",
    question: "question",
    forReview: "to review",
    pauseAll: "Pause all",
    paused: "Agents are paused.",
    freeOne: "{name} is free",
    freeTwo: "{first} and {second} are free",
    freeMore: "{first}, {second} and {count} more are free",
    today: "Today",
    routine: "Routine",
    you: "you",
    running: "working",
    doneAt: "done {time}",
    failedTimes: "failed {count} times",
    times: "{said} · {count} times",
    summarizeHint: "Attach the file and get the main points",
    summarizeText: "Summarize the attached document: the main points, the decisions and what I need to do.",
    messageHint: "Say who it is for and what you want to tell them",
    messageText: "Write a message to a client about ",
    researchHint: "Say the topic and what you want to find out",
    researchText: "Research this topic: "
  },
  "pt-BR": {
    morning: "Bom dia, {name}.",
    afternoon: "Boa tarde, {name}.",
    evening: "Boa noite, {name}.",
    seeInbox: "Ver caixa de entrada",
    seeRequest: "Ver pedido",
    request: "pedido",
    question: "pergunta",
    forReview: "para revisar",
    pauseAll: "Pausar tudo",
    paused: "Os agentes estão pausados.",
    freeOne: "{name} disponível",
    freeTwo: "{first} e {second} disponíveis",
    freeMore: "{first}, {second} e mais {count} disponíveis",
    today: "Hoje",
    routine: "Rotina",
    you: "você",
    running: "trabalhando",
    doneAt: "concluída {time}",
    failedTimes: "falhou {count} vezes",
    times: "{said} · {count} vezes",
    summarizeHint: "Anexe o arquivo e receba os pontos principais",
    summarizeText: "Resuma o documento em anexo: os pontos principais, as decisões e o que preciso fazer.",
    messageHint: "Diga para quem é e o que você quer contar",
    messageText: "Escreva uma mensagem para um cliente sobre ",
    researchHint: "Diga o tema e o que você quer descobrir",
    researchText: "Pesquise este assunto: "
  }
})

/** The greeting for the hour of the day; before 5h it is still the night. */
export const greetingAt = (hour: number) => (hour >= 5 && hour < 12 ? "morning" : hour >= 12 && hour < 18 ? "afternoon" : "evening")
