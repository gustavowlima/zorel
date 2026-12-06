// One table test per function family; every case also runs in pt-BR (display text -> parse back -> same value).
import { describe, expect, test } from "bun:test"
import { FUNCTION_NAMES } from "./formula/functions/index.ts"
import { PT_FUNCTIONS } from "./locale.ts"
import { book, calc, NOW } from "./test-helpers.ts"
import { toDisplay, toCanonical } from "./workbook.ts"
import { err, type CellValue, type Value } from "./types.ts"

const DATA: Record<string, CellValue> = {
  A1: 10, A2: 20, A3: 30, A4: 40, A5: 50,
  B1: "x", B2: "y", B3: "x", B4: "z", B5: "x",
  C1: "hello world", D1: 3,
  F1: "a", G1: 1, F2: "b", G2: 2, F3: "c", G3: 3,
  H1: 1, I1: "one", H2: 2, I2: "two", H3: 3, I3: "three",
  J1: "p", K1: "q", L1: "r", J2: 1, K2: 2, L2: 3
}

type Case = [string, Value | ((v: Value) => boolean)]

const FAMILIES: Record<string, Case[]> = {
  math: [
    ["SUM(A1:A5)", 150], ["SUM(A1:A2,5)", 35], ["SUM(B1:B5)", 0], ["PRODUCT(2,3,4)", 24], ["ABS(-3)", 3],
    ["ROUND(2.5,0)", 3], ["ROUND(-2.5,0)", -3], ["ROUND(1.005,2)", 1.01], ["ROUNDUP(2.1,0)", 3], ["ROUNDDOWN(2.9,0)", 2],
    ["TRUNC(-2.9)", -2], ["INT(-2.5)", -3], ["MOD(10,3)", 1], ["MOD(-1,3)", 2], ["MOD(1,0)", err("#DIV/0!")],
    ["POWER(2,10)", 1024], ["SQRT(16)", 4], ["SQRT(-1)", err("#NUM!")], ["CEILING(2.1,0.5)", 2.5], ["FLOOR(2.7,0.5)", 2.5],
    ["SIGN(-9)", -1], ["EXP(0)", 1], ["LN(1)", 0], ["LOG(100)", 2], ["LOG10(1000)", 3], ["PI()", (v) => Math.abs(v as number - Math.PI) < 1e-12],
    ["SUMPRODUCT(A1:A2,A1:A2)", 500], ["SUMIF(B1:B5,\"x\",A1:A5)", 90], ["SUMIF(A1:A5,\">25\")", 120],
    ["SUMIFS(A1:A5,B1:B5,\"x\",A1:A5,\">10\")", 80], ["RAND()", (v) => typeof v === "number" && v >= 0 && v < 1],
    ["RANDBETWEEN(1,6)", (v) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 6], ["1/0", err("#DIV/0!")],
    ["2^3^2", 64], ["-2^2", 4], ["50%", 0.5], ["1+2*3", 7], ["(1+2)*3", 9]
  ],
  stats: [
    ["AVERAGE(A1:A5)", 30], ["AVERAGE(E1:E2)", err("#DIV/0!")], ["MIN(A1:A5)", 10], ["MAX(A1:A5)", 50], ["MIN(E1:E2)", 0],
    ["COUNT(A1:A5,B1)", 5], ["COUNTA(A1:E1)", 4], ["COUNTBLANK(E1:E3)", 3], ["COUNTIF(B1:B5,\"x\")", 3], ["COUNTIF(A1:A5,\">=30\")", 3],
    ["COUNTIF(B1:B5,\"<>x\")", 2], ["COUNTIF(B1:B5,\"x*\")", 3], ["COUNTIFS(A1:A5,\">10\",B1:B5,\"x\")", 2],
    ["AVERAGEIF(B1:B5,\"x\",A1:A5)", 30], ["MAXIFS(A1:A5,B1:B5,\"x\")", 50], ["MINIFS(A1:A5,B1:B5,\"x\")", 10],
    ["MEDIAN(A1:A5)", 30], ["MEDIAN(1,2,3,4)", 2.5], ["MODE(1,2,2,3)", 2], ["MODE(1,2,3)", err("#N/A")],
    ["STDEV(2,4,4,4,5,5,7,9)", (v) => Math.abs(v as number - Math.sqrt(32 / 7)) < 1e-9], ["VAR(1,2,3,4)", (v) => Math.abs(v as number - 5 / 3) < 1e-9],
    ["LARGE(A1:A5,2)", 40], ["SMALL(A1:A5,2)", 20], ["RANK(30,A1:A5)", 3]
  ],
  logic: [
    ["IF(A1>5,\"big\",\"small\")", "big"], ["IF(FALSE,1)", false], ["IFS(A1>100,\"a\",A1>5,\"b\")", "b"], ["IFS(FALSE,1)", err("#N/A")],
    ["AND(TRUE,A1>5)", true], ["OR(FALSE,A1>100)", false], ["NOT(FALSE)", true], ["IFERROR(1/0,\"x\")", "x"], ["IFERROR(5,\"x\")", 5],
    ["IFNA(NA(),\"n\")", "n"], ["IFNA(1/0,\"n\")", err("#DIV/0!")], ["CHOOSE(2,\"a\",\"b\",\"c\")", "b"], ["ISBLANK(E1)", true],
    ["ISNUMBER(A1)", true], ["ISTEXT(B1)", true], ["ISERROR(1/0)", true], ["ISNA(NA())", true], ["TRUE()", true], ["N(5)", 5],
    ["IF(A1>5,1/0,2)", err("#DIV/0!")], ["IF(A1<5,1/0,2)", 2], ["1=1", true], ["\"a\"<\"b\"", true], ["\"b\"=\"B\"", true], ["1<>2", true]
  ],
  text: [
    ["CONCAT(\"a\",\"b\",1)", "ab1"], ["CONCATENATE(\"a\",B1)", "ax"], ["\"a\"&1.5", "a1.5"], ["TEXTJOIN(\"-\",TRUE,\"a\",\"\",\"b\")", "a-b"],
    ["LEFT(\"hello\",2)", "he"], ["RIGHT(\"hello\",3)", "llo"], ["MID(\"hello\",2,3)", "ell"], ["LEN(\"héllo\")", 5], ["UPPER(\"ab\")", "AB"],
    ["LOWER(\"AB\")", "ab"], ["PROPER(\"hello wORLD\")", "Hello World"], ["TRIM(\"  a   b \")", "a b"], ["SUBSTITUTE(\"a-b-c\",\"-\",\"+\")", "a+b+c"],
    ["SUBSTITUTE(\"a-b-c\",\"-\",\"+\",2)", "a-b+c"], ["REPLACE(\"abcdef\",2,3,\"X\")", "aXef"], ["FIND(\"l\",\"hello\")", 3],
    ["FIND(\"L\",\"hello\")", err("#VALUE!")], ["SEARCH(\"L\",\"hello\")", 3], ["REPT(\"ab\",3)", "ababab"], ["TEXT(1234.5,\"#,##0.00\")", "1,234.50"],
    ["TEXT(0.256,\"0%\")", "26%"], ["TEXT(DATE(2026,3,5),\"dd/mm/yyyy\")", "05/03/2026"], ["VALUE(\"12.5\")", 12.5], ["VALUE(\"x\")", err("#VALUE!")],
    ["EXACT(\"a\",\"A\")", false], ["CHAR(65)", "A"], ["CODE(\"A\")", 65], ["\"3\"+4", 7], ["\"a\"+1", err("#VALUE!")]
  ],
  date: [
    ["YEAR(DATE(2026,12,6))", 2026], ["MONTH(DATE(2026,12,6))", 12], ["DAY(DATE(2026,12,6))", 6], ["TODAY()=DATE(2026,12,6)", true],
    ["NOW()-TODAY()", 0.5], ["WEEKDAY(DATE(2026,12,6))", 1], ["WEEKDAY(DATE(2026,12,6),2)", 7], ["EDATE(DATE(2026,1,31),1)=DATE(2026,2,28)", true],
    ["EOMONTH(DATE(2026,2,10),0)=DATE(2026,2,28)", true], ["DAYS(DATE(2026,3,1),DATE(2026,2,1))", 28], ["DATE(2026,14,1)=DATE(2027,2,1)", true],
    ["DATEDIF(DATE(2020,1,15),DATE(2026,3,10),\"Y\")", 6], ["DATEDIF(DATE(2020,1,15),DATE(2026,3,10),\"M\")", 73],
    ["DATEDIF(DATE(2020,1,15),DATE(2026,3,10),\"YM\")", 1], ["DATEDIF(DATE(2020,1,15),DATE(2026,3,10),\"MD\")", 23],
    ["DATEDIF(DATE(2020,1,15),DATE(2026,3,10),\"YD\")", 54], ["DATEDIF(DATE(2026,3,1),DATE(2026,2,1),\"D\")", err("#NUM!")]
  ],
  lookup: [
    ["VLOOKUP(\"b\",F1:G3,2,FALSE)", 2], ["VLOOKUP(\"z\",F1:G3,2,FALSE)", err("#N/A")], ["VLOOKUP(2.5,H1:I3,2)", "two"],
    ["VLOOKUP(\"b\",F1:G3,5,FALSE)", err("#REF!")], ["HLOOKUP(\"q\",J1:L2,2,FALSE)", 2], ["XLOOKUP(\"c\",F1:F3,G1:G3)", 3],
    ["XLOOKUP(\"q\",F1:F3,G1:G3,\"none\")", "none"], ["XLOOKUP(\"q\",F1:F3,G1:G3)", err("#N/A")], ["INDEX(G1:G3,2)", 2], ["INDEX(F1:G3,3,2)", 3],
    ["MATCH(\"b\",F1:F3,0)", 2], ["MATCH(2.5,H1:H3,1)", 2], ["MATCH(\"zz\",F1:F3,0)", err("#N/A")], ["ROWS(A1:A5)", 5], ["COLUMNS(A1:C1)", 3],
    ["XLOOKUP(\"b\",F1:F3,G1:G3)+VLOOKUP(\"c\",F1:G3,2,0)", 5], ["NOSUCH(1)", err("#NAME?")], ["A1:A2", err("#VALUE!")]
  ]
}

for (const [family, cases] of Object.entries(FAMILIES)) {
  describe(`functions: ${family}`, () => {
    for (const [formula, expected] of cases) {
      const check = (v: Value) => (typeof expected === "function" ? expect(expected(v)).toBe(true) : expect(v).toEqual(expected))
      test(`en  ${formula}`, () => check(calc(formula, DATA)))
      test(`pt  ${formula}`, () => {
        const wb = book(DATA)
        const tab = wb.tabs[wb.tabOrder[0]!]!
        const canonical = toCanonical(formula, { wb, tabId: tab.id, locale: "en" })
        const pt = toDisplay(canonical, { wb, tabId: tab.id, locale: "pt-BR" })
        expect(toCanonical(pt, { wb, tabId: tab.id, locale: "pt-BR" })).toBe(canonical)
        check(calc(pt, DATA, "pt-BR"))
      })
    }
  })
}

describe("function table contract", () => {
  test("every function has a pt-BR name and the reverse", () => {
    expect([...FUNCTION_NAMES].sort()).toEqual(Object.keys(PT_FUNCTIONS).sort())
  })
  test("there are about 80 or more functions", () => expect(FUNCTION_NAMES.length).toBeGreaterThanOrEqual(80))
})

describe("volatile functions are seeded", () => {
  test("same seed and cell agree, another seed differs", () => {
    expect(calc("RAND()", {}, "en", "v1")).toBe(calc("RAND()", {}, "en", "v1"))
    expect(calc("RAND()", {}, "en", "v1")).not.toBe(calc("RAND()", {}, "en", "v2"))
  })
  test("NOW follows the pinned clock", () => expect(calc("NOW()")).toBeCloseTo(46_362.5, 6))
  test("the pinned clock is noon", () => expect(NOW % 86_400_000).toBe(43_200_000))
})
