// What a step is called on screen. Zorel's own tools are saved by their id ("browser_navigate"), and the engines title
// theirs in English: both are said here in the person's language. A title the agent wrote itself stays as it is.
import { defineMessages } from "../../../state/messages"

const TOOLS = {
  browser_navigate: ["Open a page", "Abriu uma página"],
  browser_snapshot: ["Read the page", "Leu a página"],
  browser_click: ["Click", "Clicou"],
  browser_type: ["Type in the page", "Digitou na página"],
  browser_press: ["Press a key", "Apertou uma tecla"],
  browser_wait: ["Wait for the page", "Esperou a página"],
  browser_tabs: ["Browser tabs", "Abas do navegador"],
  browser_back: ["Go back a page", "Voltou uma página"],
  browser_hover: ["Point at the page", "Apontou na página"],
  browser_select: ["Choose an option", "Escolheu uma opção"],
  browser_scroll: ["Scroll the page", "Rolou a página"],
  browser_upload: ["Upload a file", "Enviou um arquivo à página"],
  browser_dialog: ["Answer the page's dialog", "Respondeu ao aviso da página"],
  browser_run: ["Steps in the browser", "Passos no navegador"],
  zorel_artifact_create: ["Create an artifact", "Criou um artefato"],
  zorel_page_write: ["Make a page", "Criou uma página"],
  zorel_artifact_list: ["List the artifacts", "Listou os artefatos"],
  zorel_artifact_read: ["Read an artifact", "Leu um artefato"],
  zorel_artifact_share: ["Change who sees it", "Mudou quem pode ver"],
  zorel_board_add: ["Add to the board", "Adicionou ao quadro"],
  zorel_board_arrange: ["Arrange the board", "Organizou o quadro"],
  zorel_board_connect: ["Connect on the board", "Ligou itens do quadro"],
  zorel_board_delete: ["Remove from the board", "Removeu do quadro"],
  zorel_board_embed: ["Embed in the board", "Incorporou ao quadro"],
  zorel_board_group: ["Group on the board", "Agrupou no quadro"],
  zorel_board_look: ["Look at the board", "Olhou o quadro"],
  zorel_board_read: ["Read the board", "Leu o quadro"],
  zorel_board_update: ["Edit the board", "Editou o quadro"],
  zorel_comment_add: ["Comment", "Comentou"],
  zorel_comment_resolve: ["Resolve a comment", "Resolveu um comentário"],
  zorel_comments_read: ["Read the comments", "Leu os comentários"],
  zorel_doc_edit: ["Edit the document", "Editou o documento"],
  zorel_doc_read: ["Read the document", "Leu o documento"],
  zorel_file_get: ["Get a file", "Pegou um arquivo"],
  zorel_file_send: ["Send a file", "Enviou um arquivo"],
  zorel_find_tools: ["Look for a tool", "Procurou uma ferramenta"],
  zorel_use_tool: ["Use a connected app", "Usou um app conectado"],
  zorel_knowledge_read: ["Read a page of the notes", "Leu uma página das notas"],
  zorel_knowledge_search: ["Search the notes", "Buscou nas notas"],
  zorel_knowledge_write: ["Write in the notes", "Escreveu nas notas"],
  zorel_list_agents: ["List the agents", "Listou os agentes"],
  zorel_read_agent: ["Read an agent", "Leu um agente"],
  zorel_meetings: ["Meetings", "Reuniões"],
  zorel_open_work: ["See the open work", "Viu o que está aberto"],
  zorel_preview: ["Open a preview", "Abriu uma prévia"],
  zorel_propose_skill: ["Propose a skill", "Propôs uma habilidade"],
  zorel_read_skill: ["Read a skill", "Leu uma habilidade"],
  zorel_read_result: ["Read a full result", "Leu um resultado inteiro"],
  zorel_remember: ["Remember", "Guardou na memória"],
  zorel_search_memories: ["Search the memory", "Buscou na memória"],
  zorel_request_access: ["Ask for access", "Pediu acesso"],
  zorel_request_review: ["Ask for a review", "Pediu uma revisão"],
  zorel_routines: ["Routines", "Rotinas"],
  zorel_sheet_read: ["Read the sheet", "Leu a planilha"],
  zorel_sheet_write: ["Edit the sheet", "Editou a planilha"],
  zorel_table_add: ["Add rows", "Adicionou linhas"],
  zorel_table_edit: ["Edit rows", "Editou linhas"],
  zorel_table_read: ["Read the table", "Leu a tabela"],
  zorel_table_remove: ["Remove rows", "Removeu linhas"],
  zorel_table_schema: ["Change the columns", "Mudou as colunas"],
  zorel_ssh_key: ["Trust a server", "Confiou em um servidor"],
  zorel_ssh_run: ["Run on a server", "Executou em um servidor"],
  zorel_start_task: ["Give a task", "Passou uma tarefa"],
  zorel_task: ["Update a task", "Atualizou uma tarefa"],
  zorel_vault_list: ["List the saved logins", "Listou os acessos salvos"],
  zorel_vault_login: ["Sign in", "Entrou com um acesso salvo"],
  zorel_vault_request: ["Ask for a login", "Pediu um acesso"],
  zorel_whatsapp_chats: ["List WhatsApp conversations", "Listou as conversas do WhatsApp"],
  zorel_whatsapp_read: ["Read a WhatsApp conversation", "Leu uma conversa do WhatsApp"],
  zorel_whatsapp_send: ["Send a WhatsApp message", "Enviou uma mensagem no WhatsApp"],
  zorel_wait: ["Look at a running command", "Olhou um comando em andamento"]
} as const

const column = (n: 0 | 1) => Object.fromEntries(Object.entries(TOOLS).map(([id, words]) => [id, words[n]]))
const tool = defineMessages({ en: column(0), "pt-BR": column(1) })
const m = defineMessages({
  en: { command: "Run a command", run: "Run {what}", read: "Read {what}", edit: "Edit {what}", write: "Write {what}", search: "Search for {what}", find: "Find {what}", page: "Read a page", web: "Search the web" },
  "pt-BR": { command: "Executou um comando", run: "Executou {what}", read: "Leu {what}", edit: "Editou {what}", write: "Escreveu {what}", search: "Buscou {what}", find: "Procurou {what}", page: "Leu uma página da web", web: "Pesquisou na web" }
})

const FIXED: Record<string, "command" | "page" | "web"> = { "Run a command": "command", "Read a page": "page", "Search the web": "web" }
const VERBS = { Run: "run", Read: "read", Edit: "edit", Write: "write", "Search for": "search", Find: "find" } as const

/** The first words of a call's arguments (JSON, or a command as it is). */
function firstOf(args: string): string {
  try {
    const value: unknown = JSON.parse(args)
    return typeof value === "object" && value !== null ? String(Object.values(value).find((v) => typeof v === "string" || typeof v === "number") ?? "") : String(value)
  } catch {
    return args.startsWith("{") ? "" : args
  }
}

/** On one line; an id says nothing to a person. */
const oneLine = (text: string) => (/^[\da-f]{8}-[\da-f-]{27}$/i.test(text) ? "" : text.replace(/\s+/g, " ").trim())

/** A step's name, and what it was about (a command, an address, a file), on one line; "" when the name says it all. */
export function stepName({ tool: id, title: given = "", detail = "", args = "" }: { tool: string | null; title?: string | undefined; detail?: string | undefined; args?: string | undefined }): { words: string; about: string } {
  const title = given === id ? "" : given
  if (id && id in TOOLS) return { words: tool(id), about: oneLine(detail || (title.includes(": ") ? title.slice(title.indexOf(": ") + 2) : firstOf(args))) }
  const about = oneLine(detail || firstOf(args))
  // Saved before steps had titles.
  if (!title && about && (id === "read" || id === "edit" || id === "search")) return { words: m(id, { what: about }), about: "" }
  const fixed = FIXED[title] ?? (!title && id === "run" ? "command" : undefined)
  if (fixed) return { words: m(fixed), about }
  // Only the engine's own titles, "<verb> <one word>" of what it ran or read: a sentence is the agent's.
  const [, verb, what] = /^(Run|Read|Edit|Write|Search for|Find) (\S+)$/.exec(title) ?? []
  const words = verb && what && about.includes(what) ? m(VERBS[verb as keyof typeof VERBS], { what }) : title || oneLine((id ?? "").replaceAll("_", " "))
  return { words, about: about === what || words.includes(about) ? "" : about }
}

/** A call's arguments as a person reads them: "url: https://…" a line each; a single one alone; anything else as it is. */
export function readableArgs(args: string): string {
  try {
    const value: unknown = JSON.parse(args)
    if (typeof value !== "object" || value === null || Array.isArray(value)) return args
    const all = Object.entries(value).map(([key, v]) => [key, typeof v === "string" ? v : JSON.stringify(v)] as const)
    return all.length === 1 ? all[0]![1] : all.map(([key, v]) => `${key}: ${v}`).join("\n")
  } catch {
    return args
  }
}
