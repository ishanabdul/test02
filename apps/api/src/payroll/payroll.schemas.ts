import { z } from "zod";
import { IsoDate, Reason, Uuid } from "../common/schemas.js";
import { PositiveAmount } from "../finance/finance.schemas.js";

const Text = (max: number) => z.string().trim().min(1).max(max);
const Currency = z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as AED");
const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use YYYY-MM");

export const CompensationBody = z.strictObject({
  kind: z.enum(["monthly", "hourly", "per_class"]),
  amount: PositiveAmount,
  currency: Currency,
  startsOn: IsoDate,
  note: z.string().trim().max(300).optional(),
});

export const EndCompensationBody = z.strictObject({ endsOn: IsoDate });

export const LeaveBody = z
  .strictObject({
    branchId: Uuid,
    kind: z.enum(["annual", "sick", "unpaid", "other"]),
    startsOn: IsoDate,
    endsOn: IsoDate,
    reason: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.endsOn >= v.startsOn, { path: ["endsOn"], message: "Must be on or after the first day" })
  .refine((v) => (Date.parse(v.endsOn) - Date.parse(v.startsOn)) / 86_400_000 < 366, {
    path: ["endsOn"],
    message: "At most one year",
  });

export const DecideBody = z.strictObject({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});
export const CancelBody = z.strictObject({ reason: Reason });

export const LeaveQuery = z.object({
  employeeId: Uuid.optional(),
  status: z.enum(["requested", "approved", "rejected", "cancelled"]).optional(),
});

export const CreateRunBody = z.strictObject({ month: Month, currency: Currency });

export const LineBody = z.strictObject({
  employeeId: Uuid,
  branchId: Uuid,
  kind: z.enum(["hourly", "allowance", "deduction", "adjustment"]),
  description: Text(200),
  quantity: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,2})?$/, 'Use a number such as "8" or "7.5"')
    .default("1"),
  /** For an adjustment the rate may be negative (money taken back). */
  rate: z.string().regex(/^-?\d{1,10}(\.\d{1,3})?$/, 'Use a decimal amount such as "250.00"'),
});

export const ReturnBody = z.strictObject({ reason: Reason });
export const PayBody = z.strictObject({
  paidOn: IsoDate,
  method: z.enum(["cash", "bank_transfer", "cheque"]),
});
