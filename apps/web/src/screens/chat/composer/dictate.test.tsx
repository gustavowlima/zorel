import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { MessageBox } from "./message-box"

const { meetings, voice } = vi.hoisted(() => ({
  meetings: { dictation: vi.fn(), dictate: vi.fn(), downloadSpeechModel: vi.fn() },
  voice: { startRecording: vi.fn(), noVoice: vi.fn(() => "denied") }
}))
vi.mock("../../../engine", () => ({ engine: { meetings } }))
vi.mock("./voice", () => voice)

const model = (id: string, more = {}) => ({ id, sizeMb: 100, installed: false, downloading: false, progress: null, failed: false, cloud: false, ...more })
const recording = { level: () => 0.5, stop: vi.fn(async () => "AAAA"), cancel: vi.fn() }
const mic = () => screen.getByRole("button", { name: "Dictate" })
const box = () => screen.getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement
const show = () => render(<MessageBox placeholder="Message" onSubmit={() => undefined} />)

beforeEach(() => {
  vi.clearAllMocks()
  meetings.dictation.mockResolvedValue({ ready: true, canDownload: true, models: [model("parakeet-v3", { installed: true })] })
  meetings.dictate.mockResolvedValue({ text: "bom dia" })
  voice.startRecording.mockResolvedValue(recording)
})
afterEach(cleanup)

test("what was said goes where the cursor is, and Send waits meanwhile", async () => {
  show()
  fireEvent.change(box(), { target: { value: "Oi, equipe" } })
  box().setSelectionRange(3, 3)
  fireEvent.click(mic())
  const finish = await screen.findByRole("button", { name: "Write what I said" })
  expect(screen.queryByRole("button", { name: "Send" })).toBeNull()
  fireEvent.click(finish)
  await waitFor(() => expect(box().value).toBe("Oi, bom dia equipe"))
  expect(meetings.dictate).toHaveBeenCalledWith("AAAA")
  expect(screen.getByRole("button", { name: "Send" })).toBeTruthy()
})

test("Escape discards the recording, and leaving the screen closes the microphone", async () => {
  const { unmount } = show()
  fireEvent.click(mic())
  await screen.findByRole("button", { name: "Write what I said" })
  fireEvent.keyDown(box(), { key: "Escape" })
  expect(recording.cancel).toHaveBeenCalledTimes(1)
  expect(meetings.dictate).not.toHaveBeenCalled()
  fireEvent.click(mic())
  await screen.findByRole("button", { name: "Write what I said" })
  unmount()
  expect(recording.cancel).toHaveBeenCalledTimes(2)
})

test("two quick presses open one microphone", async () => {
  show()
  fireEvent.click(mic())
  fireEvent.click(mic())
  await screen.findByRole("button", { name: "Write what I said" })
  expect(voice.startRecording).toHaveBeenCalledTimes(1)
})

test("nothing heard and a blocked microphone are said under the box", async () => {
  meetings.dictate.mockResolvedValue({ text: "" })
  show()
  fireEvent.click(mic())
  fireEvent.click(await screen.findByRole("button", { name: "Write what I said" }))
  await screen.findByText(/didn't hear anything/)
  voice.startRecording.mockRejectedValue(new Error("no"))
  fireEvent.click(mic())
  await screen.findByText(/microphone is blocked/)
})

test("without a model the microphone offers the download, shows how far it is, and then listens", async () => {
  const state = (more = {}) => ({ ready: false, canDownload: true, models: [model("parakeet-v3", more), model("whisper-turbo"), model("whisper-base")] })
  meetings.dictation.mockResolvedValue(state())
  show()
  fireEvent.click(mic())
  const items = await screen.findAllByRole("menuitem")
  expect(items.map((item) => item.textContent)).toEqual([expect.stringContaining("Parakeet v3"), expect.stringContaining("Whisper Base")])
  expect(voice.startRecording).not.toHaveBeenCalled()
  meetings.dictation.mockResolvedValue(state({ downloading: true, progress: 0.42 }))
  await act(async () => void fireEvent.click(items[0]!))
  expect(meetings.downloadSpeechModel).toHaveBeenCalledWith("parakeet-v3")
  await screen.findByRole("button", { name: "Downloading the voice model, 42%", hidden: true })
  meetings.dictation.mockResolvedValue({ ready: true, canDownload: true, models: [model("parakeet-v3", { installed: true })] })
  await screen.findByText(/Ready to dictate/, {}, { timeout: 3000 })
  fireEvent.click(mic())
  await screen.findByRole("button", { name: "Write what I said" })
})

test("who can't download is told whom to ask", async () => {
  meetings.dictation.mockResolvedValue({ ready: false, canDownload: false, models: [model("parakeet-v3")] })
  show()
  fireEvent.click(mic())
  await screen.findByText(/ask an administrator/)
  expect(screen.queryByRole("menu")).toBeNull()
})
