// Texts of the inline data table block in a document (specs/044-artifacts/data-tables.md "Inline in docs"). The table's own
// words (columns, "New record", search) are the table editor's.
import { defineMessages } from "../../../../state/messages"

export const m = defineMessages({
  en: {
    suffix: "sheet",
    loading: "Loading the sheet",
    titleLabel: "Sheet name",
    titleEmpty: "A name is needed",
    openPage: "Open as page",
    more: "Sheet actions",
    copyLink: "Copy link",
    copied: "Link copied",
    duplicate: "Duplicate sheet",
    duplicateSuffix: "copy",
    remove: "Delete sheet",
    unlink: "Remove from this document",
    removeTitle: "Delete this sheet?",
    removeBody: "The sheet goes to the trash. Other documents that show it will say it was deleted.",
    unlinkTitle: "Remove this sheet from the document?",
    unlinkBody: "The sheet stays where it is; only this block goes.",
    cancel: "Cancel",
    actionFailed: "That didn't work: {reason}",
    block: "Sheet {title}"
  },
  "pt-BR": {
    suffix: "planilha",
    loading: "Carregando a planilha",
    titleLabel: "Nome da planilha",
    titleEmpty: "É preciso um nome",
    openPage: "Abrir como página",
    more: "Ações da planilha",
    copyLink: "Copiar link",
    copied: "Link copiado",
    duplicate: "Duplicar planilha",
    duplicateSuffix: "cópia",
    remove: "Excluir planilha",
    unlink: "Remover deste documento",
    removeTitle: "Excluir esta planilha?",
    removeBody: "A planilha vai para a lixeira. Outros documentos que a mostram vão avisar que foi excluída.",
    unlinkTitle: "Remover esta planilha do documento?",
    unlinkBody: "A planilha continua onde está; só este bloco sai.",
    cancel: "Cancelar",
    actionFailed: "Não funcionou: {reason}",
    block: "Planilha {title}"
  }
})
