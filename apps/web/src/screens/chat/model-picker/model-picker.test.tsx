import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { ModelPickerView } from "./index"
import { defaultChoice, entries, entryOf, modelName, pick, splitModel, takesEffort, triggerLabel, validId, type AccountLike, type ModelChoice, type ModelInfoLike } from "./rules"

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
  fireEvent.click(screen.getByTestId("model-option-home-sonnet"))
  expect(changed).toHaveBeenLastCalledWith({ model: "claude-cli/sonnet", accountId: null, effort: null, pinned: true })
  expect(screen.queryByRole("dialog")).toBeNull()
  open()
  fireEvent.click(screen.getByTestId("model-auto"))
  expect(changed).toHaveBeenLastCalledWith({ model: "claude-cli/opus", accountId: null, effort: null, pinned: false })
})

test("the reasoning level shows for Claude and Codex and changes the choice", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={defaultChoice()} models={models} accounts={accounts} onChange={changed} />)
  open()
  const slider = screen.getByRole("slider", { name: "Reasoning" }) as HTMLInputElement
  expect(slider.getAttribute("aria-valuetext")).toBe("Default")
  fireEvent.change(slider, { target: { value: "3" } })
  expect(changed).toHaveBeenCalledWith({ ...defaultChoice(), effort: "high" })
  fireEvent.change(slider, { target: { value: "4" } })
  expect(changed).toHaveBeenLastCalledWith({ ...defaultChoice(), effort: "max" })
})

test("the slider shows the chosen level and the first stop clears the effort", () => {
  const changed = vi.fn()
  render(<ModelPickerView value={{ ...defaultChoice(), effort: "medium" }} models={models} accounts={accounts} onChange={changed} />)
  open()
  const slider = screen.getByRole("slider") as HTMLInputElement
  expect(slider.value).toBe("2")
  expect(slider.getAttribute("aria-valuetext")).toBe("Medium")
  fireEvent.change(slider, { target: { value: "0" } })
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
