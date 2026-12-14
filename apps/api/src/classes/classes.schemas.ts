import { z } from "zod";
import { BranchIdsQuery, IsoDate, Reason, Uuid } from "../common/schemas.js";

const Name = (max: number) => z.string().trim().min(2).max(max);
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM (24-hour)");
const nonEmpty = <T extends z.ZodRawShape>(shape: T) =>
  z.strictObject(shape).refine((v) => Object.keys(v).length > 0, "Nothing to update");
const optUuid = Uuid.nullish().transform((v) => v ?? null);

/** OD-033: sessions are generated this many weeks ahead by default, at most HORIZON_MAX_WEEKS. */
export const HORIZON_DEFAULT_WEEKS = 8;
export const HORIZON_MAX_WEEKS = 26;

// ---- facilities ---------------------------------------------------------------------------------

export const CreateFacilityBody = z.strictObject({
  branchId: Uuid,
  name: Name(80),
  kind: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v || null),
  capacity: z
    .number()
    .int()
    .min(1)
    .max(10000)
    .nullish()
    .transform((v) => v ?? null),
});
export const UpdateFacilityBody = nonEmpty({
  name: Name(80).optional(),
  kind: z.string().trim().max(40).nullish().optional(),
  capacity: z.number().int().min(1).max(10000).nullish().optional(),
  isActive: z.boolean().optional(),
});
export const ListFacilitiesQuery = z.object({
  branchId: BranchIdsQuery,
  status: z.enum(["active", "all"]).default("active"),
});

// ---- classes ------------------------------------------------------------------------------------

export const CoachList = z
  .array(z.strictObject({ employeeId: Uuid, role: z.enum(["lead", "assistant"]).default("lead") }))
  .max(10)
  .refine((v) => new Set(v.map((c) => c.employeeId)).size === v.length, "A coach is listed twice");

export const CreateClassBody = z.strictObject({
  branchId: Uuid,
  programmeId: Uuid,
  name: Name(120),
  facilityId: optUuid,
  capacity: z.number().int().min(1).max(1000),
  coaches: CoachList.default([]),
});
export const UpdateClassBody = nonEmpty({
  name: Name(120).optional(),
  facilityId: Uuid.nullish().optional(),
  capacity: z.number().int().min(1).max(1000).optional(),
});
export const CloseClassBody = z.strictObject({ reason: Reason });
export const SetCoachesBody = z.strictObject({ coaches: CoachList });
export const ListClassesQuery = z.object({
  branchId: BranchIdsQuery,
  programmeId: Uuid.optional(),
  status: z.enum(["active", "inactive", "all"]).default("active"),
});

// ---- schedules and sessions ---------------------------------------------------------------------

const Until = IsoDate.optional();

export const CreateScheduleBody = z
  .strictObject({
    /** ISO weekday: 1 = Monday … 7 = Sunday. */
    weekday: z.number().int().min(1).max(7),
    startTime: Time,
    endTime: Time,
    validFrom: IsoDate,
    validTo: IsoDate.nullish().transform((v) => v ?? null),
    /** Generate sessions up to this date (default: OD-033 horizon). */
    generateUntil: Until,
  })
  .refine((v) => v.endTime > v.startTime, { message: "End time must be after start time", path: ["endTime"] })
  .refine((v) => v.validTo === null || v.validTo >= v.validFrom, {
    message: "Last date must not be before the first date",
    path: ["validTo"],
  });
export const EndScheduleBody = z.strictObject({
  /** Last date the schedule runs; later sessions are cancelled. */
  lastDate: IsoDate,
  reason: Reason,
});
export const GenerateSessionsBody = z.strictObject({ until: IsoDate });

const OneOff = {
  date: IsoDate,
  startTime: Time,
  endTime: Time,
};
const timesOrdered = { message: "End time must be after start time", path: ["endTime"] };
export const CreateSessionBody = z.strictObject(OneOff).refine((v) => v.endTime > v.startTime, timesOrdered);
export const CancelSessionBody = z.strictObject({ reason: Reason });
export const RescheduleSessionBody = z
  .strictObject({ ...OneOff, reason: Reason })
  .refine((v) => v.endTime > v.startTime, timesOrdered);

export const ListSessionsQuery = z
  .object({
    from: IsoDate,
    to: IsoDate,
    branchId: BranchIdsQuery,
    classId: Uuid.optional(),
    includeCancelled: z
      .enum(["true", "false"])
      .default("true")
      .transform((v) => v === "true"),
  })
  .refine((v) => v.to >= v.from, { message: "'to' must not be before 'from'", path: ["to"] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 62, {
    message: "Ask for at most 62 days at a time",
    path: ["to"],
  });
