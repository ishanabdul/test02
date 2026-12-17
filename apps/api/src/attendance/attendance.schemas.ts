import { z } from "zod";
import { IsoDate, Reason, Uuid } from "../common/schemas.js";

export const AttendanceStatus = z.enum(["present", "absent", "late", "excused"]);
const Note = z
  .string()
  .trim()
  .max(300)
  .nullish()
  .transform((v) => v || null);

export const MarkBody = z.strictObject({
  marks: z
    .array(z.strictObject({ studentId: Uuid, status: AttendanceStatus, note: Note }))
    .min(1)
    .max(300)
    .refine((v) => new Set(v.map((m) => m.studentId)).size === v.length, "A student is listed twice"),
});
export const MakeupBody = z.strictObject({ studentId: Uuid, status: AttendanceStatus, note: Note });
export const CorrectBody = z.strictObject({ status: AttendanceStatus, reason: Reason });
export const StudentAttendanceQuery = z
  .object({ from: IsoDate, to: IsoDate })
  .refine((v) => v.to >= v.from, { message: "'to' must not be before 'from'", path: ["to"] })
  .refine((v) => (Date.parse(v.to) - Date.parse(v.from)) / 86_400_000 <= 366, {
    message: "Ask for at most a year at a time",
    path: ["to"],
  });

// ---- offline sync (ATT-007) ------------------------------------------------------------------------

export const OfflinePackQuery = z.object({
  days: z.coerce.number().int().min(0).max(7).default(7),
});

export const SyncBody = z.strictObject({
  deviceId: z.string().trim().min(1).max(100),
  marks: z
    .array(
      z.strictObject({
        clientUuid: Uuid,
        sessionId: Uuid,
        studentId: Uuid,
        status: AttendanceStatus,
        /** The record's version the device saw when it marked; null when there was no record. */
        baseVersion: z.number().int().min(1).nullable(),
        recordedAtDevice: z.iso.datetime({ offset: true }),
      }),
    )
    .min(1)
    .max(500)
    .refine((v) => new Set(v.map((m) => m.clientUuid)).size === v.length, "A mark is listed twice"),
});

export const SyncReviewsQuery = z.object({
  status: z.enum(["open", "resolved"]).default("open"),
});

export const ResolveReviewBody = z.strictObject({
  action: z.enum(["apply", "dismiss"]),
  reason: Reason,
  /** The attendance record's version the reviewer saw (null when there was none). Required to apply. */
  currentVersion: z.number().int().min(1).nullable().optional(),
});
