import { describe, expect, test } from "vitest"
import { deliveryOf, deliveryPatch, freshDelivery, needsPage } from "./delivery"

describe("delivery", () => {
  test("a routine's settings read back and become its patch", () => {
    const d = deliveryOf({ tell: "brief", delivery: { channels: ["page", "notify"], pageId: "p1", connectors: [] }, urgent: true, lookFirst: true, runIn: "chat", runChatId: "c1" })
    expect(d).toMatchObject({ tell: "brief", page: "p1", runIn: "chat", runChat: "c1" })
    // Channels keep the picker's order; look first only counts for a routine that runs on what comes from outside.
    expect(deliveryPatch(d, false)).toEqual({ tell: "brief", delivery: { channels: ["notify", "page"], pageId: "p1" }, urgent: true, lookFirst: false, runIn: "chat", runChatId: "c1" })
    expect(deliveryPatch(d, true).lookFirst).toBe(true)
  })

  test("a page without a page, or a chat without the chat, is waited for", () => {
    expect(needsPage(freshDelivery())).toBe(false)
    expect(needsPage({ ...freshDelivery(), channels: ["page"] })).toBe(true)
    expect(needsPage({ ...freshDelivery(), runIn: "chat" })).toBe(true)
    expect(deliveryPatch({ ...freshDelivery(), runIn: "own", runChat: "x" }, false).runChatId).toBeNull()
  })

  test("an unknown tell or place falls back to the engine's defaults", () => {
    expect(deliveryOf({ tell: "weird", delivery: { channels: [] }, urgent: false, lookFirst: false, runIn: "nowhere" })).toMatchObject({ tell: "something", runIn: "own" })
  })
})
