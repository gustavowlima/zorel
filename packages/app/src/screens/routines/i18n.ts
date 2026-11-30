// A catalog key built from a part that is data (a kind, a state, a trigger): the keys are checked by the catalog's own
// test and by the dynamic-key table in i18n.test.ts, not by the compiler.
import { t, type MessageKey } from "@zorel/i18n"

export const tk = (key: string, params?: Record<string, string | number>): string => t(key as MessageKey, params)
