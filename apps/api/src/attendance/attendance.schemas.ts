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
