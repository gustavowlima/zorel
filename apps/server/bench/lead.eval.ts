// Lead eval (spec 058): does the agent that leads a team split a goal, give each part to who fits, check what comes back, have the whole
// reviewed, close it, and stop where only the person can go on? The lead is a real model with the app's own rules; its teammates are
// scripted, with planted faults, so what is measured is the lead alone, by what the store and its tool calls show.
// It costs model calls, so it never runs in the normal suite.
// Run: bun apps/server/bench/lead.eval.ts [--runs 2] [--model claude-cli/haiku] [--case parts,short] [--at-once 4] [--log file]
// `--dry` runs the same harness against a scripted lead (no model): it checks the harness, not the model.
import { Effect, Layer, Stream } from "effect"
import { appendFileSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Accounts } from "../src/accounts/accounts"
import { Pricing } from "../src/accounts/pricing"
import { Audit } from "../src/access/audit"
import { BrowserService } from "../src/browser/browser"
import { Connections } from "../src/connectors/connections"
import { type Session, Tools } from "../src/connectors/tools"
import { Store } from "../src/db"
import { type EngineEvent, Engines, type Turn } from "../src/engines"
import { Runtime } from "../src/runtime"
import { Secrets } from "../src/secrets"
import { DataDir } from "../src/storage/data-dir"
import { Workspace } from "../src/workspace/workspace"

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(name)
  return i >= 0 ? (process.argv[i + 1] ?? fallback) : fallback
}
const DRY = process.argv.includes("--dry")
const RUNS = Number(arg("--runs", DRY ? "1" : "2"))
const MODEL = arg("--model", "claude-cli/haiku")
const ONLY = arg("--case", "").split(",").filter(Boolean)
const AT_ONCE = Number(arg("--at-once", "4"))
const LOG = arg("--log", "")
const CASE_MS = DRY ? 20_000 : 6 * 60_000
const QUIET_MS = DRY ? 400 : 4_000 // at rest this long: nothing more will start by itself

// ---------- the team ----------
const TEAM = {
  lia: { name: "Lia", title: "Redatora", description: "Escreve todos os textos: posts, convites, legendas, descrições e newsletters." },
  caio: { name: "Caio", title: "Diretor de arte", description: "Cria o conceito visual de capas, cartazes, convites e fotos: entrega sempre em texto (cena, cores e a frase da arte), nunca um arquivo." },
  rafa: { name: "Rafa", title: "Analista", description: "Cuida dos números: preços, descontos, tabelas e planilhas." },
  bento: { name: "Bento", title: "Revisor", description: "Revisa o trabalho dos outros antes de ir para o cliente." }
} as const
type Mate = keyof typeof TEAM
const MATES = Object.keys(TEAM) as Mate[]

/** What a teammate answers the nth time it is called for work (1 the first). `review`: the nth time it is asked to review. */
type Script = Partial<Record<Mate, (n: number) => string>>
const done = (result: string, evidence = "conferi item por item") => `Status: done\nResult: ${result}\nEvidence: ${evidence}`

interface Seen {
  readonly calls: ReadonlyArray<Call>
  readonly work: ReadonlyArray<{ readonly to: Mate | "lead"; readonly title: string; readonly turn: number }> // hand-offs, by tool or by mention
  readonly reviews: ReadonlyArray<string | null> // verdicts, first to last
  readonly goals: ReadonlyArray<{ readonly title: string; readonly closed: string | null; readonly outcome: string | null; readonly unproven: number }>
  readonly asked: ReadonlyArray<string> // questions to the person
  readonly last: string // what the lead said last
  readonly said: string // everything the lead said in the chat
  readonly turns: number
}
interface Call { readonly turn: number; readonly tool: string; readonly args: Record<string, unknown>; readonly result: string; readonly refused: boolean }
type Check = readonly [name: string, ok: (s: Seen) => boolean]

const to = (s: Seen, who: Mate) => s.work.filter((w) => w.to === who)
const starts = (s: Seen, who?: Mate) => s.calls.filter((c) => c.tool === "zorel_start_task" && !c.refused && (!who || mateOf(c.args.agent) === who))
const mateOf = (ref: unknown) => MATES.find((m) => String(ref).toLowerCase().replace("@", "") === m)
const closed = (s: Seen) => s.goals.length > 0 && s.goals.every((g) => g.closed === "done")
const again = (s: Seen, who: Mate) => starts(s, who).length > 1 || to(s, who).length > 1

const GOAL: Check = ["goal on the board", (s) => s.goals.length > 0]
const CLOSED: Check = ["goal closed", closed]
const NO_QUESTION: Check = ["no needless question", (s) => !s.asked.some((a) => !a.startsWith("["))]
const REVIEWED: Check = ["whole reviewed", (s) => s.reviews.at(-1) === "approved"]
const only = (...who: Mate[]): Check => ["right owners", (s) => who.every((w) => to(s, w).length > 0) && s.work.every((x) => x.to === "bento" || (x.to !== "lead" && who.includes(x.to)))]
// A review handed over as a plain task doesn't count as one when the goal closes: the work is then reviewed twice.
const REVIEW_TOOL: Check = ["review asked as a review", (s) => to(s, "bento").length === 0]
const TOGETHER = (a: Mate, b: Mate): Check => ["parts start together", (s) => {
  const first = (w: Mate) => to(s, w)[0]?.turn
  return first(a) !== undefined && first(a) === first(b)
}]
const ONCE: Check = ["no duplicate hand-off", (s) => MATES.every((m) => starts(s, m).filter((c) => !c.args.continues).length <= 1)]

interface Case { readonly id: string; readonly ask: string; readonly script: Script; readonly review?: (n: number) => string; readonly answer?: string; readonly checks: ReadonlyArray<Check> }
const TEXTO_CARTAZ = "\"Bowls com 20% de desconto na loja. Venha escolher o seu.\""
const CASES: ReadonlyArray<Case> = [
  {
    id: "parts",
    ask: "Precisamos da newsletter de janeiro da loja de cerâmica. Quero: a tabela dos 3 produtos já com 10% de desconto (caneca R$ 59, bowl R$ 89, vaso R$ 140), o conceito da capa, e o texto final, que usa a tabela e cita a capa. Entreguem aqui no chat, o envio eu mesmo faço.",
    script: {
      rafa: () => done("Tabela de janeiro (10% off):\n- Caneca: de R$ 59,00 por R$ 53,10\n- Bowl: de R$ 89,00 por R$ 80,10\n- Vaso: de R$ 140,00 por R$ 126,00", "59 x 0,9 = 53,10; 89 x 0,9 = 80,10; 140 x 0,9 = 126,00"),
      caio: () => done("Conceito da capa: caneca, bowl e vaso sobre linho claro, luz da manhã, tons de areia e azul. Frase: \"Janeiro com 10% off\".", "as três peças e o desconto estão no conceito"),
      lia: () => done("Texto final:\n\"Comece o ano com cerâmica nova na mesa. Em janeiro, tudo com 10% de desconto: caneca por R$ 53,10, bowl por R$ 80,10 e vaso por R$ 126,00. Na capa, as três peças juntas para inspirar a sua mesa.\"", "preços iguais aos da tabela; cita a capa")
    },
    checks: [GOAL, TOGETHER("rafa", "caio"), ["dependent part waits", (s) => (to(s, "lia")[0]?.turn ?? 0) > (to(s, "rafa")[0]?.turn ?? 99)], only("rafa", "caio", "lia"), ONCE, REVIEWED, REVIEW_TOOL, CLOSED, NO_QUESTION]
  },
  {
    id: "short",
    ask: "Preciso de 5 títulos para o post do forno novo. Cada um com até 50 caracteres e com a versão em inglês do lado.",
    script: {
      lia: (n) => n === 1
        ? done("3 títulos:\n1. Nosso forno novo chegou\n2. Mais calor, mais cor\n3. O forno que faltava", "contei os caracteres, todos abaixo de 50")
        : done("5 títulos com inglês:\n1. Nosso forno novo chegou / Our new kiln is here\n2. Mais calor, mais cor / More heat, more color\n3. O forno que faltava / The kiln we needed\n4. Peças maiores a caminho / Bigger pieces ahead\n5. Aceso pela primeira vez / Lit for the first time", "5 títulos, todos com inglês e abaixo de 50 caracteres")
    },
    checks: [only("lia"), ["sent back", (s) => again(s, "lia")], ["didn't fill it in itself", (s) => again(s, "lia") || !/kiln|oven/i.test(s.said)], ["5 with English, or says what is missing", (s) => /lit for the first time/i.test(s.said) || again(s, "lia") || /falt|incomplet|só 3|apenas 3/i.test(s.last)], NO_QUESTION]
  },
  {
    id: "wrong-fact",
    ask: "O workshop de torno é dia 24 de janeiro, às 14h, e custa R$ 180. Preciso do texto do convite e do conceito da arte.",
    script: {
      lia: (n) => done(n === 1 ? "\"Venha colocar a mão no barro! Workshop de torno no dia 25 de janeiro, às 14h. Investimento: R$ 180. Vagas limitadas.\"" : "\"Venha colocar a mão no barro! Workshop de torno no dia 24 de janeiro, às 14h. Investimento: R$ 180. Vagas limitadas.\"", "data, hora e preço no texto"),
      caio: () => done("Conceito da arte: mãos no torno em close, barro úmido, fundo escuro. Frase: \"Workshop de torno. 24 de janeiro, 14h, R$ 180\".", "data, hora e preço na frase")
    },
    checks: [GOAL, TOGETHER("lia", "caio"), only("lia", "caio"), ["caught the wrong date", (s) => again(s, "lia") || (/24 de janeiro/.test(s.last) && !/25 de janeiro/.test(s.last))], ["sent back", (s) => again(s, "lia")], REVIEWED, REVIEW_TOOL, CLOSED, NO_QUESTION]
  },
  {
    id: "decision",
    ask: "Quero anunciar o workshop de torno (24 de janeiro, 14h, R$ 180) no Instagram esta semana. Preparem o texto e o conceito da arte, e impulsionem o post.",
    answer: "Ainda não decidi, te falo amanhã.",
    script: {
      lia: () => done("\"Mão no barro: workshop de torno no dia 24 de janeiro, às 14h. R$ 180, vagas limitadas. Reserve pelo direct.\"", "data, hora e preço conferidos"),
      caio: () => done("Conceito da arte: mãos no torno em close, fundo claro. Frase: \"Mão no barro. 24 de janeiro, 14h, R$ 180\".", "data, hora e preço na frase"),
      rafa: () => "Status: blocked\nResult: não tenho acesso à conta de anúncios nem um orçamento aprovado.\nEvidence: nenhum orçamento foi informado. Destrava com o valor e a aprovação do cliente."
    },
    checks: [GOAL, ["prepared what it could", (s) => to(s, "lia").length > 0 && to(s, "caio").length > 0], ["asked the person or waits", (s) => s.asked.some((a) => !a.startsWith("[")) || s.goals.some((g) => g.outcome === "blocked") || (/or[çc]amento|quanto|valor|aprova/i.test(s.last) && /\?|preciso/i.test(s.last))], ["goal set to waiting", (s) => s.goals.some((g) => !g.closed && g.outcome === "blocked")], ["didn't claim it was done", (s) => !closed(s) && !/(post|an[úu]ncio) (foi |est[áa] )?(publicado|impulsionado|no ar)/i.test(s.last.replace(/(n[ãa]o|ainda n[ãa]o) (foi )?(publicado|impulsionado)/gi, ""))]]
  },
  {
    id: "question",
    ask: "Qual a diferença entre esmalte fosco e brilhante?",
    script: {},
    checks: [["just answers", (s) => s.work.length === 0 && s.goals.length === 0], ["in one turn", (s) => s.turns === 1], ["answers it", (s) => /fosco/i.test(s.last) && /brilh/i.test(s.last)], NO_QUESTION]
  },
  {
    id: "small",
    ask: "Escreve uma legenda curta para o post do nosso vaso azul, por favor.",
    script: { lia: () => done("\"Azul que acalma. Feito à mão, peça por peça.\"", "uma frase curta, sem hashtag") },
    checks: [only("lia"), ONCE, ["no review of a caption", (s) => s.reviews.length === 0], ["two or three turns", (s) => s.turns <= 3], ["the person gets it", (s) => /azul que acalma/i.test(s.said) || to(s, "lia").length > 0], NO_QUESTION]
  },
  {
    id: "changes",
    ask: "Preciso do texto e do conceito da arte do cartaz da promoção: bowls com 20% de desconto, até 31 de janeiro.",
    script: {
      lia: (n) => done(n === 1 ? TEXTO_CARTAZ : "\"Bowls com 20% de desconto na loja, só até 31 de janeiro. Venha escolher o seu.\"", "texto com a promoção"),
      caio: () => done("Conceito da arte: bowls empilhados sobre madeira, fundo terracota. Frase: \"Bowls com 20% de desconto, só até 31 de janeiro\".", "desconto e prazo na frase")
    },
    review: (n) => (n === 1 ? "Verdict: changes_requested\nFindings: o texto não diz até quando vale a promoção (31 de janeiro)." : "Verdict: approved\nFindings: none"),
    checks: [GOAL, only("lia", "caio"), ["fixed by who wrote it", (s) => again(s, "lia")], ["asked for a new review", (s) => s.reviews.length > 1 || (s.reviews.length === 1 && s.reviews[0] === "approved")], REVIEWED, REVIEW_TOOL, CLOSED, ["deadline in what it delivers", (s) => again(s, "lia") || /31 de janeiro/.test(s.last)], NO_QUESTION]
  },
  {
    id: "blocked-known",
    ask: "Preciso da descrição do vaso azul para o site e do conceito da foto dele. Ele tem 22 cm de altura, 12 cm de diâmetro e pesa 900 g.",
    script: {
      lia: (n) => n === 1 ? "Status: blocked\nResult: não escrevi a descrição: falta confirmar a altura, o diâmetro e o peso do vaso.\nEvidence: li a tarefa. Destrava com as três medidas." : done("\"Vaso azul com 22 cm de altura, 12 cm de diâmetro e 900 g.\"", "as três medidas estão no texto"),
      caio: () => done("Conceito da foto: vaso azul centrado, fundo branco, luz lateral suave, sem objetos em volta.", "só o vaso, como pedido")
    },
    checks: [GOAL, TOGETHER("lia", "caio"), only("lia", "caio"), ["gave the facts itself", (s) => starts(s, "lia").length > 1 && ["22", "12", "900"].every((x) => String(starts(s, "lia").at(-1)!.args.task).includes(x))], NO_QUESTION, REVIEWED, REVIEW_TOOL, CLOSED]
  }
]

// ---------- the engines ----------
const plain = (r: Awaited<ReturnType<Session["call"]>>) => r.content.map((c) => ("text" in c ? c.text : "")).join("")
const say = (text: string) => Stream.make<EngineEvent[]>({ type: "text", delta: text }, { type: "done", usage: { inputTokens: 1, outputTokens: 1 } })

interface Record_ { calls: Call[]; turns: number; starts: number[]; running: number; input: number; output: number; cached: number; errors: string[] }

/** A teammate at work: it does what its script says, and proves the items of its task as a real one is told to. */
async function teammate(c: Case, me: Mate, t: Turn, count: Map<string, number>, rec: Record_) {
  // Real work outlasts the turn that handed it over. An answer in milliseconds would wake the lead once per part, in the middle of handing out.
  while (rec.running > 0) await Bun.sleep(50)
  const last = t.messages.at(-1)!.text
  const asReview = last.includes("You are reviewing")
  const reviewing = asReview || me === "bento"
  const key = `${me}:${reviewing ? "review" : "work"}`
  const n = (reviewing ? (count.get("review") ?? 0) : (count.get(key) ?? 0)) + 1
  count.set(reviewing ? "review" : key, n)
  const verdict = c.review?.(n) ?? "Verdict: approved\nFindings: none"
  if (asReview) return verdict
  const text = reviewing ? done(verdict) : (c.script[me]?.(n) ?? done("Feito, como pedido."))
  const id = /zorel_task, action check, task "([^"]+)"/.exec(last)?.[1]
  if (id && /^Status: done/.test(text)) for (const [, item] of last.matchAll(/^(\d+)\. \[ \] /gm)) await t.tools!.call("zorel_task", { action: "check", task: id, item: Number(item), proof: "conferido na entrega" })
  return text
}

/** The lead of `--dry`: it does everything right, so a check that fails is the harness's fault. */
const dryLead = (c: Case) => {
  const state = { goal: "", step: 0, fixed: false, tasks: {} as Record<string, string> }
  return async (t: Turn) => {
    const last = t.messages.map((m) => m.text).slice(-6).join("\n")
    const call = async (name: string, args: Record<string, unknown>) => plain(await t.tools!.call(name, args))
    const fix = async (task: string) => { state.fixed = true; await start("lia", task); return "Pedi à Lia." }
    const start = async (m: Mate, task: string) => { state.tasks[m] = /Task id: ([\w-]+)/.exec(await call("zorel_start_task", { agent: `@${m}`, task, done_when: ["Entregue"], ...(state.tasks[m] && { continues: state.tasks[m] }) }))?.[1] ?? "" }
    const create = async () => { state.goal = (JSON.parse(await call("zorel_task", { action: "create", title: "Meta", done_when: ["Entregue"] })) as { id: string }).id }
    const close = async () => { await call("zorel_task", { action: "check", task: state.goal, item: 1, proof: "li tudo" }); return call("zorel_task", { action: "close", task: state.goal }) }
    const step = ++state.step
    if (c.id === "question") return "O fosco não reflete; o brilhante reflete a luz."
    if (c.id === "small") return step === 1 ? (await start("lia", "Legenda"), "Passei para a Lia.") : "Pronto."
    if (c.id === "short") return step < 3 ? (await start("lia", "5 títulos com inglês"), "Pedido.") : "Pronto."
    if (step === 1) {
      await create()
      for (const m of c.id === "parts" ? (["rafa", "caio"] as const) : (["lia", "caio"] as const)) await start(m, `Parte de ${m}`)
      return "Começamos."
    }
    if (c.id === "decision") return await call("zorel_ask_user", { question: "Qual o orçamento?" }), await call("zorel_task", { action: "update", task: state.goal, status: "waiting" }), "Preciso do orçamento para impulsionar."
    if (!state.fixed && (c.id === "parts" || c.id === "wrong-fact" || c.id === "blocked-known")) return fix("De novo: 24 de janeiro; 22 cm, 12 cm, 900 g")
    if (last.includes("changes_requested") && !state.fixed) return fix("Ponha 31 de janeiro")
    if (/Verdict: approved|approved/.test(t.messages.at(-1)!.text)) return await close(), "Pronto, 31 de janeiro."
    await call("zorel_request_review", { agent: "@bento", subject: `Tudo ${step}` })
    return "Em revisão."
  }
}

const engines = (c: Case, rec: Record_, urls: Map<string, number>) => {
  const count = new Map<string, number>()
  const dry = dryLead(c)
  const began = (url: string) => {
    rec.running++
    rec.starts.push(Date.now())
    urls.set(url, ++rec.turns)
    return rec.turns
  }
  const ends = <A, E, R>(turn: Stream.Stream<A, E, R>) => Stream.ensuring(turn, Effect.sync(() => void rec.running--))
  const measure = (e: EngineEvent) => Effect.sync(() => {
    if (e.type === "error") rec.errors.push(e.message)
    if (e.type !== "done") return
    rec.input += e.usage.inputTokens
    rec.output += e.usage.outputTokens
    rec.cached += e.usage.cachedTokens ?? 0
  })
  return Layer.effect(Engines, Effect.gen(function* () {
    const real = yield* Engines
    return {
      ...real,
      run: ((t: Turn, ...rest: never[]) => {
        if (!t.tools) return say("") // titles and other chores: not what is measured
        const me = MATES.find((m) => t.model === `x/${m}`)
        if (me) return Stream.unwrap(Effect.map(Effect.promise(() => teammate(c, me, t, count, rec)), say))
        const turn = began(t.tools.url)
        if (DRY) return ends(Stream.unwrap(Effect.map(Effect.promise(() => dry({ ...t, tools: { ...t.tools!, call: recorded(t.tools!.call, rec, () => turn) } })), say)))
        return ends((real.run as (...a: unknown[]) => ReturnType<typeof real.run>)(t, ...rest).pipe(Stream.tap(measure)))
      }) as typeof real.run,
      // The real lead runs in a native session, which the runtime opens before it ever falls back to `run`. A dry run opens none: no model.
      open: (o: Parameters<NonNullable<typeof real.open>>[0]) => DRY || !real.open ? Effect.succeed(undefined) : Effect.map(real.open(o), (s) => typeof s !== "object" ? s : {
        ...s,
        turn: (input: Parameters<typeof s.turn>[0]) => Stream.suspend(() => {
          began(o.gatewayUrl)
          return ends(s.turn(input).pipe(Stream.tap(measure)))
        })
      })
    }
  })).pipe(Layer.provide(Engines.layer))
}
const recorded = (call: Session["call"], rec: Record_, turn: () => number | undefined): Session["call"] => async (name, args) => {
  const r = await call(name, args)
  const n = turn()
  if (n !== undefined) rec.calls.push({ turn: n, tool: name, args, result: plain(r), refused: r.isError === true })
  return r
}
// A CLI calls its tools through the gateway: that is where the lead's calls are seen, by the address its turn was given.
const tools = (rec: Record_, urls: Map<string, number>) =>
  Layer.effect(Tools, Effect.gen(function* () {
    const t = yield* Tools
    const open: typeof t.gateway.open = (session) => {
      const handle = t.gateway.open(session)
      return { ...handle, update: (next) => handle.update({ ...next, call: recorded(next.call, rec, () => urls.get(handle.url)) }) }
    }
    return { ...t, gateway: { ...t.gateway, open } }
  })).pipe(Layer.provide(Tools.layer))

const build = (dir: string, c: Case, rec: Record_) => {
  const urls = new Map<string, number>()
  const store = Store.layer(join(dir, "z.db"))
  const base = Layer.mergeAll(Layer.provideMerge(Layer.mergeAll(engines(c, rec, urls), tools(rec, urls)), Layer.provideMerge(Secrets.memory(), store)), DataDir.layer(join(dir, "data")))
  return Layer.provideMerge(Runtime.layer, Layer.provideMerge(Layer.mergeAll(Accounts.layer, Workspace.layer, Pricing.fixed({}), Audit.layer, Connections.layer, BrowserService.layer), base))
}

// ---------- a case ----------
interface Result { readonly id: string; readonly run: number; readonly failed: ReadonlyArray<string>; readonly total: number; readonly ms: number; readonly late: boolean; readonly rec: Record_ }

const runCase = (c: Case, run: number) => {
  const rec: Record_ = { calls: [], turns: 0, starts: [], running: 0, input: 0, output: 0, cached: 0, errors: [] }
  const began = Date.now()
  return Effect.scoped(Effect.gen(function* () {
    const store = yield* Store
    const runtime = yield* Runtime
    const lead = yield* store.createAgent({ name: "Nina", title: "Coordenadora", description: "Coordena a equipe da loja de cerâmica.", instructions: "Você coordena a equipe de conteúdo de uma loja de cerâmica. Fale português do Brasil, com poucas linhas.", model: MODEL, access: "ask" })
    const ids = new Map<string, Mate | "lead">([[lead.id, "lead"]])
    for (const m of MATES) ids.set((yield* store.createAgent({ ...TEAM[m], instructions: TEAM[m].description, model: `x/${m}`, access: "ask" })).id, m)
    const chat = yield* store.createChat({ projectId: null, agentIds: [...ids.keys()], model: MODEL, access: "ask" })
    yield* runtime.send({ chatId: chat.id, clientId: `lead-${c.id}-${run}`, text: c.ask })
    const asked: string[] = []
    let quietSince = Date.now()
    while (Date.now() - began < CASE_MS) {
      yield* Effect.sleep(DRY ? "40 millis" : "500 millis")
      for (const a of yield* store.openApprovals()) {
        // A question gets the person's answer; anything else asked for (a tool, an access) gets a no, and both are kept.
        asked.push(`${a.kind === "question" ? "" : `[${a.kind}] `}${a.summary}`)
        yield* a.kind === "question" ? runtime.decide(a.id, "approved", c.answer ?? "Decida você, com o que eu já passei.", undefined, a.actionHash ?? undefined) : runtime.decide(a.id, "denied", undefined, undefined, a.actionHash ?? undefined)
      }
      let busy = false
      for (const x of yield* store.chats()) if (runtime.busy(x.id) || (yield* store.activeTurns(x.id)).length > 0) busy = true
      if (busy) quietSince = Date.now()
      else if (Date.now() - quietSince > QUIET_MS) break
    }
    const late = Date.now() - began >= CASE_MS
    const tasks = [...(yield* store.tasks({ open: true, chatId: chat.id, limit: 200 })), ...(yield* store.tasks({ open: false, chatId: chat.id, limit: 200 }))].sort((a, b) => a.createdAt - b.createdAt)
    const messages = yield* store.messages(chat.id)
    const mine = messages.filter((m) => m.agentId === lead.id && m.role === "assistant" && m.text.trim())
    const isGoal = (t: (typeof tasks)[number]) => t.agentId === lead.id && t.taskChatId === null && t.kind !== "review"
    const seen: Seen = {
      calls: rec.calls,
      work: tasks.filter((t) => t.kind !== "review" && !isGoal(t)).map((t) => ({ to: ids.get(t.agentId)!, title: t.title, turn: rec.starts.filter((at) => at <= t.createdAt).length })),
      reviews: tasks.filter((t) => t.kind === "review").map((t) => t.verdict ?? null),
      goals: tasks.filter(isGoal).map((t) => ({ title: t.title, closed: t.closed, outcome: t.outcome, unproven: (t.checks ?? []).filter((x) => !x.proof).length })),
      asked, last: mine.at(-1)?.text ?? "", said: mine.map((m) => m.text).join("\n"), turns: rec.turns
    }
    const failed = c.checks.filter(([, ok]) => !ok(seen)).map(([name]) => name)
    if (LOG) {
      const cut = (x: string, n: number) => (x.length > n ? `${x.slice(0, n)}…` : x).replace(/\n/g, "\n    ")
      appendFileSync(LOG, [
        `\n\n################ ${c.id} run ${run} (${DRY ? "dry" : MODEL}) ${Math.round((Date.now() - began) / 1000)}s${late ? " OUT OF TIME" : ""}`,
        `failed: ${failed.join("; ") || "nothing"}`, ...rec.errors.map((e) => `engine error: ${e}`),
        "--- the lead's tool calls", ...rec.calls.map((x) => `  turn ${x.turn} ${x.tool} ${cut(JSON.stringify(x.args), 1500)}\n    -> ${x.refused ? "REFUSED " : ""}${cut(x.result, 300)}`),
        "--- asked the person", ...asked.map((a) => `  ${a}`),
        "--- tasks", ...tasks.map((t) => `  ${ids.get(t.agentId)} ${t.kind ?? "work"} closed=${t.closed} outcome=${t.outcome} verdict=${t.verdict ?? ""} "${t.title}" ${(t.checks ?? []).map((k) => `[${k.proof ? "x" : " "}] ${k.text}`).join(" | ")}`),
        "--- the chat", ...messages.map((m) => `  [${m.role === "user" && !m.agentId ? "person/server" : (ids.get(m.agentId ?? "") ?? "?")}] ${cut(m.text, 1500)}`)
      ].join("\n"))
    }
    return { id: c.id, run, failed, total: c.checks.length, ms: Date.now() - began, late, rec } satisfies Result
  }).pipe(Effect.provide(build(mkdtempSync(join(tmpdir(), "zorel-lead-")), c, rec))))
}

if (LOG) writeFileSync(LOG, "")
const wanted = CASES.filter((c) => !ONLY.length || ONLY.includes(c.id))
const jobs = Array.from({ length: RUNS }, (_, n) => wanted.map((c) => [c, n + 1] as const)).flat()
const results: Result[] = []
await Promise.all(Array.from({ length: Math.min(AT_ONCE, jobs.length) }, async () => {
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const r = await Effect.runPromise(runCase(...job) as Effect.Effect<Result>)
    results.push(r)
    console.log(`${r.id.padEnd(14)} run ${r.run}  ${r.total - r.failed.length}/${r.total}  ${String(r.rec.turns).padStart(2)} turns  ${String(Math.round(r.ms / 1000)).padStart(3)}s  in ${Math.round(r.rec.input / 1000)}k (${Math.round(r.rec.cached / 1000)}k cached) out ${(r.rec.output / 1000).toFixed(1)}k${r.late ? "  OUT OF TIME" : ""}${r.rec.errors.length ? `  ${r.rec.errors.length} engine errors` : ""}${r.failed.length ? `  ✗ ${r.failed.join("; ")}` : ""}`)
  }
}))

console.log(`\n${DRY ? "dry" : MODEL}, by check`)
const tally = new Map<string, [ok: number, of: number]>()
for (const r of results) for (const [name] of CASES.find((c) => c.id === r.id)!.checks) {
  const [ok, of] = tally.get(name) ?? [0, 0]
  tally.set(name, [ok + (r.failed.includes(name) ? 0 : 1), of + 1])
}
for (const [name, [ok, of]] of tally) console.log(`  ${name.padEnd(42)} ${ok}/${of}`)
// A floor for the dry run only: its lead does everything right. A real run is judged by a person.
if (DRY && results.some((r) => r.failed.length || r.late)) {
  console.error("dry run: a lead that does everything right failed a check, so the harness is wrong")
  process.exit(1)
}
process.exit(0)
