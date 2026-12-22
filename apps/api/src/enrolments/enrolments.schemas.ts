import { z } from "zod";
import { IsoDate, Reason, Uuid } from "../common/schemas.js";

export const CreateEnrolmentBody = z.strictObject({ programmeId: Uuid, startDate: IsoDate });
export const EndEnrolmentBody = z.strictObject({ endDate: IsoDate, reason: Reason });
export const AddMemberBody = z.strictObject({ enrolmentId: Uuid, joinedOn: IsoDate });
export const LeaveClassBody = z.strictObject({ leftOn: IsoDate, reason: Reason });
export const WaitlistBody = z.strictObject({
  enrolmentId: Uuid,
  notes: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
});
export const PlaceBody = z.strictObject({ joinedOn: IsoDate });
export const RemoveWaitlistBody = z.strictObject({ reason: Reason });
