// Fake `claude` for tests: speaks the Agent SDK's stream-json protocol and never reaches an AI. By prompt:
// "hang" waits for an interrupt or a steer; "deaf" waits and ignores the interrupt; "die" exits; "flood" writes 3000
// deltas; "helper" sends a helper that reads a file; "ask:<command>" asks Zorel to allow a Bash call and answers with the decision; any other is echoed, with a read.
export {}

type Json = Record<string, any>
const out = (m: Json) => process.stdout.write(`${JSON.stringify({ session_id: "s", parent_tool_use_id: null, uuid: crypto.randomUUID(), ...m })}\n`)
const usage = { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 4, cache_creation_input_tokens: 0 }
let turn = 0
let own: string[] = [] // the uuids of the sends this turn took
let hanging: "no" | "hang" | "deaf" = "no"
let asked = 0

const delta = (text: string) => out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }, user_message_uuids: own })
const start = () => out({ type: "stream_event", event: { type: "message_start", message: {} }, user_message_uuids: own })
const said = (text: string) => out({ type: "assistant", message: { id: `m-${turn}-${own.length}`, role: "assistant", content: [{ type: "text", text }], usage }, user_message_uuids: own })
const result = (over: Json = {}) => {
  out({ type: "result", subtype: "success", is_error: false, result: "", duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage, modelUsage: {}, permission_denials: [], user_message_uuids: own, ...over })
  hanging = "no"
}
const reply = (text: string) => {
  start()
  delta(text)
  said(text)
  result()
}

const CONTROL: Record<string, () => Json> = {
  initialize: () => ({ commands: [{ name: "review", description: "Review", argumentHint: "" }, { name: "compact", description: "", argumentHint: "" }], models: [{ value: "default", displayName: "Default", description: "" }, { value: "opus", displayName: "Opus 5.5", description: "Best" }], account: {}, output_style: "default", available_output_styles: [] }),
  get_usage: () => ({ rate_limits_available: true, rate_limits: { five_hour: { utilization: 12, resets_at: "2027-01-01T00:00:00.000Z" }, model_scoped: [{ display_name: "Opus", utilization: 3, resets_at: null }] } })
}

for await (const line of console) {
  const m: Json = JSON.parse(line)
  if (m.type === "control_request") {
    out({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response: CONTROL[m.request.subtype]?.() ?? {} } })
    if (m.request.subtype === "interrupt" && hanging === "hang") result({ subtype: "error_during_execution", is_error: true, errors: [] })
  } else if (m.type === "control_response") reply(`decision ${m.response.response?.behavior}`)
  else if (m.type === "user") {
    if (hanging === "hang") { // a steer: taken into the running turn
      own.push(m.uuid)
      reply(`corrected: ${m.message.content}`)
      continue
    }
    turn++
    own = [m.uuid]
    const text = typeof m.message.content === "string" ? m.message.content : m.message.content.map((c: Json) => c.text ?? `<${c.type}>`).join("|")
    if (text.includes("die")) process.exit(3)
    if (text.includes("hang") || text.includes("deaf")) {
      start()
      delta("partial")
      hanging = text.includes("deaf") ? "deaf" : "hang"
    } else if (text.includes("flood")) {
      start()
      for (let i = 0; i < 3000; i++) delta(`${i},`)
      result()
    } else if (text === "helper") {
      const inside = { parent_tool_use_id: "h1" }
      const uses = (id: string, name: string, input: Json, over: Json = {}) => out({ type: "assistant", message: { id: `u-${id}`, role: "assistant", content: [{ type: "tool_use", id, name, input }], usage }, ...over })
      const ends = (id: string, content: string, over: Json = {}) => out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content }] }, ...over })
      start()
      uses("h1", "Agent", { description: "Look at A", prompt: "find A" })
      uses("h2", "Read", { file_path: `${process.cwd()}/a.ts` }, inside)
      out({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "a helper's own words" } }, ...inside })
      ends("h2", "body", inside)
      ends("h1", "[Subagent hand-back] For the model. The report follows:\n  A is here\n    indented\nagentId: x1\n<usage>tool_uses: 1</usage>")
      reply("found")
    } else if (text.startsWith("ask:")) {
      start()
      out({ type: "control_request", request_id: `ask-${++asked}`, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: text.slice(4) }, tool_use_id: `t-${asked}` } })
    } else {
      start()
      out({ type: "assistant", message: { id: `r-${turn}`, role: "assistant", content: [{ type: "tool_use", id: `t${turn}`, name: "Read", input: { file_path: `${process.cwd()}/a.ts` } }], usage }, user_message_uuids: own })
      out({ type: "user", message: { role: "user", content: [{ type: "tool_result", tool_use_id: `t${turn}`, content: "body" }] } })
      reply(`echo ${turn} ${text}`)
    }
  }
}
