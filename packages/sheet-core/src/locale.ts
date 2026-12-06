// Locale layer: pt-BR shows and accepts Portuguese function names (with or without accents), `;` between arguments and
// the decimal comma. English is canonical. Names are looked up in tables, never chained conditions.
import type { ErrorCode } from "./types.ts"

export type Locale = "en" | "pt-BR"
export const LOCALES: Record<Locale, { argSep: string; decimal: string; thousands: string }> = {
  en: { argSep: ",", decimal: ".", thousands: "," },
  "pt-BR": { argSep: ";", decimal: ",", thousands: "." }
}

/** canonical English name -> pt-BR name. Every function of the engine has an entry (a contract test checks it). */
export const PT_FUNCTIONS: Record<string, string> = {
  SUM: "SOMA", AVERAGE: "MÉDIA", MIN: "MÍNIMO", MAX: "MÁXIMO", COUNT: "CONT.NÚM", COUNTA: "CONT.VALORES",
  COUNTBLANK: "CONTAR.VAZIO", IF: "SE", IFS: "SES", AND: "E", OR: "OU", NOT: "NÃO", IFERROR: "SEERRO", IFNA: "SENÃODISP",
  ROUND: "ARRED", ROUNDUP: "ARREDONDAR.PARA.CIMA", ROUNDDOWN: "ARREDONDAR.PARA.BAIXO", TRUNC: "TRUNCAR", INT: "INT",
  ABS: "ABS", MOD: "MOD", POWER: "POTÊNCIA", SQRT: "RAIZ", CEILING: "TETO", FLOOR: "ARREDMULTB", SIGN: "SINAL",
  PRODUCT: "MULT", SUMIF: "SOMASE", SUMIFS: "SOMASES", COUNTIF: "CONT.SE", COUNTIFS: "CONT.SES", AVERAGEIF: "MÉDIASE",
  MAXIFS: "MÁXIMOSES", MINIFS: "MÍNIMOSES", MEDIAN: "MED", MODE: "MODO", STDEV: "DESVPAD", VAR: "VAR", LARGE: "MAIOR",
  SMALL: "MENOR", RANK: "ORDEM", VLOOKUP: "PROCV", HLOOKUP: "PROCH", XLOOKUP: "PROCX", INDEX: "ÍNDICE", MATCH: "CORRESP",
  CHOOSE: "ESCOLHER", CONCAT: "CONCAT", CONCATENATE: "CONCATENAR", TEXTJOIN: "UNIRTEXTO", LEFT: "ESQUERDA",
  RIGHT: "DIREITA", MID: "EXT.TEXTO", LEN: "NÚM.CARACT", UPPER: "MAIÚSCULA", LOWER: "MINÚSCULA", PROPER: "PRI.MAIÚSCULA",
  TRIM: "ARRUMAR", SUBSTITUTE: "SUBSTITUIR", REPLACE: "MUDAR", FIND: "PROCURAR", SEARCH: "LOCALIZAR", REPT: "REPT",
  TEXT: "TEXTO", VALUE: "VALOR", EXACT: "EXATO", CHAR: "CARACT", CODE: "CÓDIGO", TODAY: "HOJE", NOW: "AGORA", DATE: "DATA",
  YEAR: "ANO", MONTH: "MÊS", DAY: "DIA", WEEKDAY: "DIA.DA.SEMANA", EDATE: "DATAM", EOMONTH: "FIMMÊS", DATEDIF: "DATADIF",
  DAYS: "DIAS", RAND: "ALEATÓRIO", RANDBETWEEN: "ALEATÓRIOENTRE", ISBLANK: "ÉCÉL.VAZIA", ISNUMBER: "ÉNÚM",
  ISTEXT: "ÉTEXTO", ISERROR: "ÉERRO", ISNA: "É.NÃO.DISP", TRUE: "VERDADEIRO", FALSE: "FALSO", PI: "PI", EXP: "EXP",
  LN: "LN", LOG: "LOG", LOG10: "LOG10", SUMPRODUCT: "SOMARPRODUTO", ROWS: "LINS", COLUMNS: "COLS", N: "N", NA: "NÃO.DISP"
}

export const PT_ERRORS: Record<ErrorCode, string> = {
  "#REF!": "#REF!", "#DIV/0!": "#DIV/0!", "#VALUE!": "#VALOR!", "#NAME?": "#NOME?", "#N/A": "#N/D", "#CALC!": "#CALC!", "#NUM!": "#NÚM!"
}

/** Uppercase without accents: "média" and "MEDIA" are the same name. */
export const normName = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toUpperCase()

const toCanonical = new Map<string, string>()
for (const [en, pt] of Object.entries(PT_FUNCTIONS)) {
  toCanonical.set(normName(en), en)
  toCanonical.set(normName(pt), en)
}
const errorNames = new Map<string, ErrorCode>()
for (const [code, pt] of Object.entries(PT_ERRORS)) {
  errorNames.set(normName(code), code as ErrorCode)
  errorNames.set(normName(pt), code as ErrorCode)
}

/** Canonical English name of a typed function name (either language is accepted), or the uppercase text if unknown. */
export const functionToCanonical = (name: string) => toCanonical.get(normName(name)) ?? normName(name)
export const functionToLocal = (canonical: string, locale: Locale) => (locale === "en" ? canonical : (PT_FUNCTIONS[canonical] ?? canonical))
export const errorFromText = (s: string): ErrorCode | undefined => errorNames.get(normName(s))
export const errorToLocal = (code: ErrorCode, locale: Locale) => (locale === "en" ? code : PT_ERRORS[code])
export const boolToLocal = (b: boolean, locale: Locale) => functionToLocal(b ? "TRUE" : "FALSE", locale)
