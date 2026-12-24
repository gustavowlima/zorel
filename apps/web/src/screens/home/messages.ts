// Home's own texts: the greeting, the line that says what to do now, and what each general idea gives back.
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    morning: "Good morning, {name}",
    afternoon: "Good afternoon, {name}",
    evening: "Good evening, {name}",
    write: "Write what you need, in your own words.",
    writeTo: "Write what you need, in your own words. {name} answers.",
    writeTeam: "Write what you need, in your own words. The team answers.",
    oneStep: "One step left before you start.",
    summarizeHint: "Attach the file and get the main points",
    summarizeText: "Summarize the attached document: the main points, the decisions and what I need to do.",
    messageHint: "Say who it is for and what you want to tell them",
    messageText: "Write a message to a client about ",
    researchHint: "Say the topic and what you want to find out",
    researchText: "Research this topic: "
  },
  "pt-BR": {
    morning: "Bom dia, {name}",
    afternoon: "Boa tarde, {name}",
    evening: "Boa noite, {name}",
    write: "Escreva o que você precisa, do seu jeito.",
    writeTo: "Escreva o que você precisa, do seu jeito. {name} responde.",
    writeTeam: "Escreva o que você precisa, do seu jeito. O time responde.",
    oneStep: "Falta um passo para começar.",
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
