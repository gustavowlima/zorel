// The number formats a cell can show (the names; how each draws is format.ts).
export const FORMATS = ["general", "number", "currency", "percent", "date", "text"] as const
export type Format = (typeof FORMATS)[number]
