// Fake `codex app-server` for tests: answers the handshake and streams a scripted turn.
// FAKE_CODEX=nologin: no account. Prompt "hang": waits for an interrupt or a steer. Prompt "die": exits.
// "deaf": ignores the interrupt too. "straggle": hangs, and once stopped its end is told again when the next turn starts. "flood": 3000 deltas.
// Each turn echoes the effort it got, so tests can check it arrived. Prompt "run:<command>": asks Zorel to approve the
// command and answers with the decision.
const out = (m: object) => process.stdout.write(`${JSON.stringify(m)}\n`)
const partial = (turnId: string) => out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId, itemId: "i1", delta: "partial" } }) // it is at work
let turn = 0
let deaf = false
const asked = new Map<string, string>() // approval request id → the turn waiting on it
let straggler: string | undefined
for await (const line of console) {
  const m = JSON.parse(line)
  if (asked.has(m.id) && m.result) {
    const id = asked.get(m.id)!
    asked.delete(m.id)
    out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: id, itemId: "i1", delta: `decision ${m.result.decision}` } })
    out({ method: "turn/completed", params: { threadId: "th-1", turn: { id, status: "completed", error: null } } })
  } else if (m.method === "initialize") out({ id: m.id, result: { codexHome: process.env.CODEX_HOME } })
  else if (m.method === "account/read") out({ id: m.id, result: { account: process.env.FAKE_CODEX === "nologin" ? null : { type: "chatgpt", email: null, planType: "pro" }, requiresOpenaiAuth: true } })
  else if (m.method === "thread/start") out({ id: m.id, result: { thread: { id: "th-1" }, model: m.params.model ?? "gpt" } })
  else if (m.method === "turn/start") {
    const id = `tu-${++turn}`
    const text: string = m.params.input[0].text
    out({ id: m.id, result: { turn: { id, status: "inProgress" } } })
    if (straggler) out({ method: "turn/completed", params: { threadId: "th-1", turn: { id: straggler, status: "interrupted", error: null } } })
    straggler = text.includes("straggle") ? id : undefined
    if (straggler) {
      partial(id)
      continue
    }
    if (text.includes("die")) process.exit(3)
    if (text.startsWith("run:")) {
      asked.set(`rq-${turn}`, id)
      out({ id: `rq-${turn}`, method: "item/commandExecution/requestApproval", params: { threadId: "th-1", turnId: id, itemId: "c1", command: text.slice(4), cwd: process.cwd() } })
      continue
    }
    if (text.includes("drop")) {
      out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: id, itemId: "i1", delta: "cut" } })
      out({ method: "turn/completed", params: { threadId: "th-1", turn: { id, status: "failed", error: { message: "stream disconnected before completion", codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } } } } })
      continue
    }
    if (text.includes("flood")) {
      for (let i = 0; i < 3000; i++) out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: id, itemId: "i1", delta: `${i},` } })
      out({ method: "turn/completed", params: { threadId: "th-1", turn: { id, status: "completed", error: null } } })
      continue
    }
    deaf = text.includes("deaf")
    if (deaf || text.includes("hang")) {
      partial(id)
      continue
    }
    out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: id, itemId: "i1", delta: `echo ${turn}${m.params.effort ? ` (${m.params.effort})` : ""}` } })
    out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: id, itemId: "i2", delta: "end" } })
    out({ method: "thread/tokenUsage/updated", params: { threadId: "th-1", turnId: id, tokenUsage: { last: { inputTokens: 10, outputTokens: 2, cachedInputTokens: 4 } } } })
    out({ method: "thread/tokenUsage/updated", params: { threadId: "th-1", turnId: id, tokenUsage: { last: { inputTokens: 5, outputTokens: 1, cachedInputTokens: 0 } } } }) // a second model response
    out({ method: "turn/completed", params: { threadId: "th-1", turn: { id, status: "completed", error: null } } })
  } else if (m.method === "turn/steer") {
    out({ id: m.id, result: { turnId: m.params.expectedTurnId } })
    out({ method: "item/agentMessage/delta", params: { threadId: "th-1", turnId: m.params.expectedTurnId, itemId: "i9", delta: `corrected: ${m.params.input[0].text}` } })
    out({ method: "turn/completed", params: { threadId: "th-1", turn: { id: m.params.expectedTurnId, status: "completed", error: null } } })
  } else if (m.method === "turn/interrupt") {
    out({ id: m.id, result: {} })
    if (!deaf) out({ method: "turn/completed", params: { threadId: "th-1", turn: { id: m.params.turnId, status: "interrupted", error: null } } })
  } else if (m.id !== undefined) out({ id: m.id, result: {} })
}

export {}
