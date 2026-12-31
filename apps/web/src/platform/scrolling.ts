/** Marks what is scrolling, for as long as it moves and a moment more: its scrollbar shows only then (styles.css). */
const REST_MS = 900

export function markScrolling() {
  const timers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
  document.addEventListener("scroll", ({ target }) => {
    if (!(target instanceof Element)) return
    clearTimeout(timers.get(target))
    target.setAttribute("data-scrolling", "")
    timers.set(target, setTimeout(() => target.removeAttribute("data-scrolling"), REST_MS))
  }, { capture: true, passive: true })
}
