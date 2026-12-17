// Option colours are design-system palette tokens (the same ids sheets and boards use), never raw hex.
import { PALETTE_IDS } from "@zorel/contracts/sheet"

export const OPTION_COLORS: readonly string[] = PALETTE_IDS
export const isOptionColor = (c: unknown): c is string => typeof c === "string" && OPTION_COLORS.includes(c)
/** The colour a new option gets when none is given: rotates through the palette (gray is kept for "no meaning"). */
export const nextColor = (taken: number): string => OPTION_COLORS[(taken % (OPTION_COLORS.length - 1)) + 1]!
