import { type DecimalValue, MoneyDecimal, minorUnits } from "./money.js";

/**
 * Payroll calculation (PAY-002..004). Pure: inputs in, line items out; no database access.
 * Rules that Red Belt has not confirmed are defaults recorded in OPEN-DECISIONS (OD-044):
 *  - a monthly salary is paid in full for a full month; a part month (joined or left during it)
 *    and unpaid leave are deducted by calendar day: salary / days in month x days;
 *  - per-class pay counts held sessions the employee coached, per branch, on days the rate covers;
 *  - unpaid leave is taken off at the monthly rate that covers each leave day, once per day;
 *  - a monthly salary is split across the branches the employee worked at in the month, by the
 *    number of days assigned to each (equal days give an equal split);
 *  - every line is rounded half-up to the currency's minor unit; the last branch share takes the
 *    rounding difference so the split always adds up.
 */

export type PayKind = "monthly" | "hourly" | "per_class";

export interface Compensation {
  kind: PayKind;
  /** Decimal string: per month, per hour or per class. */
  amount: string;
  currency: string;
  /** ISO dates, inclusive. `to` null = open-ended. */
  from: string;
  to: string | null;
}

export interface BranchDays {
  branchId: string;
  /** Days in the month the employee was assigned to this branch. */
  days: number;
}

export interface PayInput {
  /** First day of the month, ISO date. */
  month: string;
  currency: string;
  compensations: Compensation[];
  /** Assignment days per branch within the month (for splitting a monthly salary). */
  assignments: BranchDays[];
  /** Held sessions coached, per branch and day (ISO date). */
  classesTaught: { branchId: string; date: string; count: number }[];
  /** Days of approved unpaid leave (ISO dates; outside the month is ignored). */
  unpaidLeaveDates: string[];
}

export interface PayLine {
  kind: "salary" | "per_class" | "unpaid_leave";
  branchId: string;
  description: string;
  quantity: string;
  rate: string;
  amount: string;
}

const D = (v: string | number) => new MoneyDecimal(v);

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** Days of the month covered by [from, to]. */
export function coveredDays(month: string, from: string, to: string | null): number {
  const n = daysInMonth(month);
  const start = month.slice(0, 8) + "01";
  const end = month.slice(0, 8) + String(n).padStart(2, "0");
  const a = from > start ? from : start;
  const b = to && to < end ? to : end;
  if (a > b) return 0;
  return Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;
}

function round(v: DecimalValue, currency: string): DecimalValue {
  return v.toDecimalPlaces(minorUnits(currency), MoneyDecimal.ROUND_HALF_UP);
}

/** Split an amount across branches by weight; the last branch takes the rounding difference. */
export function splitByWeight(
  amount: DecimalValue,
  weights: { branchId: string; weight: number }[],
  currency: string,
): { branchId: string; amount: DecimalValue }[] {
  const used = weights.filter((w) => w.weight > 0);
  const total = used.reduce((a, w) => a + w.weight, 0);
  if (!used.length || total === 0) return [];
  let left = amount;
  return used.map((w, i) => {
    const part = i === used.length - 1 ? left : round(amount.times(w.weight).div(total), currency);
    left = left.minus(part);
    return { branchId: w.branchId, amount: part };
  });
}

export function calculatePay(input: PayInput): PayLine[] {
  const { month, currency } = input;
  const n = daysInMonth(month);
  const lines: PayLine[] = [];
  const weights = input.assignments
    .map((a) => ({ branchId: a.branchId, weight: a.days }))
    .sort((a, b) => a.branchId.localeCompare(b.branchId));

  for (const c of input.compensations.filter((c) => c.currency === currency)) {
    const days = coveredDays(month, c.from, c.to);
    if (days === 0) continue;
    if (c.kind === "monthly") {
      const full = D(c.amount);
      const due = days === n ? full : round(full.div(n).times(days), currency);
      const label = days === n ? "Monthly salary" : `Monthly salary, ${days} of ${n} days`;
      for (const s of splitByWeight(due, weights, currency))
        lines.push({
          kind: "salary",
          branchId: s.branchId,
          description: label,
          quantity: "1",
          rate: s.amount.toFixed(minorUnits(currency)),
          amount: s.amount.toFixed(minorUnits(currency)),
        });
      const leave = input.unpaidLeaveDates.filter(
        (d) => d.slice(0, 7) === month.slice(0, 7) && d >= c.from && (c.to === null || d <= c.to),
      ).length;
      if (leave > 0) {
        const perDay = full.div(n);
        const cut = round(perDay.times(leave), currency).negated();
        for (const s of splitByWeight(cut, weights, currency))
          lines.push({
            kind: "unpaid_leave",
            branchId: s.branchId,
            description: `Unpaid leave, ${leave} day${leave === 1 ? "" : "s"}`,
            quantity: String(leave),
            rate: round(perDay, currency).negated().toFixed(minorUnits(currency)),
            amount: s.amount.toFixed(minorUnits(currency)),
          });
      }
    } else if (c.kind === "per_class") {
      const counts = new Map<string, number>();
      for (const t of input.classesTaught)
        if (t.date >= c.from && (c.to === null || t.date <= c.to) && t.date.slice(0, 7) === month.slice(0, 7))
          counts.set(t.branchId, (counts.get(t.branchId) ?? 0) + t.count);
      for (const [branchId, count] of [...counts].sort((a, b) => a[0].localeCompare(b[0]))) {
        if (count <= 0) continue;
        const amount = round(D(c.amount).times(count), currency);
        lines.push({
          kind: "per_class",
          branchId,
          description: `Classes taught: ${count}`,
          quantity: String(count),
          rate: D(c.amount).toFixed(minorUnits(currency)),
          amount: amount.toFixed(minorUnits(currency)),
        });
      }
    }
    // Hourly pay has no timesheets yet: hours are added to the draft run by hand (OD-044).
  }
  return lines;
}

export { iso as isoDate };
