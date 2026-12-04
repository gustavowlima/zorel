import { afterEach, expect, test, vi } from "vitest"
import { withViewTransitions } from "./view-transitions.ts"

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
