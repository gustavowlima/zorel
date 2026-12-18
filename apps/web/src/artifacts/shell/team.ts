// The team of this engine, asked once per page load: a local engine answers 404 and every artifact (and the list's
// avatars) would otherwise repeat that request into the console. A failure other than "no team" is not remembered.
import { engine } from "../../engine"

let asked: ReturnType<typeof engine.panels.team> | undefined

export function teamOnce() {
  asked ??= engine.panels.team().catch((error: unknown) => {
    asked = undefined
    throw error
  })
  return asked
}
