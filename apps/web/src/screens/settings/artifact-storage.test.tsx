import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"

const artifacts = vi.hoisted(() => ({ storage: vi.fn(), configureS3: vi.fn(), testS3: vi.fn(), activateStorage: vi.fn(), setPublicLinks: vi.fn() }))
vi.mock("../../engine.ts", () => ({ engine: { artifacts } }))

import { ArtifactStorageSettings } from "./artifact-storage.tsx"

const status = (over: Record<string, unknown> = {}) => ({ active: "disk", s3: null, migration: { state: "idle", target: null, moved: 0, reason: null }, publicLinks: false, ...over })
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

test("a member, who gets a 404, sees nothing", async () => {
  artifacts.storage.mockRejectedValue(new Error("404"))
  const { container } = render(<ArtifactStorageSettings />)
  await waitFor(() => expect(artifacts.storage).toHaveBeenCalled())
  expect(container.textContent).toBe("")
})

test("S3 can be used only after a passing test, and the secret leaves the page once saved", async () => {
  artifacts.storage.mockResolvedValue(status())
  artifacts.configureS3.mockResolvedValue(status({ s3: { endpoint: "https://s3.test", bucket: "b", region: "us-east-1", state: "untested" } }))
  artifacts.testS3.mockResolvedValue(status({ s3: { endpoint: "https://s3.test", bucket: "b", region: "us-east-1", state: "tested" } }))
  artifacts.activateStorage.mockResolvedValue(status({ active: "s3", migration: { state: "running", target: "s3", moved: 0, reason: null } }))
  render(<ArtifactStorageSettings />)
  const use = await screen.findByRole("button", { name: /Use S3|Usar S3/ })
  expect(use).toHaveProperty("disabled", true)
  const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  type(/Endpoint|Endereço/, "https://s3.test")
  type(/^Bucket/, "b")
  type(/Access key|chave de acesso/, "AK")
  type(/Secret|secreta/, "shh")
  fireEvent.click(screen.getByRole("button", { name: /Save|Salvar/ }))
  await waitFor(() => expect(artifacts.configureS3).toHaveBeenCalledWith({ endpoint: "https://s3.test", bucket: "b", region: undefined, accessKeyId: "AK", secretAccessKey: "shh" }))
  await waitFor(() => expect((screen.getByLabelText(/Secret|secreta/) as HTMLInputElement).value).toBe(""))
  fireEvent.click(screen.getByRole("button", { name: /Test|Testar/ }))
  await waitFor(() => expect(screen.getByRole("button", { name: /Use S3|Usar S3/ })).toHaveProperty("disabled", false))
  fireEvent.click(screen.getByRole("button", { name: /Use S3|Usar S3/ }))
  await waitFor(() => expect(artifacts.activateStorage).toHaveBeenCalledWith("s3"))
})
