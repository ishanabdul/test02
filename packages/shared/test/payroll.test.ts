import { describe, expect, it } from "vitest";
import { MoneyDecimal } from "../src/money.js";
import { calculatePay, coveredDays, daysInMonth, splitByWeight } from "../src/payroll.js";

const A = "a0000000-0000-0000-0000-000000000001";
const B = "b0000000-0000-0000-0000-000000000002";

describe("payroll calculation (OD-044 defaults)", () => {
  it("knows month lengths and covered days", () => {
    expect(daysInMonth("2026-02-01")).toBe(28);
    expect(daysInMonth("2028-02-01")).toBe(29);
    expect(coveredDays("2026-11-01", "2026-11-16", null)).toBe(15);
    expect(coveredDays("2026-11-01", "2026-01-01", "2026-11-10")).toBe(10);
    expect(coveredDays("2026-11-01", "2026-12-01", null)).toBe(0);
  });

  it("pays a full monthly salary at one branch", () => {
    const lines = calculatePay({
      month: "2026-11-01",
      currency: "AED",
      compensations: [{ kind: "monthly", amount: "6000", currency: "AED", from: "2025-01-01", to: null }],
      assignments: [{ branchId: A, days: 30 }],
      classesTaught: [],
      unpaidLeaveDates: [],
    });
    expect(lines).toEqual([
      {
        kind: "salary",
        branchId: A,
        description: "Monthly salary",
        quantity: "1",
        rate: "6000.00",
        amount: "6000.00",
      },
    ]);
  });

  it("pays a part month by calendar day and splits it by days at each branch, adding up exactly", () => {
    const lines = calculatePay({
      month: "2026-11-01",
      currency: "AED",
      compensations: [{ kind: "monthly", amount: "1000", currency: "AED", from: "2026-11-11", to: null }],
      assignments: [
        { branchId: B, days: 10 },
        { branchId: A, days: 10 },
        { branchId: A + "x", days: 0 },
      ],
      classesTaught: [],
      unpaidLeaveDates: [],
    });
    // 1000 / 30 x 20 = 666.67; half is 333.335 -> 333.34, and the last branch takes the rest.
    expect(lines.map((l) => [l.branchId, l.amount])).toEqual([
      [A, "333.34"],
      [B, "333.33"],
    ]);
    expect(lines[0]!.description).toBe("Monthly salary, 20 of 30 days");
  });

  it("deducts unpaid leave by calendar day and pays classes taught per branch", () => {
    const lines = calculatePay({
      month: "2026-11-01",
      currency: "AED",
      compensations: [
        { kind: "monthly", amount: "3000", currency: "AED", from: "2025-01-01", to: null },
        { kind: "per_class", amount: "75.50", currency: "AED", from: "2025-01-01", to: null },
        { kind: "per_class", amount: "99", currency: "USD", from: "2025-01-01", to: null },
      ],
      assignments: [{ branchId: A, days: 30 }],
      classesTaught: [
        { branchId: B, date: "2026-11-03", count: 3 },
        { branchId: A, date: "2026-11-04", count: 4 },
      ],
      unpaidLeaveDates: ["2026-11-09", "2026-11-10", "2026-12-01"],
    });
    expect(lines.map((l) => [l.kind, l.branchId, l.amount])).toEqual([
      ["salary", A, "3000.00"],
      ["unpaid_leave", A, "-200.00"],
      ["per_class", A, "302.00"],
      ["per_class", B, "226.50"],
    ]);
  });

  it("a rate change mid-month pays each class and deducts each leave day once, at the rate of that day", () => {
    const lines = calculatePay({
      month: "2026-10-01",
      currency: "AED",
      compensations: [
        { kind: "monthly", amount: "3100", currency: "AED", from: "2025-01-01", to: "2026-10-15" },
        { kind: "monthly", amount: "6200", currency: "AED", from: "2026-10-16", to: null },
        { kind: "per_class", amount: "100", currency: "AED", from: "2025-01-01", to: "2026-10-14" },
        { kind: "per_class", amount: "120", currency: "AED", from: "2026-10-15", to: null },
      ],
      assignments: [{ branchId: A, days: 31 }],
      classesTaught: [
        { branchId: A, date: "2026-10-02", count: 2 },
        { branchId: A, date: "2026-10-20", count: 3 },
      ],
      unpaidLeaveDates: ["2026-10-03", "2026-10-20"],
    });
    expect(lines.map((l) => [l.kind, l.amount])).toEqual([
      ["salary", "1500.00"],
      ["unpaid_leave", "-100.00"],
      ["salary", "3200.00"],
      ["unpaid_leave", "-200.00"],
      ["per_class", "200.00"],
      ["per_class", "360.00"],
    ]);
  });

  it("splits by weight with no money lost", () => {
    const parts = splitByWeight(
      new MoneyDecimal("100"),
      [
        { branchId: A, weight: 1 },
        { branchId: B, weight: 2 },
      ],
      "AED",
    );
    expect(parts.map((p) => p.amount.toFixed(2))).toEqual(["33.33", "66.67"]);
    expect(splitByWeight(new MoneyDecimal("5"), [], "AED")).toEqual([]);
  });
});
