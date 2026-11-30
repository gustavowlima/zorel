// This computer's interface preferences (the GPUI app's prefs file): kept in the page's storage, read by whoever draws.
// A blocked storage follows the defaults and loses the choice, as the language does.
const read = (key: string): string | null => {
  try {
    return globalThis.localStorage?.getItem(key) ?? null
  } catch {
    return null
  }
}
const write = (key: string, value: string | null) => {
  try {
    if (value === null) globalThis.localStorage?.removeItem(key)
    else globalThis.localStorage?.setItem(key, value)
  } catch {
    // Storage blocked: the choice applies for this run only.
  }
}

const ACCENT = "zorel.accent"
const LIVE_STEPS_FOLDED = "zorel.liveStepsFolded"
const KEEP_AWAKE = "zorel.keepAwake"

/** The action colour as `#rrggbb`, or "" for the default blue. */
export const savedAccent = (): string => read(ACCENT) ?? ""
export const saveAccent = (hex: string) => write(ACCENT, hex || null)
/** Steps of a working agent are listed under its reply (false) or folded to the current one (true). */
export const liveStepsFolded = (): boolean => read(LIVE_STEPS_FOLDED) === "1"
export const saveLiveStepsFolded = (folded: boolean) => write(LIVE_STEPS_FOLDED, folded ? "1" : null)
export const keepAwake = (): boolean => read(KEEP_AWAKE) === "1"
export const saveKeepAwake = (on: boolean) => write(KEEP_AWAKE, on ? "1" : null)
