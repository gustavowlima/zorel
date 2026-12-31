// Words of the phone's Artifacts screens, kept here until the shared catalog takes them (as the web's feature messages).
import { locale } from "@zorel/i18n"

const catalog = {
  en: {
    title: "Artifacts", menuLine: "Documents, sheets and boards", empty: "No artifacts yet", emptyHint: "Documents, sheets, boards and files made by you or your agents show here.",
    today: "Today", week: "Last 7 days", older: "Older", loading: "Loading", failed: "Couldn't read your artifacts", retry: "Try again",
    viewOnly: "View only", onComputer: "Open this one on your computer.", linkTitle: "Open this link?", linkOpen: "Open link", unreadable: "Couldn't read this artifact", emptySheet: "This sheet is empty.", emptyBoard: "This board is empty.", firstRows: "Showing the first {rows} rows", back: "Artifacts",
    "kind.document": "Document", "kind.sheet": "Sheet", "kind.board": "Board", "kind.image": "Image", "kind.pdf": "PDF", "kind.html": "Page", "kind.diagram": "Diagram", "kind.file": "File"
  },
  "pt-BR": {
    title: "Artefatos", menuLine: "Documentos, planilhas e quadros", empty: "Nenhum artefato ainda", emptyHint: "Documentos, planilhas, quadros e arquivos feitos por você ou seus agentes aparecem aqui.",
    today: "Hoje", week: "Últimos 7 dias", older: "Mais antigos", loading: "Carregando", failed: "Não foi possível ler seus artefatos", retry: "Tentar de novo",
    viewOnly: "Somente leitura", onComputer: "Abra este no computador.", linkTitle: "Abrir este link?", linkOpen: "Abrir link", unreadable: "Não foi possível ler este artefato", emptySheet: "Esta planilha está vazia.", emptyBoard: "Este quadro está vazio.", firstRows: "Mostrando as primeiras {rows} linhas", back: "Artefatos",
    "kind.document": "Documento", "kind.sheet": "Planilha", "kind.board": "Quadro", "kind.image": "Imagem", "kind.pdf": "PDF", "kind.html": "Página", "kind.diagram": "Diagrama", "kind.file": "Arquivo"
  }
} as const

export type ArtifactMessage = keyof (typeof catalog)["en"]
export const m = (key: ArtifactMessage): string => catalog[locale()][key]
