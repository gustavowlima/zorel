// The function table: one lookup, merged from one module per family. A function is added by an entry here.
import { DATES } from "./date.ts"
import type { Fn, LazyFn } from "./helpers.ts"
import { LAZY, LOGIC } from "./logic.ts"
import { LOOKUP } from "./lookup.ts"
import { MATH } from "./math.ts"
import { STATS } from "./stats.ts"
import { TEXTFN } from "./text.ts"

export const FUNCTIONS: Record<string, Fn> = { ...MATH, ...STATS, ...LOGIC, ...TEXTFN, ...DATES, ...LOOKUP }
export const LAZY_FUNCTIONS: Record<string, LazyFn> = LAZY
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(LAZY_FUNCTIONS)]
