import { describe, expect, it } from "vitest"

import {
  caretInExpression,
  countExpressionChars,
  formatMoneyExpression,
  hasOperator,
  parseMoneyInput,
  sanitizeMoneyExpression,
} from "./expression"

describe("parseMoneyInput", () => {
  it("keeps plain numbers working", () => {
    expect(parseMoneyInput("250")).toBe(25000)
    expect(parseMoneyInput("1,250.50")).toBe(125050)
    expect(parseMoneyInput("৳ 99")).toBe(9900)
    expect(parseMoneyInput("0")).toBe(0)
  })

  it("evaluates with the usual precedence", () => {
    expect(parseMoneyInput("120+80*2")).toBe(28000)
    expect(parseMoneyInput("(120+80)*2")).toBe(40000)
    expect(parseMoneyInput("1500/3")).toBe(50000)
    expect(parseMoneyInput("100-30-20")).toBe(5000)
    expect(parseMoneyInput("2*3*4")).toBe(2400)
  })

  it("accepts x, × and ÷ as operators", () => {
    expect(parseMoneyInput("12x5")).toBe(6000)
    expect(parseMoneyInput("12×5")).toBe(6000)
    expect(parseMoneyInput("90÷4")).toBe(2250)
  })

  it("does not drift on decimals", () => {
    expect(parseMoneyInput("0.1+0.2")).toBe(30)
    expect(parseMoneyInput("10/3")).toBe(333)
  })

  it("supports unary minus inside a calculation", () => {
    expect(parseMoneyInput("(-5)+10")).toBe(500)
    expect(parseMoneyInput("10+-5")).toBe(500)
  })

  it("rejects anything that is not a valid non-negative amount", () => {
    expect(parseMoneyInput("")).toBeNull()
    expect(parseMoneyInput("abc")).toBeNull()
    expect(parseMoneyInput("5/0")).toBeNull()
    expect(parseMoneyInput("5-10")).toBeNull()
    expect(parseMoneyInput("(1+2")).toBeNull()
    expect(parseMoneyInput("1+")).toBeNull()
    expect(parseMoneyInput("*5")).toBeNull()
    expect(parseMoneyInput("1..2")).toBeNull()
    expect(parseMoneyInput("12.345")).toBeNull()
    expect(parseMoneyInput("999999999*10")).toBeNull()
  })
})

describe("sanitizeMoneyExpression", () => {
  it("drops unsupported characters and limits decimals per number", () => {
    expect(sanitizeMoneyExpression("12a+3b")).toBe("12+3")
    expect(sanitizeMoneyExpression("1.234+5.678")).toBe("1.23+5.67")
    expect(sanitizeMoneyExpression("1.2.3")).toBe("1.23")
    expect(sanitizeMoneyExpression("3 x 4")).toBe("3*4")
    expect(sanitizeMoneyExpression("8÷2")).toBe("8/2")
  })

  it("never lets the field grow without bound", () => {
    expect(
      sanitizeMoneyExpression("1+".repeat(200)).length
    ).toBeLessThanOrEqual(80)
  })
})

describe("formatMoneyExpression", () => {
  it("separates thousands in plain numbers", () => {
    expect(formatMoneyExpression("0")).toBe("0")
    expect(formatMoneyExpression("500")).toBe("500")
    expect(formatMoneyExpression("12500")).toBe("12,500")
    expect(formatMoneyExpression("1250000")).toBe("1,250,000")
  })

  it("keeps the decimal part alone", () => {
    expect(formatMoneyExpression("12500.5")).toBe("12,500.5")
    expect(formatMoneyExpression(".5")).toBe(".5")
    expect(formatMoneyExpression("12500.55")).toBe("12,500.55")
  })

  it("formats each number of a calculation separately", () => {
    expect(formatMoneyExpression("120000+80*2500")).toBe("120,000+80*2,500")
    expect(formatMoneyExpression("(1500-300)/3")).toBe("(1,500-300)/3")
  })

  it("round-trips through the sanitizer unchanged", () => {
    expect(sanitizeMoneyExpression(formatMoneyExpression("1250000"))).toBe(
      "1250000"
    )
    expect(parseMoneyInput(formatMoneyExpression("120000+80*2500"))).toBe(
      parseMoneyInput("120000+80*2500")
    )
  })
})

describe("caret mapping for formatted fields", () => {
  it("keeps the caret after a just-typed dot, so the next digit lands in the decimals", () => {
    // Regression: counting digits only put the caret before the "." and
    // "1250.50" came out as "12505."
    const raw = "1250."
    const display = formatMoneyExpression(raw) // "1,250."
    const kept = countExpressionChars(raw, 5)
    // the caret ends up after the dot (past the inserted comma)
    const caret = caretInExpression(display, kept)
    expect(caret).toBe(6)
    // so the next keystroke appends a decimal, not another integer digit
    expect(sanitizeMoneyExpression(display.slice(0, caret) + "5")).toBe(
      "1250.5"
    )
  })

  it("keeps the caret after a just-typed operator", () => {
    const raw = "120+"
    const display = formatMoneyExpression(raw)
    expect(caretInExpression(display, countExpressionChars(raw, 4))).toBe(4)
  })

  it("counts surviving characters, skipping display commas", () => {
    expect(countExpressionChars("12,500", 2)).toBe(2) // after "12"
    expect(countExpressionChars("12,500", 3)).toBe(2) // after the comma
    expect(countExpressionChars("12,500", 6)).toBe(5) // at the end
    expect(countExpressionChars("12a5", 3)).toBe(2) // stray text dropped
  })

  it("anchors mid-number edits before an inserted comma", () => {
    expect(caretInExpression("129,500", 3)).toBe(3) // after the "9"
    expect(caretInExpression("12,500", 2)).toBe(2) // before the comma
  })

  it("clamps to the end when decimals were dropped", () => {
    expect(caretInExpression("1.23", 5)).toBe(4)
  })
})

describe("hasOperator", () => {
  it("tells a calculation from a plain number", () => {
    expect(hasOperator("250")).toBe(false)
    expect(hasOperator("12.50")).toBe(false)
    expect(hasOperator("-5")).toBe(false)
    expect(hasOperator("120+80")).toBe(true)
    expect(hasOperator("5-3")).toBe(true)
    expect(hasOperator("(5)")).toBe(true)
  })
})
