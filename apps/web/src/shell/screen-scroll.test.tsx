import { act, render, screen } from "@testing-library/react"
import { createMemoryRouter, Outlet, RouterProvider } from "react-router"
import { expect, test } from "vitest"
import { useScreenScroll } from "./screen-scroll"

function Frame() {
  return <main {...useScreenScroll()}><Outlet /></main>
}

test("a new screen opens at the top, Back finds the last one where it was, and a tab stays put", async () => {
  const router = createMemoryRouter([{ element: <Frame />, children: [{ path: "*", element: <p>page</p> }] }], { initialEntries: ["/projects"] })
  render(<RouterProvider router={router} />)
  const main = screen.getByRole("main")
  const scrollTo = (top: number) => act(() => { main.scrollTop = top; main.dispatchEvent(new Event("scroll")) })
  scrollTo(260)
  await act(() => router.navigate("/projects?tab=team"))
  expect(main.scrollTop).toBe(260)
  await act(() => router.navigate("/chat/1"))
  expect(main.scrollTop).toBe(0)
  await act(() => router.navigate(-1))
  expect(main.scrollTop).toBe(260)
})
