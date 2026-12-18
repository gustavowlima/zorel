// The header's search field asks the open editor to show its find bar: the editor listens (useFindShortcut) and opens it, the same as Mod+F.
const bus = new EventTarget()

export const requestFind = () => bus.dispatchEvent(new Event("find"))
export const onFindRequest = (run: () => void) => {
  bus.addEventListener("find", run)
  return () => bus.removeEventListener("find", run)
}
