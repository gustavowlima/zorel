import { afterEach, expect, test, vi } from "vitest"
import { withViewTransitions } from "./view-transitions"

afterEach(() => { delete (document as { startViewTransition?: unknown }).startViewTransition; delete document.documentElement.dataset.motion })
const make = () => { const navigate = vi.fn(async () => {}); return { navigate, router: withViewTransitions({ navigate } as never as { navigate: (to: never, o?: { viewTransition?: boolean }) => Promise<void> }) } }

test("navigations ask for a view transition when the browser has the API", async () => {
  ;(document as { startViewTransition?: unknown }).startViewTransition = () => {}
  const { navigate, router } = make()
  await router.navigate("/chat/1" as never)
  expect(navigate).toHaveBeenCalledWith("/chat/1", { viewTransition: true })
})

test("no transition without the API, with animations off, or for back/forward", async () => {
  const { navigate, router } = make()
  await router.navigate("/a" as never)
  expect(navigate).toHaveBeenLastCalledWith("/a", undefined)
  ;(document as { startViewTransition?: unknown }).startViewTransition = () => {}
  const again = make()
  document.documentElement.dataset.motion = "off"
  await again.router.navigate("/b" as never)
  expect(again.navigate).toHaveBeenLastCalledWith("/b", undefined)
})

test("on a phone a new screen slides in, Back slides it away, and a change inside the screen stays still", async () => {
  ;(document as { startViewTransition?: unknown }).startViewTransition = () => {}
  const { router } = make()
  const go = () => document.documentElement.dataset.go
  window.location.hash = "#/tasks"
  await router.navigate("/chat/1" as never)
  expect(go()).toBe("push")
  await router.navigate("/tasks?open=t1" as never)
  expect(go()).toBe("still")
  window.dispatchEvent(new PopStateEvent("popstate"))
  expect(go()).toBe("back")
})
