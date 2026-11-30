import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { setLocale } from "@zorel/i18n"
import { afterEach, beforeEach, expect, test, vi } from "vitest"

const engine = vi.hoisted(() => ({ workspaces: { createChannel: vi.fn() } }))
vi.mock("../engine", () => ({ engine }))

import { ChannelNewDialog, channelRequest, suggested } from "./channel-new"
import { agent, chat, project, Shell } from "./test-support"

setLocale("en")
afterEach(cleanup)
beforeEach(() => engine.workspaces.createChannel.mockReset().mockResolvedValue({ chat: { id: "new" }, titled: true }))

const data = { agents: [agent("a1", "Atlas"), agent("a2", "Vera")], chats: [chat("c", "x", { agentIds: ["a2"] })], projects: [project("p1", "Apotek")] }

test("the request carries people only for a shared channel that has some", () => {
  expect(channelRequest(["a"], "m", null, true, ["u1"])).toEqual({ projectId: null, model: "m", agentIds: ["a"], people: ["u1"] })
  expect(channelRequest(["a"], "m", "p", false, ["u1"])).toEqual({ projectId: "p", model: "m", agentIds: ["a"] })
  expect("people" in channelRequest([], "m", null, true, [])).toBe(false)
})

test("outside a project the agent used last is suggested", () => {
  expect(suggested(data.agents, [], data.chats, data.projects, null)).toEqual(["a2"])
})

test("creating names the channel, starts with the suggested agent and opens it", async () => {
  const onOpened = vi.fn()
  render(<Shell data={data}><ChannelNewDialog onClose={() => {}} onOpened={onOpened} /></Shell>)
  expect(screen.getByText(/On this computer channels are private/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Plan" } })
  fireEvent.click(screen.getByRole("button", { name: "Create channel" }))
  await waitFor(() => expect(onOpened).toHaveBeenCalledWith("new"))
  expect(engine.workspaces.createChannel).toHaveBeenCalledWith("Plan", { projectId: null, model: "claude-cli/a2", agentIds: ["a2"] })
})

test("with no agent it cannot be created and says why", () => {
  render(<Shell data={{ ...data, agents: [] }}><ChannelNewDialog onClose={() => {}} onOpened={() => {}} /></Shell>)
  expect((screen.getByRole("button", { name: "Create channel" }) as HTMLButtonElement).disabled).toBe(true)
  expect(screen.getByText("There is no agent to answer in it yet.")).toBeTruthy()
})

test("a failure is said and the dialog stays", async () => {
  engine.workspaces.createChannel.mockRejectedValueOnce(new Error("down"))
  render(<Shell data={data}><ChannelNewDialog onClose={() => {}} onOpened={() => {}} /></Shell>)
  fireEvent.click(screen.getByRole("button", { name: "Create channel" }))
  expect((await screen.findByRole("alert")).textContent).toBe("Couldn't create the channel.")

})

test("on a team server it asks who takes part and sends the members", async () => {
  render(<Shell data={data}><ChannelNewDialog people={[{ id: "me", name: "Me" }, { id: "u1", name: "Bia" }]} me="me" onClose={() => {}} onOpened={() => {}} /></Shell>)
  fireEvent.click(screen.getByRole("radio", { name: "Add members" }))
  expect(screen.queryByRole("checkbox", { name: "Me" })).toBeNull()
  fireEvent.click(screen.getByRole("checkbox", { name: "Bia" }))
  fireEvent.click(screen.getByRole("button", { name: "Create channel" }))
  await waitFor(() => expect(engine.workspaces.createChannel).toHaveBeenCalled())
  expect(engine.workspaces.createChannel.mock.calls[0]![1]).toMatchObject({ people: ["u1"] })
})
