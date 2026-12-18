// This computer's interface preferences (the GPUI app's prefs file): kept in the page's storage, read by whoever draws.
// A blocked storage follows the defaults and loses the choice, as the language does.
import { read, write } from "../../platform/local-store"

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

const MOTION_OFF = "zorel.motionOff"
/** Micro-interactions and transitions are on unless the person turned them off. */
export const motionOn = (): boolean => read(MOTION_OFF) !== "1"
export const saveMotion = (on: boolean) => write(MOTION_OFF, on ? null : "1")
/** Marks the page so the stylesheet's rule stops every transition and animation (components.css, "motion"). */
export const applyMotion = (on = motionOn()) => { if (on) delete document.documentElement.dataset.motion; else document.documentElement.dataset.motion = "off" }

/** Endless motion (orbits, pulses, shimmers) rests while the window is in the background: html[data-away] pauses it. */
export function pauseWhenAway(): () => void {
  const root = document.documentElement
  const set = () => {
    if (document.hidden || !document.hasFocus()) root.dataset.away = ""
    else delete root.dataset.away
  }
  const events = ["focus", "blur"] as const
  for (const e of events) window.addEventListener(e, set)
  document.addEventListener("visibilitychange", set)
  set()
  return () => {
    for (const e of events) window.removeEventListener(e, set)
    document.removeEventListener("visibilitychange", set)
  }
}
