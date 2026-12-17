// Texts the Agenda needs that are not in the shared catalog yet (spec 036 phase 2).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    month: "Month",
    prevMonth: "Previous month",
    nextMonth: "Next month",
    more: "+{count} more",
    openDay: "Open {day}",
    waitingGoogle: "Finish signing in in your browser…",
    connectFailed: "Couldn't start the Google sign-in.",
    grid: "Calendar",
    dayItems: "{day}: {count} items"
  },
  "pt-BR": {
    month: "Mês",
    prevMonth: "Mês anterior",
    nextMonth: "Próximo mês",
    more: "+{count}",
    openDay: "Abrir {day}",
    waitingGoogle: "Termine o login no seu navegador…",
    connectFailed: "Não deu para iniciar o login do Google.",
    grid: "Calendário",
    dayItems: "{day}: {count} itens"
  }
})
