// "The person is here": the app tells the engine on each focus, at most every ten minutes. The engine learns when the
// day starts from it and starts the day's routines. Nothing polls.
export const EVERY_MS = 10 * 60 * 1000

/** Whether a ping is due at `now`: the first one always, then one every ten minutes. */
export const due = (last: number | undefined, now: number) => last === undefined || now - last >= EVERY_MS
