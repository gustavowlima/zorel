// Texts of the inline data table block in a document (specs/044-artifacts/data-tables.md "Inline in docs"). The table's own
// words (columns, "New record", search) are the table editor's.
import { defineMessages } from "../../../../state/messages"

export const m = defineMessages({
  en: {
    suffix: "table",
    loading: "Loading the table",
    titleLabel: "Table name",
    titleEmpty: "A name is needed",
    openPage: "Open as page",
    more: "Table actions",
    copyLink: "Copy link",
    copied: "Link copied",
    duplicate: "Duplicate table",
    duplicateSuffix: "copy",
    remove: "Delete table",
    unlink: "Remove from this document",
    removeTitle: "Delete this table?",
    removeBody: "The table and its records go to the trash. Other documents that show it will say it was deleted.",
    unlinkTitle: "Remove this table from the document?",
    unlinkBody: "The table stays where it is; only this block goes.",
    cancel: "Cancel",
    actionFailed: "That didn't work: {reason}",
    block: "Data table {title}"
  },
  "pt-BR": {
    suffix: "tabela",
    loading: "Carregando a tabela",
    titleLabel: "Nome da tabela",
    titleEmpty: "É preciso um nome",
    openPage: "Abrir como página",
    more: "Ações da tabela",
    copyLink: "Copiar link",
    copied: "Link copiado",
    duplicate: "Duplicar tabela",
    duplicateSuffix: "cópia",
    remove: "Excluir tabela",
    unlink: "Remover deste documento",
    removeTitle: "Excluir esta tabela?",
    removeBody: "A tabela e os registros vão para a lixeira. Outros documentos que a mostram vão avisar que foi excluída.",
    unlinkTitle: "Remover esta tabela do documento?",
    unlinkBody: "A tabela continua onde está; só este bloco sai.",
    cancel: "Cancelar",
    actionFailed: "Não funcionou: {reason}",
    block: "Tabela de dados {title}"
  }
})
