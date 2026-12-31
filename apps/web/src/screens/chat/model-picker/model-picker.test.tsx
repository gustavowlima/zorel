import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { ModelPickerView } from "./index"
import { byAge, defaultChoice, entries, entryOf, modelName, noteOf, pick, splitModel, takesEffort, triggerLabel, validId, type AccountLike, type ModelChoice, type ModelInfoLike } from "./rules"

afterEach(cleanup)

const account = (id: string, over: Partial<AccountLike> = {}): AccountLike => ({ id, label: id, provider: "claude", isDefault: id === "home", loggedIn: true, identity: null, limitedUntil: null, ...over })
const model = (id: string, over: Partial<ModelInfoLike> = {}): ModelInfoLike => ({ id, provider: splitModel(id)[0], kind: "subscription", available: true, ...over })

test("model names read from ids", () => {
  expect(splitModel("openrouter/x/y")).toEqual(["openrouter", "x/y"])
  expect(modelName("anthropic/claude-sonnet-5-5-20261001", [])).toBe("Sonnet 5.5")
  expect(modelName("claude-cli/opus", [])).toBe("Opus")
  expect(modelName("openai/gpt-x", [])).toBe("gpt-x")
  expect(modelName("claude-cli/opus", [model("claude-cli/opus", { name: "Opus 5.5" })])).toBe("Opus 5.5")
  expect(modelName("claude-cli/default", [])).toBe("The provider's app default")
})

test("any provider/model is an id", () => {
  expect(validId("openrouter/meta/llama-4")).toBe(true)
  expect(validId("anthropic/claude-x")).toBe(true)
  expect(validId("llama")).toBe(false)
  expect(validId("Open/x")).toBe(false)
  expect(validId("openrouter/has space")).toBe(false)
})

test("the rail lists accounts, then API providers, then installed agent CLIs; a twin or a stopped server stays out", () => {
  const models = [
    model("claude-cli/sonnet"),
    model("anthropic/claude-x", { kind: "api", available: false }),
    model("openrouter/a", { kind: "api", available: true }),
    model("ollama/llama", { kind: "api", available: false }),
    model("gemini-cli/g", { kind: "subscription", available: true })
  ]
  const keys = entries([account("home"), account("work", { isDefault: false })], models).map((e) => e.key)
  expect(keys).toEqual(["home", "work", "openrouter", "gemini-cli"])
})

test("with several accounts each carries its initial and the choice finds its account", () => {
  const list = entries([account("home", { label: "Home" }), account("work", { label: "Work", isDefault: false })], [model("claude-cli/sonnet")])
  expect(list.map((e) => e.badge)).toEqual(["H", "W"])
  const choice: ModelChoice = { ...defaultChoice(), accountId: "work" }
  expect(entryOf(list, choice)).toBe(1)
  expect(entryOf(list, defaultChoice())).toBe(0) // the default account
})

test("a pick names no default account, keeps the level only where it applies, and pins", () => {
  const list = entries([account("home"), account("work", { isDefault: false })], [model("claude-cli/sonnet")])
  const current: ModelChoice = { model: "claude-cli/opus", accountId: null, effort: "high", pinned: false }
  expect(pick(list[0]!, "sonnet", current)).toEqual({ model: "claude-cli/sonnet", accountId: null, effort: "high", pinned: true })
  expect(pick(list[1]!, "sonnet", current).accountId).toBe("work")
  const api = entries([], [model("openrouter/a", { kind: "api" })])[0]!
  expect(pick(api, "a", current).effort).toBeNull()
})

test("the button names the model and, with several accounts, the account", () => {
  const models = [model("claude-cli/opus", { name: "Opus 5.5" })]
  expect(triggerLabel(defaultChoice(), false, [account("home")], models)).toBe("Sonnet")
  expect(triggerLabel({ ...defaultChoice(), model: "claude-cli/opus" }, false, [account("home", { label: "Home" }), account("work", { label: "Work", isDefault: false })], models)).toBe("Opus 5.5 · Home")
  expect(triggerLabel({ ...defaultChoice(), pinned: false }, true, [], models)).toBe("Automatic")
  expect(takesEffort(defaultChoice())).toBe(true)
  expect(takesEffort({ ...defaultChoice(), model: "openrouter/a" })).toBe(false)
})

const models = [model("claude-cli/opus", { name: "Opus 5.5" }), model("claude-cli/sonnet")]
const accounts = [account("home")]
const open = () => fireEvent.click(screen.getByRole("button", { name: /Choose model/ }))

test("a pick closes the float and reports the pinned choice; Automatic unpins it", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={{ ...defaultChoice(), model: "claude-cli/opus", pinned: false }} automatic models={models} accounts={accounts} onChange={changed} />)
  expect(screen.getByRole("button", { name: /Automatic/ })).toBeTruthy()
  open()
  expect(screen.getByTestId("model-auto").getAttribute("aria-selected")).toBe("true")
  fireEvent.click(screen.getByTestId("model-custom"))
  fireEvent.change(screen.getByRole("slider", { name: "Reasoning" }), { target: { value: "3" } })
  expect(changed).not.toHaveBeenCalled()
  fireEvent.click(screen.getByTestId("model-option-home-sonnet"))
  expect(changed).toHaveBeenLastCalledWith({ model: "claude-cli/sonnet", accountId: null, effort: "high", pinned: true })
  expect(screen.queryByRole("dialog")).toBeNull()
  cleanup()
  render(<ModelPickerView value={{ ...defaultChoice(), model: "claude-cli/sonnet", pinned: true }} automatic models={models} accounts={accounts} onChange={changed} />)
  open()
  expect(screen.getByRole("button", { name: "Back" })).toBeTruthy() // pinned: opens on the selection screen
  fireEvent.click(screen.getByRole("button", { name: "Back" }))
  expect(screen.getByTestId("model-custom").getAttribute("aria-selected")).toBe("true")
  fireEvent.click(screen.getByTestId("model-auto"))
  expect(changed).toHaveBeenLastCalledWith({ model: "claude-cli/sonnet", accountId: null, effort: null, pinned: false })
})

test("the reasoning level shows for Claude and Codex with every level named, and changes the choice", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={defaultChoice()} models={models} accounts={accounts} onChange={changed} />)
  open()
  const level = screen.getByRole("slider", { name: "Reasoning" })
  expect([level.getAttribute("aria-valuetext"), level.getAttribute("max")]).toEqual(["Default", "4"])
  fireEvent.change(level, { target: { value: "3" } })
  expect(changed).toHaveBeenCalledWith({ ...defaultChoice(), effort: "high" })
})

test("the chosen level is the checked one and Default clears the effort", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={{ ...defaultChoice(), effort: "medium" }} models={models} accounts={accounts} onChange={changed} />)
  open()
  const level = screen.getByRole("slider", { name: "Reasoning" })
  expect(level.getAttribute("aria-valuetext")).toBe("Medium")
  fireEvent.change(level, { target: { value: "0" } })
  expect(changed).toHaveBeenLastCalledWith({ ...defaultChoice(), effort: null })
})

test("a search lists models across providers and offers any typed id; Escape closes", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={defaultChoice()} models={models} accounts={accounts} onChange={changed} />)
  open()
  const search = screen.getByRole("searchbox")
  fireEvent.change(search, { target: { value: "opus" } })
  expect(screen.getByTestId("model-option-home-opus")).toBeTruthy()
  fireEvent.change(search, { target: { value: "zzz" } })
  expect(screen.getByText("No model matches")).toBeTruthy()
  fireEvent.change(search, { target: { value: "openrouter/meta/llama" } })
  fireEvent.click(screen.getByTestId("model-custom"))
  expect(changed).toHaveBeenCalledWith({ model: "openrouter/meta/llama", accountId: null, effort: null, pinned: true })
  open()
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })
  expect(screen.queryByRole("dialog")).toBeNull()
})

test("a provider that is not set up says so, and Sign in asks for its page", () => {
  const onSetUp = vi.fn()
  render(<ModelPickerView value={defaultChoice()} models={[model("claude-cli/sonnet")]} accounts={[account("home", { loggedIn: false })]} onSetUp={onSetUp} onChange={() => {}} />)
  open()
  expect(screen.getByText("Not signed in")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  expect(onSetUp).toHaveBeenCalledWith("claude-cli")
})

test("without a way to open the page Sign in stays off, and a failed read says so with Try again", () => {
  const reload = vi.fn()
  const { unmount } = render(<ModelPickerView value={defaultChoice()} models={[model("claude-cli/sonnet")]} accounts={[account("home", { loggedIn: false })]} onChange={() => {}} />)
  open()
  expect((screen.getByRole("button", { name: "Sign in" }) as HTMLButtonElement).disabled).toBe(true)
  unmount()
  render(<ModelPickerView value={defaultChoice()} models={[]} accounts={[]} failed onOpen={reload} onChange={() => {}} />)
  open()
  fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  expect(reload).toHaveBeenCalled()
})

test("the button also names the reasoning level once one is set", () => {
  const models = [model("claude-cli/opus", { name: "Opus 5.5" })]
  expect(triggerLabel({ ...defaultChoice(), model: "claude-cli/opus", effort: "high" }, false, [account("home")], models)).toBe("Opus 5.5 · High")
})

test("each account is a tab with its own models, and one that is not ready says so with a way in", () => {
  const two = [account("home", { label: "Home" }), account("work", { label: "Work", isDefault: false, loggedIn: false })]
  const onSetUp = vi.fn()
  render(<ModelPickerView value={defaultChoice()} models={[...models, model("codex-cli/gpt", { available: false })]} accounts={two} onSetUp={onSetUp} onChange={vi.fn()} />)
  open()
  const tabs = screen.getAllByRole("tab")
  expect(tabs.map((tab) => tab.getAttribute("aria-label"))).toEqual(["Home", "Work", "Codex"])
  expect(tabs.map((tab) => tab.textContent)).toEqual(["H", "W", ""])
  expect(screen.getByRole("listbox", { name: "Home" }).querySelectorAll("[role=option]").length).toBe(2)
  fireEvent.click(tabs[1]!)
  expect(screen.queryByRole("listbox", { name: "Work" })).toBeNull()
  expect(screen.getByText("Not signed in")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }))
  expect(onSetUp).toHaveBeenCalledWith("claude-cli")
})

test("the arrow keys move down the rail", () => {
  const two = [account("home", { label: "Home" }), account("work", { label: "Work", isDefault: false })]
  render(<ModelPickerView value={defaultChoice()} models={models} accounts={two} onChange={vi.fn()} />)
  open()
  const tabs = screen.getAllByRole("tab")
  tabs[0]!.focus()
  fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowDown" })
  expect(screen.getAllByRole("tab")[1]!.getAttribute("aria-selected")).toBe("true")
  expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("tabindex"))).toEqual(["-1", "0"])
})

test("the reasoning level says what it does", () => {
  const { rerender } = render(<ModelPickerView value={defaultChoice()} models={models} accounts={accounts} onChange={vi.fn()} />)
  open()
  expect(screen.getByText("Uses the provider app's own level.")).toBeTruthy()
  rerender(<ModelPickerView value={{ ...defaultChoice(), effort: "max" }} models={models} accounts={accounts} onChange={vi.fn()} />)
  expect(screen.getByText("The deepest analysis. May take longer.")).toBeTruthy()
})

test("a model's line is the app's own note for a known family", () => {
  expect(noteOf("claude-cli/opus", [model("claude-cli/opus", { note: "For complex work" })])).toBe("Deepest reasoning")
  expect(noteOf("openrouter/a", [model("openrouter/a", { note: "From the engine" })])).toBe("From the engine")
})

test("the arrow keys walk from the search field down the models and back", () => {
  render(<ModelPickerView value={defaultChoice()} models={models} accounts={accounts} onChange={vi.fn()} />)
  open()
  const search = screen.getByRole("searchbox")
  search.focus()
  fireEvent.keyDown(search, { key: "ArrowDown" })
  const options = screen.getAllByRole("option")
  expect(document.activeElement).toBe(options[0])
  fireEvent.keyDown(options[0]!, { key: "ArrowDown" })
  expect(document.activeElement).toBe(options[1])
  fireEvent.keyDown(options[1]!, { key: "ArrowUp" })
  fireEvent.keyDown(options[0]!, { key: "ArrowUp" })
  expect(document.activeElement).toBe(search)
})

test("Automático opens on two choices; Customizado leads to the selection with a back button before the search; a pinned model opens there", () => {
  const { unmount } = render(<ModelPickerView value={{ ...defaultChoice(), pinned: false }} automatic models={models} accounts={accounts} onChange={vi.fn()} />)
  open()
  expect(screen.getByTestId("model-auto").getAttribute("aria-selected")).toBe("true")
  expect(screen.queryByRole("tab")).toBeNull()
  expect(screen.queryByRole("searchbox")).toBeNull()
  fireEvent.click(screen.getByTestId("model-custom"))
  const back = screen.getByRole("button", { name: "Back" })
  const search = screen.getByRole("searchbox")
  expect(back.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(screen.getAllByRole("tab").map((tab) => tab.getAttribute("aria-label"))).toEqual(["home"])
  expect(screen.getByRole("slider", { name: "Reasoning" })).toBeTruthy()
  fireEvent.click(back)
  expect(screen.getByTestId("model-auto")).toBeTruthy()
  unmount()
  render(<ModelPickerView value={{ ...defaultChoice(), model: "claude-cli/opus", pinned: true }} automatic models={models} accounts={accounts} onChange={vi.fn()} />)
  open()
  expect(screen.getByRole("searchbox")).toBeTruthy()
  expect(screen.getByRole("slider", { name: "Reasoning" })).toBeTruthy()
})

test("a model named with its full id gets the same note as its short id", () => {
  expect(noteOf("claude-cli/claude-sonnet-5-5", [model("claude-cli/claude-sonnet-5-5", { note: "Most efficient" })])).toBe("Balanced, everyday coding")
})

test("only the newest model of each family is current; a name with no version stays", () => {
  const named = [["opus", "Opus 5.6"], ["claude-opus-5-5", "Opus 5.5"], ["claude-opus-5", "Opus 5"], ["haiku", "Haiku 5.5"], ["sol", "GPT-6.9-Sol"], ["terra", "GPT-6.10 Terra"], ["sol-new", "GPT-6.10-Sol"], ["default", "Default"]] as const
  const list = named.map(([id, name]) => model(`claude-cli/${id}`, { name }))
  expect(byAge("claude-cli", named.map(([id]) => id), list)).toEqual({ current: ["opus", "haiku", "terra", "sol-new", "default"], older: ["claude-opus-5-5", "claude-opus-5", "sol"] })
})

test("older models wait under Other models, open when one of them is the choice", () => {
  const list = [model("claude-cli/opus", { name: "Opus 5.6" }), model("claude-cli/claude-opus-5-5", { name: "Opus 5.5" })]
  const { unmount } = render(<ModelPickerView value={{ ...defaultChoice(), model: "claude-cli/opus" }} models={list} accounts={accounts} onChange={vi.fn()} />)
  open()
  expect(screen.queryByRole("option", { name: /Opus 5\.5/ })).toBeNull()
  fireEvent.click(screen.getByRole("button", { name: "Other models" }))
  expect(screen.getByRole("option", { name: /Opus 5\.5/ })).toBeTruthy()
  unmount()
  render(<ModelPickerView value={{ ...defaultChoice(), model: "claude-cli/claude-opus-5-5" }} models={list} accounts={accounts} onChange={vi.fn()} />)
  open()
  expect(screen.getByRole("option", { name: /Opus 5\.5/, selected: true })).toBeTruthy()
})

test("with words of its own the button is an action, and it opens on who can answer, not on the one that failed", () => {
  const onChange = vi.fn()
  const accounts = [account("home", { loggedIn: false }), account("codex-default", { provider: "codex", isDefault: true })]
  const models = [model("claude-cli/sonnet", { available: false }), model("codex-cli/gpt-6.2-sol", { name: "GPT-6.2-Sol" })]
  render(<ModelPickerView label="Use another model" value={{ model: "claude-cli/sonnet", accountId: null, effort: null, pinned: true }} onChange={onChange} models={models} accounts={accounts} showEffort={false} />)
  fireEvent.click(screen.getByRole("button", { name: "Use another model" }))
  fireEvent.click(screen.getByRole("option", { name: /GPT-6\.2-Sol/ }))
  expect(onChange).toHaveBeenCalledWith({ model: "codex-cli/gpt-6.2-sol", accountId: null, effort: null, pinned: true })
})
