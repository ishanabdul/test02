import { Decimal } from "decimal.js";

/**
 * Money helpers. Never use JS `number` for money (CLAUDE.md). Amounts travel as decimal strings
 * ("1250.00") in the API and as NUMERIC in PostgreSQL.
 *
 * The rounding mode for documents is an open decision (OD-012). Until it is approved, callers must
 * pass the mode explicitly; there is deliberately no default.
 */

export const MoneyDecimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP });
export type DecimalValue = InstanceType<typeof MoneyDecimal>;

/** ISO-4217 minor units for currencies the organisation may configure. Extend as needed. */
const MINOR_UNITS: Record<string, number> = {
  AED: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  INR: 2,
  SAR: 2,
  OMR: 3,
  BHD: 3,
  KWD: 3,
};

export function minorUnits(currency: string): number {
  const units = MINOR_UNITS[currency.toUpperCase()];
  if (units === undefined) throw new Error(`Unsupported currency: ${currency}`);
  return units;
}

const AMOUNT_RE = /^-?\d{1,12}(\.\d{1,4})?$/;

/** Parse a decimal string strictly. Rejects numbers, exponents, separators and excess precision. */
export function parseAmount(value: unknown): DecimalValue {
  if (typeof value !== "string" || !AMOUNT_RE.test(value)) {
    throw new Error('Amount must be a decimal string such as "1250.00"');
  }
  return new MoneyDecimal(value);
}

export type RoundingMode = "half_up" | "half_even";

export function roundToCurrency(amount: DecimalValue, currency: string, mode: RoundingMode): DecimalValue {
  return amount.toDecimalPlaces(
    minorUnits(currency),
    mode === "half_up" ? MoneyDecimal.ROUND_HALF_UP : MoneyDecimal.ROUND_HALF_EVEN,
  );
}

export function formatAmount(amount: DecimalValue, currency: string): string {
  return amount.toFixed(minorUnits(currency));
}

export function sum(values: readonly DecimalValue[]): DecimalValue {
  return values.reduce((acc, v) => acc.plus(v), new MoneyDecimal(0));
}
