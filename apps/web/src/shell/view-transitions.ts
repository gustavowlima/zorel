// Every navigation of the router runs inside the browser's View Transitions API, so the screen cross-fades (the frame's
// <main> carries `view-transition-name: screen`). One place instead of `viewTransition` on each of the many links and `navigate` calls. Skipped when the
// person turned animations off (Settings › Appearance) or the browser has no API: the page then just changes.
// On a phone a new screen slides in from the right and Back slides it away: styles.css reads `data-go` on the root.
type Navigable = { navigate: (to: never, opts?: { viewTransition?: boolean }) => Promise<void> }

const go = (how: "push" | "back" | "still") => {
  document.documentElement.dataset.go = how
}

/** Whether a navigation leaves the screen: one that only changes the query (a tab, an open task) or replaces the entry stays. */
function leaves(to: unknown, opts?: { replace?: boolean }): boolean {
  const path = typeof to === "string" ? to.split("?")[0] : (to as { pathname?: string } | null)?.pathname
  return !opts?.replace && !!path && path !== (window.location.hash.slice(1).split("?")[0] || "/")
}

export function withViewTransitions<R extends Navigable>(router: R): R {
  const navigate = router.navigate.bind(router) as (to: unknown, opts?: { viewTransition?: boolean }) => Promise<void>
  const supported = typeof document !== "undefined" && "startViewTransition" in document
  router.navigate = ((to: unknown, opts?: { viewTransition?: boolean; replace?: boolean }) => {
    if (typeof to === "number" || !supported || document.documentElement.dataset.motion === "off") return navigate(to, opts)
    go(leaves(to, opts) ? "push" : "still")
    return navigate(to, { viewTransition: true, ...opts })
  }) as R["navigate"]
  // Before the router hears it (capture). A swipe the browser already animated is not animated again.
  if (supported) window.addEventListener("popstate", (event) => go(event.hasUAVisualTransition ? "still" : "back"), { capture: true })
  return router
}
