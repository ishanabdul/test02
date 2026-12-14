import { z } from "zod";
import { IsoDate, Reason, Uuid } from "../common/schemas.js";

const Name = (max: number) => z.string().trim().min(2).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const nonEmpty = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape).refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const CreateActivityBody = z.strictObject({ name: Name(60) });
export const UpdateActivityBody = nonEmpty({ name: Name(60).optional(), isActive: z.boolean().optional() });

export const CreateLevelBody = z.strictObject({
  name: Name(60),
  /** Position in the progression; defaults to after the last level. */
  sortOrder: z.number().int().min(0).max(1000).optional(),
});
export const UpdateLevelBody = nonEmpty({
  name: Name(60).optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});

const Age = z
  .number()
  .int()
  .min(0)
  .max(120)
  .nullish()
  .transform((v) => v ?? null);
export const CreateAgeGroupBody = z
  .strictObject({ name: Name(60), minAge: Age, maxAge: Age })
  .refine((v) => v.minAge === null || v.maxAge === null || v.minAge <= v.maxAge, {
    message: "Minimum age must not be above maximum age",
    path: ["maxAge"],
  });
export const UpdateAgeGroupBody = nonEmpty({
  name: Name(60).optional(),
  minAge: Age.optional(),
  maxAge: Age.optional(),
  isActive: z.boolean().optional(),
});

export const ListCatalogueQuery = z.object({ status: z.enum(["active", "all"]).default("active") });

export const CreateProgrammeBody = z.strictObject({
  branchId: Uuid,
  activityId: Uuid,
  levelId: Uuid.nullish().transform((v) => v ?? null),
  ageGroupId: Uuid.nullish().transform((v) => v ?? null),
  name: Name(120),
  description: optionalText(1000),
});
export const UpdateProgrammeBody = nonEmpty({
  name: Name(120).optional(),
  description: optionalText(1000).optional(),
  levelId: Uuid.nullish().optional(),
  ageGroupId: Uuid.nullish().optional(),
  isActive: z.boolean().optional(),
});
export const ListProgrammesQuery = z.object({
  activityId: Uuid.optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

/** Not after today (one day of slack for time zones ahead of UTC). */
const PastDate = IsoDate.refine(
  (d) => d <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
  "Cannot be in the future",
);

export const AwardRankBody = z.strictObject({
  activityId: Uuid,
  levelId: Uuid,
  awardedOn: PastDate,
  /** Branch where it was awarded; defaults to the student's registered branch. */
  branchId: Uuid.optional(),
  notes: optionalText(500),
});
export const VoidRankBody = z.strictObject({ reason: Reason });
