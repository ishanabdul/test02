import { minorUnits } from "@redbelt/shared";
import { z } from "zod";
import { BranchIdsQuery, IsoDate, Reason, Uuid } from "../common/schemas.js";

/** Money travels as a decimal string ("350.00"), never a JS number. */
export const Amount = z.string().regex(/^\d{1,10}(\.\d{1,3})?$/, 'Use a decimal amount such as "350.00"');
export const PositiveAmount = Amount.refine((v) => /[1-9]/.test(v), "Must be more than zero");
const Percent = z.string().regex(/^\d{1,3}(\.\d{1,2})?$/, 'Use a percentage such as "5"');
export const Method = z.enum(["cash", "card", "bank_transfer", "cheque"]);
const Text = (max: number) => z.string().trim().min(1).max(max);

/** Amounts may not carry more decimals than their currency has: nothing is silently rounded. */
export function checkPlaces(amount: string, currency: string) {
  return (amount.split(".")[1]?.length ?? 0) <= minorUnits(currency);
}

export const UpdateSettingsBody = z
  .strictObject({
    vatRegistered: z.boolean().optional(),
    vatRate: Percent.optional(),
    pricesIncludeVat: z.boolean().optional(),
    taxRegistrationNo: z.string().trim().max(30).nullable().optional(),
    invoiceDueDays: z.number().int().min(0).max(365).optional(),
    maxDiscountPercent: Percent.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
  .refine((v) => v.vatRate === undefined || Number(v.vatRate) <= 100, {
    path: ["vatRate"],
    message: "At most 100",
  })
  .refine((v) => v.maxDiscountPercent === undefined || Number(v.maxDiscountPercent) <= 100, {
    path: ["maxDiscountPercent"],
    message: "At most 100",
  });

export const CreateAccountBody = z.strictObject({
  code: z.string().regex(/^\d{3,6}$/, "Use 3 to 6 digits"),
  name: Text(80),
  type: z.enum(["asset", "liability", "equity", "income", "expense"]),
});
export const UpdateAccountBody = z
  .strictObject({ name: Text(80).optional(), isActive: z.boolean().optional() })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

const Discount = {
  discount: Amount.default("0"),
  discountReason: z.string().trim().min(3).max(200).optional(),
};

/** Invoice a membership: its price, plus the registration fee on a first sale. */
export const InvoiceMembershipBody = z.strictObject({
  ...Discount,
  note: z.string().trim().max(500).optional(),
});

/** Invoice other items (grading, uniform, ...) to a student. */
export const InvoiceItemsBody = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        description: Text(200),
        quantity: z.number().int().min(1).max(1000).default(1),
        unitPrice: Amount,
        discount: Amount.default("0"),
        accountId: Uuid.optional(),
      }),
    )
    .min(1)
    .max(30),
  discountReason: z.string().trim().min(3).max(200).optional(),
  note: z.string().trim().max(500).optional(),
});

export const VoidBody = z.strictObject({ reason: Reason });

export const PaymentBody = z.strictObject({
  amount: PositiveAmount,
  method: Method,
  receivedOn: IsoDate.optional(),
  reference: z.string().trim().max(100).optional(),
  note: z.string().trim().max(500).optional(),
  /** Pay these invoices first, in this order; otherwise the oldest due first (BR-FIN-12). */
  invoiceIds: z.array(Uuid).max(50).optional(),
});

export const RefundBody = z.strictObject({
  amount: PositiveAmount,
  method: Method,
  reason: Reason,
});
export const DecideRefundBody = z.strictObject({
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export const ExpenseBody = z.strictObject({
  branchId: Uuid,
  spentOn: IsoDate,
  accountId: Uuid,
  amount: PositiveAmount,
  method: Method,
  supplier: z.string().trim().max(120).optional(),
  description: Text(300),
});

export const ListQuery = z.object({
  branchId: BranchIdsQuery,
  from: IsoDate.optional(),
  to: IsoDate.optional(),
  status: z.string().max(20).optional(),
});

export const ReportQuery = z.object({
  branchId: BranchIdsQuery,
  from: IsoDate,
  to: IsoDate,
});

export const AsOfQuery = z.object({ branchId: BranchIdsQuery, asOf: IsoDate });
