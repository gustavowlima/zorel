import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, expect, test, vi } from "vitest"
import MeetingSettings from "./meetings"

const checkBrowser = vi.hoisted(() => vi.fn())
const state = vi.hoisted(() => ({ speechModels: [] as unknown[], speechModel: "parakeet-v3", openRouterModel: null as string | null }))
const setKey = vi.hoisted(() => vi.fn(async () => undefined))
const api = vi.hoisted(() => ({
  setOpenRouterModel: vi.fn(async () => undefined), downloadSpeechModel: vi.fn(async () => undefined), removeSpeechModel: vi.fn(async () => undefined), setSpeechModel: vi.fn(async () => undefined) }))
vi.mock("../../engine", () => ({
  engine: {
    changes: () => () => {},
    settings: { setKey },
    composer: { models: async () => [], accounts: async () => [] },
    meetings: { settings: async () => ({ enabled: true, canEdit: true, accountConfigured: false, speechModel: state.speechModel, speechModels: state.speechModels, summaryModel: null, openRouterModel: state.openRouterModel }), checkBrowser, openRouterAudioModels: async () => [{ id: "g/flash-lite", name: "Flash Lite", audioPrice: 0.3, recommended: true }, { id: "v/other", name: "Other", audioPrice: null }], ...api }
  }
}))

afterEach(cleanup)

test("checking the browser displays a dismissible success toast", async () => {
  setLocale("en")
  checkBrowser.mockResolvedValueOnce({ status: "ready" })
  render(<MeetingSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Check browser" }))
  const toast = within(await screen.findByRole("status"))
  expect(toast.getByText("Browser ready")).toBeTruthy()
  fireEvent.click(toast.getByRole("button", { name: "Close" }))
  expect(screen.queryByText("Browser ready")).toBeNull()
})

test("checking the browser displays a failure toast", async () => {
  setLocale("en")
  checkBrowser.mockRejectedValueOnce(new Error("offline"))
  render(<MeetingSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Check browser" }))
  expect((await screen.findByRole("alert")).textContent).toContain("Couldn't check the meeting bot browser.")
})

const model = (id: string, extra: object) => ({ id, sizeMb: 100, installed: false, downloading: false, ...extra })

test("the speech model is a selector with its download, progress and delete beside it", async () => {
  setLocale("en")
  state.speechModel = "whisper-base"
  state.speechModels = [model("parakeet-v3", { installed: true }), model("whisper-base", {})]
  const view = render(<MeetingSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Download Whisper Base" }))
  expect(api.downloadSpeechModel).toHaveBeenCalledWith("whisper-base")
  view.unmount()

  state.speechModels = [model("parakeet-v3", { installed: true }), model("whisper-base", { downloading: true, progress: 0.42 })]
  const downloading = render(<MeetingSettings />)
  expect((await screen.findByRole("meter")).getAttribute("aria-valuenow")).toBe("42")
  expect(screen.getByText("42%")).toBeTruthy()
  downloading.unmount()

  state.speechModels = [model("parakeet-v3", { installed: true }), model("whisper-base", { installed: true })]
  render(<MeetingSettings />)
  fireEvent.click(await screen.findByRole("button", { name: "Delete Whisper Base" }))
  expect(api.removeSpeechModel).toHaveBeenCalledWith("whisper-base")
  fireEvent.click(screen.getByRole("button", { name: /Transcription model/ }))
  fireEvent.click(await screen.findByRole("option", { name: /Parakeet v3/ }))
  expect(api.setSpeechModel).toHaveBeenCalledWith("parakeet-v3")
})

test("the OpenRouter option has no download, warns that audio leaves the server, and asks for a key when missing", async () => {
  setLocale("en")
  state.speechModel = "openrouter"
  state.speechModels = [model("parakeet-v3", { installed: true }), model("openrouter", { installed: true, cloud: true, sizeMb: 0 })]
  const view = render(<MeetingSettings />)
  expect((await screen.findByText(/sent to OpenRouter/)).textContent).toContain("your OpenRouter key")
  expect(screen.queryByRole("button", { name: /Download|Delete/ })).toBeNull()
  view.unmount()

  state.speechModels = [model("parakeet-v3", { installed: true }), model("openrouter", { installed: false, cloud: true, sizeMb: 0 })]
  render(<MeetingSettings />)
  expect(await screen.findByText("Add your OpenRouter key in Settings first.")).toBeTruthy()
  fireEvent.click(screen.getByRole("button", { name: "Set up OpenRouter" }))
  const dialog = await screen.findByRole("dialog")
  fireEvent.change(within(dialog).getByLabelText(/OpenRouter/, { selector: "input" }), { target: { value: " sk-or-test " } })
  fireEvent.click(within(dialog).getByRole("button", { name: "Save" }))
  await waitFor(() => expect(setKey).toHaveBeenCalledWith("OPENROUTER_API_KEY", "sk-or-test"))
})

test("with the OpenRouter key set, a model must be chosen: the recommended one is offered, not assumed", async () => {
  setLocale("en")
  state.speechModel = "openrouter"
  state.openRouterModel = null
  state.speechModels = [model("parakeet-v3", { installed: true }), model("openrouter", { installed: true, cloud: true, sizeMb: 0 })]
  const view = render(<MeetingSettings />)
  expect((await screen.findAllByText("Choose a model to transcribe with.")).length).toBeGreaterThan(0)
  expect(api.setOpenRouterModel).not.toHaveBeenCalled()
  fireEvent.click(await screen.findByRole("button", { name: "Use the recommended" }))
  expect(api.setOpenRouterModel).toHaveBeenCalledWith("g/flash-lite")
  view.unmount()

  state.openRouterModel = "gone/model"
  render(<MeetingSettings />)
  expect(await screen.findByText("This model is no longer in OpenRouter's catalog. Choose another.")).toBeTruthy()
  state.openRouterModel = null
})

test("the summary model reads Automatic when none is chosen, not an empty trigger", async () => {
  setLocale("en")
  render(<MeetingSettings />)
  const row = (await screen.findByText("Summary model")).closest(".zr-set-row") as HTMLElement
  expect(within(row).getByText("Automatic")).toBeTruthy()
})
