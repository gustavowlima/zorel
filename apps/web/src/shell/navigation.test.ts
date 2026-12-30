import { expect, test } from "vitest"
import { routes } from "../routes"
import { chatOf, homeProjectOf, paths, PLACES, placeOf } from "./navigation"

test("every place opens a screen the route registry has", () => {
  const registered = routes.map((r) => r.path.replace(/\/(\*|:.*)$/, ""))
  for (const place of PLACES.filter((p) => p.path !== "")) expect(registered).toContain(place.path)
})

test("every place is marked open on its own screen, and on its inner pages", () => {
  for (const place of PLACES) expect(placeOf(`/${place.path}`, "")).toBe(place.inside ?? place.id)
  expect(placeOf("/agents/abc", "")).toBe("nav-agents")
  expect(placeOf("/chat/c1", "")).toBe("nav-chats")
  expect(placeOf("/projects/p1", "")).toBe("nav-chats") // one place for a project and its chats
})

test("a project's new chat belongs to Chats, not to Home", () => {
  expect(placeOf("/", "?project=p1")).toBe("nav-chats")
  expect(placeOf("/", "")).toBe("nav-home")
})

test("paths round-trip the chat, the project and the message jumped to", () => {
  expect(chatOf(paths.chat("c1"))).toBe("c1")
  expect(paths.chat("c1", "m 1")).toBe("/chat/c1?at=m%201")
  expect(homeProjectOf("/", "?project=p1")).toBe("p1")
  expect(homeProjectOf("/tasks", "?project=p1")).toBeUndefined()
  expect(paths.home("p1")).toBe("/?project=p1")
})
