import { minorUnits } from "@redbelt/shared";
import { z } from "zod";
import { BranchIdsQuery, IsoDate, Reason, Uuid } from "../common/schemas.js";

const Name = z.string().trim().min(2).max(80);
/** Money travels as a decimal string ("350.00"), never a JS number. */
const Amount = z.string().regex(/^\d{1,10}(\.\d{1,3})?$/, 'Use a decimal amount such as "350.00"');
const Currency = z
  .string()
  .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as AED")
  .refine((c) => {
    try {
      minorUnits(c);
      return true;
    } catch {
      return false;
    }
  }, "This currency is not supported");
const Months = z.number().int().min(1, "At least 1 month").max(36, "At most 36 months");
/** Classes included in the period; null = unlimited (OD-041). */
const ClassCount = z.number().int().min(1, "At least 1 class").max(500, "At most 500 classes").nullable();

const decimals = (v: string) => v.split(".")[1]?.length ?? 0;
/** An amount may not carry more decimal places than its currency has: nothing is rounded here (OD-012). */
function checkPlaces(
  v: { currency?: string; price?: string; registrationFee?: string },
  ctx: z.RefinementCtx,
) {
  if (!v.currency) return;
  let places: number;
  try {
    places = minorUnits(v.currency);
  } catch {
    return;
  }
  for (const key of ["price", "registrationFee"] as const) {
    const amount = v[key];
    if (amount !== undefined && decimals(amount) > places)
      ctx.addIssue({
        code: "custom",
        path: [key],
        message: `At most ${places} decimal places for ${v.currency}`,
      });
  }
}

export const CreatePlanBody = z
  .strictObject({
    branchId: Uuid.nullable(),
    programmeId: Uuid.nullish().transform((v) => v ?? null),
    name: Name,
    durationMonths: Months,
    classCount: ClassCount.default(null),
    price: Amount,
    registrationFee: Amount.default("0"),
    currency: Currency,
  })
  .superRefine((v, ctx) => {
    if (v.programmeId && !v.branchId)
      ctx.addIssue({
        code: "custom",
        path: ["programmeId"],
        message: "A plan for one programme needs its branch",
      });
    checkPlaces(v, ctx);
  });

/** Currency, branch and programme are fixed once a plan exists; memberships keep the price they were sold at. */
export const UpdatePlanBody = z
  .strictObject({
    name: Name.optional(),
    durationMonths: Months.optional(),
    classCount: ClassCount.optional(),
    price: Amount.optional(),
    registrationFee: Amount.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const ListPlansQuery = z.object({
  branchId: BranchIdsQuery,
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

export const SellBody = z.strictObject({ planId: Uuid, startDate: IsoDate });
export const PauseBody = z.strictObject({ from: IsoDate, reason: Reason });
export const ResumeBody = z.strictObject({ on: IsoDate });
export const CancelBody = z.strictObject({ lastDay: IsoDate, reason: Reason });
export const RenewBody = z.strictObject({ planId: Uuid.optional() });

export const ListMembershipsQuery = z
  .object({
    branchId: BranchIdsQuery,
    endingFrom: IsoDate.optional(),
    endingTo: IsoDate.optional(),
    notRenewed: z.enum(["true", "false"]).optional(),
  })
  .refine((v) => !v.endingFrom || !v.endingTo || v.endingTo >= v.endingFrom, {
    message: "'endingTo' must not be before 'endingFrom'",
    path: ["endingTo"],
  });
