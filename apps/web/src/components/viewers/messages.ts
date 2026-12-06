// Texts of the viewers that are not in the shared catalog (spec 043 §6).
import { defineMessages } from "../../state/messages"

export const m = defineMessages({
  en: {
    cantShow: "Can't show this here",
    tooLarge: "This file is too large to show here",
    openInApp: "Open in app",
    view: "View",
    rendered: "Rendered",
    raw: "Source",
    table: "Table",
    sheetTabs: "Sheets",
    emptySheet: "This sheet is empty",
    truncated: "Showing the first {rows} rows",
    truncatedCols: "Showing the first {cols} columns",
    truncatedTabs: "Showing the first {tabs} sheets",
    grid: "Spreadsheet {name}"
  },
  "pt-BR": {
    cantShow: "Não dá para mostrar isto aqui",
    tooLarge: "Este arquivo é grande demais para mostrar aqui",
    openInApp: "Abrir no app",
    view: "Visualização",
    rendered: "Formatado",
    raw: "Código",
    table: "Tabela",
    sheetTabs: "Planilhas",
    emptySheet: "Esta planilha está vazia",
    truncated: "Mostrando as primeiras {rows} linhas",
    truncatedCols: "Mostrando as primeiras {cols} colunas",
    truncatedTabs: "Mostrando as primeiras {tabs} planilhas",
    grid: "Planilha {name}"
  }
})
