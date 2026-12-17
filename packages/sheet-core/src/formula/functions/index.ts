// The function table: one lookup, merged from one module per family. A function is added by an entry here.
import { DATES } from "./date"
import type { Fn, LazyFn } from "./helpers"
import { LAZY, LOGIC } from "./logic"
import { LOOKUP } from "./lookup"
import { MATH } from "./math"
import { STATS } from "./stats"
import { TEXTFN } from "./text"

export const FUNCTIONS: Record<string, Fn> = { ...MATH, ...STATS, ...LOGIC, ...TEXTFN, ...DATES, ...LOOKUP }
export const LAZY_FUNCTIONS: Record<string, LazyFn> = LAZY
export const FUNCTION_NAMES = [...Object.keys(FUNCTIONS), ...Object.keys(LAZY_FUNCTIONS)]
