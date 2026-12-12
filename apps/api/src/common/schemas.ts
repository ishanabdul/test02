import { z } from "zod";

export const Uuid = z.uuid({ message: "Must be a UUID" });
export const IsoDate = z.iso.date({ message: "Use YYYY-MM-DD" });
export const Reason = z.string().trim().min(3, "Give a reason (at least 3 characters)").max(500);

export const Timezone = z
  .string()
  .max(64)
  .refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown IANA time zone");

/** `?branchId=a&branchId=b` or `?branchId=a,b` → string[] of UUIDs. */
export const BranchIdsQuery = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform((v) =>
    v === undefined ? undefined : (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(",")).filter(Boolean),
  )
  .pipe(z.array(Uuid).max(200).optional());

export const Limit = z.coerce.number().int().min(1).max(200).default(50);

export const dateOnly = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
export const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
