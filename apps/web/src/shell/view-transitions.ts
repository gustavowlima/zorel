// Every navigation of the router runs inside the browser's View Transitions API, so the screen cross-fades (the frame's
// <main> carries `view-transition-name: screen`). One place instead of `viewTransition` on each of the many links and `navigate` calls. Skipped when the
// person turned animations off (Settings › Appearance) or the browser has no API: the page then just changes.
type Navigable = { navigate: (to: never, opts?: { viewTransition?: boolean }) => Promise<void> }

export function withViewTransitions<R extends Navigable>(router: R): R {
  const navigate = router.navigate.bind(router) as (to: unknown, opts?: { viewTransition?: boolean }) => Promise<void>
  const supported = typeof document !== "undefined" && "startViewTransition" in document
  router.navigate = ((to: unknown, opts?: { viewTransition?: boolean }) =>
    typeof to === "number" || !supported || document.documentElement.dataset.motion === "off" ? navigate(to, opts) : navigate(to, { viewTransition: true, ...opts })) as R["navigate"]
  return router
}
