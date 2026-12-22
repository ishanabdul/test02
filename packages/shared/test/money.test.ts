import { describe, expect, it } from "vitest";
import { MoneyDecimal, formatAmount, parseAmount, roundToCurrency, sum } from "../src/money.js";

describe("money (NFR-007)", () => {
  it("adds without floating-point error", () => {
    expect(formatAmount(sum([parseAmount("0.10"), parseAmount("0.20")]), "AED")).toBe("0.30");
  });
  it("rejects numbers and malformed strings", () => {
    for (const bad of [0.1, "1e3", "1,000.00", "abc", "1.23456", ""])
      expect(() => parseAmount(bad)).toThrow();
  });
  it("rounds per currency minor units with an explicit mode", () => {
    expect(roundToCurrency(new MoneyDecimal("2.345"), "AED", "half_up").toFixed(2)).toBe("2.35");
    expect(roundToCurrency(new MoneyDecimal("2.345"), "AED", "half_even").toFixed(2)).toBe("2.34");
    expect(formatAmount(new MoneyDecimal("1.5"), "KWD")).toBe("1.500");
  });
  it("rejects unsupported currencies", () => {
    expect(() => formatAmount(new MoneyDecimal(1), "XXX")).toThrow(/Unsupported/);
  });
});
