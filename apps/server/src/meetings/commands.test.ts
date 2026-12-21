import { expect, test } from "bun:test"
import { chatCommand, isOwnerName, spokenCommand } from "./commands"

test("a spoken line asks Zorel when the name is said; what follows is the request", () => {
  expect(spokenCommand("Zorel, manda o relatório pro Lucas até sexta.")).toBe("manda o relatório pro Lucas até sexta.")
  expect(spokenCommand("Ok, Zórel: cria uma tarefa para revisar o contrato")).toBe("cria uma tarefa para revisar o contrato")
  expect(spokenCommand("zorrel agenda uma reunião com a Bia")).toBe("agenda uma reunião com a Bia")
  expect(spokenCommand("vamos publicar amanhã")).toBeNull()
})

test("the name alone asks for the next line", () => {
  expect(spokenCommand("Ei, Zorel.")).toBe("")
})

test("the chat's mention asks Zorel; other messages do not", () => {
  expect(chatCommand("@zorel anota que o Lucas manda o relatório")).toBe("anota que o Lucas manda o relatório")
  expect(chatCommand("lembra de revisar o contrato @Zorel")).toBe("lembra de revisar o contrato")
  expect(chatCommand("@zorel")).toBeNull()
  expect(chatCommand("bom dia a todos")).toBeNull()
})

import { chatLines } from "./commands"

test("the chat panel's text is read as messages: sender and time on one line or on two", () => {
  const panel = ["In-call messages", "Messages can only be seen by people in the call", "Ana 10:43", "bom dia", "Bia", "10:44", "@zorel anota isso", "e aquilo", "Ana 10:45 AM", "ok"].join("\n")
  expect(chatLines(panel)).toEqual([
    { sender: "Ana", text: "bom dia" },
    { sender: "Bia", text: "@zorel anota isso\ne aquilo" },
    { sender: "Ana", text: "ok" }
  ])
})

test("the owner is told apart by a shared name, not by a typed mention", () => {
  expect(isOwnerName("Gustavo Lima", "Gustavo")).toBe(true)
  expect(isOwnerName("Gustavo Lima", "gustavo L.")).toBe(true)
  expect(isOwnerName("Gustavo Lima", "Rui Costa")).toBe(false)
  expect(isOwnerName("Gustavo Lima", "Zorel")).toBe(false)
})

test("the real panel: notes, your own message with only a time, and the box's own text after it", () => {
  const panel = ["Mensagens na chamada", "close", "Permitir que os participantes enviem mensagens", "O chat contínuo está desativado", "As mensagens não ficam salvas para os participantes da reunião quando ela termina.", "14:43", "@zorel, como está minha agenda hoje", "Enviar uma mensagem", "send", "Send message"].join("\n")
  expect(chatLines(panel)).toEqual([{ sender: "", text: "@zorel, como está minha agenda hoje" }])
  expect(chatCommand("@zorel, como está minha agenda hoje")).toBe("como está minha agenda hoje")
})

test("the English panel as Meet really writes it, and a name written together in the e-mail", () => {
  const panel = ["In-call messages", "close", "Close", "chat", "Continuous chat is turned off", "Messages will not be saved for meeting participants when the call ends. You can pin a message to make it visible for people who join later.", "Gustavo Lima", "7:00 PM", "@zorel como está minha agenda amanha?", "send", "Send message"].join("\n")
  expect(chatLines(panel)).toEqual([{ sender: "Gustavo Lima", text: "@zorel como está minha agenda amanha?" }])
  expect(isOwnerName("gustavowlima", "Gustavo Lima")).toBe(true)
  expect(isOwnerName("gustavowlima", "Rui Costa")).toBe(false)
})
