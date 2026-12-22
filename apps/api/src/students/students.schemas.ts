import { z } from "zod";
import { IsoDate, Limit, Reason, Uuid } from "../common/schemas.js";

export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

/** International format (E.164). Spaces, dashes and brackets are ignored. */
export const Phone = z
  .string()
  .transform((v) => v.replace(/[\s()-]/g, ""))
  .pipe(z.string().regex(/^\+[1-9][0-9]{6,14}$/, "Use international format, e.g. +971 50 123 4567"));

const Email = z
  .email()
  .max(254)
  .nullish()
  .transform((v) => v?.toLowerCase() ?? null);

const Name = z.string().trim().min(1).max(80);

/** Not after today (one day of slack for time zones ahead of UTC). */
const PastDate = IsoDate.refine((d) => {
  const limit = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  return d <= limit;
}, "Cannot be in the future");

const StudentFields = {
  firstName: Name,
  lastName: Name,
  dateOfBirth: PastDate.nullish().transform((v) => v ?? null),
  gender: z
    .enum(["female", "male"])
    .nullish()
    .transform((v) => v ?? null),
  nationality: optionalText(80),
  phone: Phone.nullish().transform((v) => v ?? null),
  email: Email,
  address: optionalText(300),
  notes: optionalText(2000),
};

export const CreateStudentBody = z.strictObject({
  registeredBranchId: Uuid,
  ...StudentFields,
  /** Set after reviewing a POSSIBLE_DUPLICATE answer to create the record anyway. */
  confirmNotDuplicate: z.boolean().default(false),
  /** Optional: used only for duplicate detection (same guardian phone + same family name). */
  guardianPhoneHint: Phone.optional(),
});

export const UpdateStudentBody = z
  .strictObject({
    firstName: Name.optional(),
    lastName: Name.optional(),
    dateOfBirth: StudentFields.dateOfBirth.optional(),
    gender: StudentFields.gender.optional(),
    nationality: StudentFields.nationality.optional(),
    phone: StudentFields.phone.optional(),
    email: Email.optional(),
    address: StudentFields.address.optional(),
    notes: StudentFields.notes.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const ListStudentsQuery = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(["active", "withdrawn", "all"]).default("active"),
  limit: Limit,
  cursor: Uuid.optional(),
});

export const StatusChangeBody = z.strictObject({ reason: Reason });

export const MedicalBody = z.strictObject({
  conditions: optionalText(2000),
  allergies: optionalText(2000),
  medication: optionalText(2000),
  notes: optionalText(2000),
});

const GuardianFields = {
  fullName: z.string().trim().min(2).max(160),
  phone: Phone,
  altPhone: Phone.nullish().transform((v) => v ?? null),
  email: Email,
  address: optionalText(300),
  preferredChannel: z
    .enum(["phone", "whatsapp", "email"])
    .nullish()
    .transform((v) => v ?? null),
  whatsappOptIn: z.boolean().default(false),
};

export const NewGuardian = z.strictObject(GuardianFields);

export const UpdateGuardianBody = z
  .strictObject({
    fullName: GuardianFields.fullName.optional(),
    phone: GuardianFields.phone.optional(),
    altPhone: GuardianFields.altPhone.optional(),
    email: Email.optional(),
    address: GuardianFields.address.optional(),
    preferredChannel: GuardianFields.preferredChannel.optional(),
    whatsappOptIn: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

const LinkFlags = {
  relationship: z.string().trim().min(2).max(40),
  isPrimary: z.boolean().default(false),
  isBilling: z.boolean().default(false),
  isEmergency: z.boolean().default(false),
  canPickup: z.boolean().default(false),
};

/** Link an existing guardian (guardianId) or create one (guardian). */
export const LinkGuardianBody = z
  .strictObject({
    guardianId: Uuid.optional(),
    guardian: NewGuardian.optional(),
    ...LinkFlags,
  })
  .refine((v) => Boolean(v.guardianId) !== Boolean(v.guardian), {
    message: "Give either guardianId or guardian, not both",
    path: ["guardianId"],
  });

export const UpdateLinkBody = z
  .strictObject({
    relationship: LinkFlags.relationship.optional(),
    isPrimary: z.boolean().optional(),
    isBilling: z.boolean().optional(),
    isEmergency: z.boolean().optional(),
    canPickup: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const ConsentBody = z.strictObject({ guardianId: Uuid });

export const ListGuardiansQuery = z.object({
  phone: Phone.optional(),
  q: z.string().trim().min(2).max(80).optional(),
  limit: Limit,
});

export const EmergencyContactBody = z.strictObject({
  name: z.string().trim().min(2).max(160),
  relationship: z.string().trim().min(2).max(40),
  phone: Phone,
});

export const UpdateEmergencyContactBody = z
  .strictObject({
    name: EmergencyContactBody.shape.name.optional(),
    relationship: EmergencyContactBody.shape.relationship.optional(),
    phone: Phone.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
