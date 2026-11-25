import { expect, test } from "bun:test"
import { channelPolicy } from "./visibility.ts"

// Spec 030: what one person may do in a channel.
const ana = { personId: "ana", role: "owner" as const }
const rui = { personId: "rui", role: "member" as const }
const bia = { personId: "bia", role: "owner" as const }
const priv = { projectId: null, ownerId: "ana", visibility: "private" as const, people: [] }
const shared = { projectId: null, ownerId: "ana", visibility: "shared" as const, people: [ana, rui, bia] }

test("D5: only the requester decides in a shared channel; a routine's goes to its owners", () => {
  expect(channelPolicy(priv, "rui").mayDecide("ana")).toBe(true) // private: as before, whoever reaches it
  expect(channelPolicy(shared, "rui").mayDecide("rui")).toBe(true)
  expect(channelPolicy(shared, "ana").mayDecide("rui")).toBe(false) // even an owner doesn't answer for Rui
  expect(channelPolicy(shared, "bia").mayDecide(null)).toBe(true) // a routine: any owner of the channel
  expect(channelPolicy(shared, "rui").mayDecide(null)).toBe(false)
})

test("sees: a shared channel its people, a private one its creator", () => {
  expect(channelPolicy(shared, "rui").sees).toBe(true)
  expect(channelPolicy(shared, "eva").sees).toBe(false)
  expect(channelPolicy(priv, "ana").sees).toBe(true)
  expect(channelPolicy(priv, "rui").sees).toBe(false)
})

test("D7: owners manage a shared channel's worktrees; anyone in a private one", () => {
  expect(channelPolicy(shared, "bia").mayManageWorktrees).toBe(true)
  expect(channelPolicy(shared, "rui").mayManageWorktrees).toBe(false)
  expect(channelPolicy(priv, "ana").mayManageWorktrees).toBe(true)
  expect(channelPolicy(shared, "bia").isOwner).toBe(true)
})

test("people: an owner sets the list; a member may only leave", () => {
  expect(channelPolicy(shared, "ana").mayEditPeople([ana])).toBe(true)
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, bia])).toBe(true) // leaves
  expect(channelPolicy(shared, "rui").mayEditPeople([ana])).toBe(false) // also drops Bia
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, { ...bia, role: "member" }])).toBe(false) // changes a role
  expect(channelPolicy(shared, "rui").mayEditPeople([ana, rui, bia, { personId: "eva", role: "member" }])).toBe(false) // adds someone
  expect(channelPolicy(shared, "eva").mayEditPeople([ana, rui, bia])).toBe(false) // not in it
})
