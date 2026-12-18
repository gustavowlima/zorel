// Test only. Records every route the router is given. Import it FIRST in a test file, so the patch is in place before
// any module builds a router. The server registers its routes lazily, after the listener answers, so a test reads
// `settledRoutes()`, which waits until the count stops growing.
import * as FindMyWay from "effect/http/FindMyWay"

const registered: Array<[string, string]> = []
const proto = Object.getPrototypeOf(FindMyWay.make()) as Record<string, (...args: unknown[]) => unknown>
const on = proto._on!
proto._on = function (this: unknown, method: unknown, path: unknown, ...rest: unknown[]) {
  registered.push([String(method), String(path)])
  return on.call(this, method, path, ...rest)
}

export const settledRoutes = async () => {
  let n = -1
  while (n !== registered.length || n === 0) {
    n = registered.length
    await Bun.sleep(100)
  }
  return registered
}
