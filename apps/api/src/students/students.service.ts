import { Injectable } from "@nestjs/common";
import type { Permission } from "@redbelt/shared";
import type { z } from "zod";
import { type AccessContext, type BranchSet } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { ProblemError, Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type {
  EmergencyContact,
  Guardian,
  Prisma,
  Student,
  StudentGuardian,
  StudentMedical,
} from "../generated/prisma/client.js";
import type {
  ConsentBody,
  CreateStudentBody,
  EmergencyContactBody,
  LinkGuardianBody,
  ListGuardiansQuery,
  ListStudentsQuery,
  MedicalBody,
  UpdateEmergencyContactBody,
  UpdateGuardianBody,
  UpdateLinkBody,
  UpdateStudentBody,
} from "./students.schemas.js";

// ------------------------------------------------------------------------------------------------
// DTOs
// ------------------------------------------------------------------------------------------------

export function guardianDto(g: Guardian) {
  return {
    id: g.id,
    fullName: g.fullName,
    phone: g.phone,
    altPhone: g.altPhone,
    email: g.email,
    address: g.address,
    preferredChannel: g.preferredChannel,
    whatsappOptIn: g.whatsappOptIn,
    version: g.version,
  };
}

export function linkDto(l: StudentGuardian & { guardian?: Guardian }) {
  return {
    id: l.id,
    studentId: l.studentId,
    guardianId: l.guardianId,
    relationship: l.relationship,
    isPrimary: l.isPrimary,
    isBilling: l.isBilling,
    isEmergency: l.isEmergency,
    canPickup: l.canPickup,
    endedAt: l.endedAt?.toISOString() ?? null,
    endReason: l.endReason,
    version: l.version,
    ...(l.guardian ? { guardian: guardianDto(l.guardian) } : {}),
  };
}

export function contactDto(c: EmergencyContact) {
  return {
    id: c.id,
    studentId: c.studentId,
    name: c.name,
    relationship: c.relationship,
    phone: c.phone,
    isActive: c.isActive,
    version: c.version,
  };
}

export function studentDto(s: Student) {
  return {
    id: s.id,
    studentNo: s.studentNo,
    firstName: s.firstName,
    lastName: s.lastName,
    fullName: `${s.firstName} ${s.lastName}`,
    dateOfBirth: dateOnly(s.dateOfBirth),
    gender: s.gender,
    nationality: s.nationality,
    phone: s.phone,
    email: s.email,
    address: s.address,
    notes: s.notes,
    registeredBranchId: s.registeredBranchId,
    status: s.status as "active" | "withdrawn",
    consent: s.consentGuardianId
      ? { guardianId: s.consentGuardianId, recordedAt: s.consentRecordedAt!.toISOString() }
      : null,
    version: s.version,
    createdAt: s.createdAt.toISOString(),
    updatedAt: s.updatedAt.toISOString(),
  };
}

function medicalDto(studentId: string, m: StudentMedical | null) {
  return {
    studentId,
    conditions: m?.conditions ?? null,
    allergies: m?.allergies ?? null,
    medication: m?.medication ?? null,
    notes: m?.notes ?? null,
    version: m?.version ?? 0,
    updatedAt: m?.updatedAt.toISOString() ?? null,
  };
}

/**
 * Search by student number, name (every word must match the first or last name), or a phone number
 * (student's or a current guardian's) when the term has at least 6 digits.
 */
function searchWhere(term: string): Prisma.StudentWhereInput {
  const words = term.split(/\s+/).filter(Boolean).slice(0, 4);
  const digits = term.replace(/[^\d]/g, "");
  const or: Prisma.StudentWhereInput[] = [
    { studentNo: term.toUpperCase() },
    {
      AND: words.map((w) => ({
        OR: [
          { firstName: { contains: w, mode: "insensitive" as const } },
          { lastName: { contains: w, mode: "insensitive" as const } },
        ],
      })),
    },
  ];
  if (digits.length >= 6)
    or.push(
      { phone: { contains: digits } },
      { guardians: { some: { endedAt: null, guardian: { phone: { contains: digits } } } } },
    );
  return { OR: or };
}

function inScope(set: BranchSet): Prisma.StudentWhereInput {
  return set === "all" ? {} : { registeredBranchId: { in: [...set] } };
}

/** Changed keys only: medical values never go into the audit log. */
function changedKeys(before: Record<string, unknown>, after: Record<string, unknown>) {
  return Object.keys(after).filter((k) => (before[k] ?? null) !== (after[k] ?? null));
}

// ------------------------------------------------------------------------------------------------
// Service
// ------------------------------------------------------------------------------------------------

/**
 * Students, guardians, emergency contacts and medical information (STU-001..004, STU-007, GRD-001..003).
 * A student belongs to the organisation and is reached through its registered branch: every check is
 * "permission at the student's registered branch". RLS enforces the same branch visibility.
 */
@Injectable()
export class StudentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- students --------------------------------------------------------------------------------

  async list(access: AccessContext, q: z.infer<typeof ListStudentsQuery>, requested?: string[]) {
    const scope = access.resolveBranchFilter("student.read", requested);
    const term = q.q?.trim();
    const where: Prisma.StudentWhereInput = {
      ...inScope(scope),
      ...(q.status === "all" ? {} : { status: q.status }),
      ...(term ? searchWhere(term) : {}),
    };
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.student.findMany({
        where,
        include: {
          guardians: {
            where: { endedAt: null, isPrimary: true },
            include: { guardian: true },
            take: 1,
          },
        },
        orderBy: [{ lastName: "asc" }, { firstName: "asc" }, { id: "asc" }],
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, q.limit);
      return {
        data: page.map((s) => {
          const primary = s.guardians[0]?.guardian;
          return {
            ...studentDto(s),
            primaryGuardian: primary
              ? { id: primary.id, fullName: primary.fullName, phone: primary.phone }
              : null,
          };
        }),
        nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
      };
    });
  }

  async get(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.visible(tx, access, id, "student.read");
      const [links, contacts, history] = await Promise.all([
        tx.studentGuardian.findMany({
          where: { studentId: id },
          include: { guardian: true },
          orderBy: [
            { endedAt: { sort: "asc", nulls: "first" } },
            { isPrimary: "desc" },
            { createdAt: "asc" },
          ],
        }),
        tx.emergencyContact.findMany({
          where: { studentId: id },
          orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
        }),
        tx.studentStatusHistory.findMany({ where: { studentId: id }, orderBy: { at: "desc" } }),
      ]);
      return {
        ...studentDto(s),
        guardians: links.map(linkDto),
        emergencyContacts: contacts.map(contactDto),
        statusHistory: history.map((h) => ({ status: h.status, reason: h.reason, at: h.at.toISOString() })),
        canReadMedical: access.can("student.medical.read", s.registeredBranchId),
      };
    });
  }

  async create(access: AccessContext, body: z.infer<typeof CreateStudentBody>, meta: RequestMeta) {
    const branchId = body.registeredBranchId;
    if (!access.can("student.write", branchId)) {
      throw access.can("branch.read", branchId) || access.can("student.read", branchId)
        ? Problems.forbidden()
        : Problems.notFound("Branch");
    }
    if (!body.confirmNotDuplicate) {
      // Own transaction so its audit entry commits even though the answer is a 409.
      const duplicate = await this.prisma.scoped(access, async (tx) => {
        await assertBranchActive(tx, branchId);
        return this.checkDuplicates(tx, access, body);
      });
      if (duplicate) throw duplicate;
    }
    return this.prisma.scoped(access, async (tx) => {
      await assertBranchActive(tx, branchId);
      const s = await tx.student.create({
        data: {
          registeredBranchId: branchId,
          firstName: body.firstName,
          lastName: body.lastName,
          dateOfBirth: body.dateOfBirth ? toDate(body.dateOfBirth) : null,
          gender: body.gender,
          nationality: body.nationality,
          phone: body.phone,
          email: body.email,
          address: body.address,
          notes: body.notes,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await tx.studentStatusHistory.create({
        data: { studentId: s.id, status: "active", reason: "Registered", by: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId,
        action: "student.created",
        entity: "student",
        entityId: s.id,
        after: studentDto(s),
        reason: body.confirmNotDuplicate ? "Created after a possible-duplicate warning" : null,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return studentDto(s);
    });
  }

  /**
   * Possible duplicates (BR-STU-03, proposed): same normalised name + date of birth, or same family
   * name with a guardian on the same phone. Matches the caller can see are listed; matches at other
   * branches are only counted, so nothing about them leaks.
   */
  private async checkDuplicates(
    tx: Tx,
    access: AccessContext,
    body: z.infer<typeof CreateStudentBody>,
  ): Promise<ProblemError | null> {
    const dob = body.dateOfBirth ? toDate(body.dateOfBirth) : null;
    const phone = body.guardianPhoneHint ?? null;
    if (!dob && !phone) return null;
    const [row] = await tx.$queryRaw<{ total: number }[]>`
      SELECT student_duplicate_count(${body.firstName}, ${body.lastName}, ${dob}::date, ${phone}) AS total`;
    const total = row?.total ?? 0;
    if (!total) return null;
    const visible = await tx.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM students s
      WHERE (${dob}::date IS NOT NULL AND s.date_of_birth = ${dob}::date
             AND person_name_key(s.first_name, s.last_name) = person_name_key(${body.firstName}, ${body.lastName}))
         OR (${phone}::text IS NOT NULL AND lower(btrim(s.last_name)) = lower(btrim(${body.lastName}))
             AND EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
                         WHERE sg.student_id = s.id AND sg.ended_at IS NULL AND g.phone = ${phone}))
`;
    // RLS shows rows at any assigned branch; only those where the caller holds student.read are listed.
    const readable = access.branchesFor("student.read");
    const ids = visible.map((v) => v.id);
    const where = { id: { in: ids }, ...inScope(readable) };
    const [shown, rows] = ids.length
      ? await Promise.all([tx.student.count({ where }), tx.student.findMany({ where, take: 20 })])
      : [0, []];
    const hidden = Math.max(0, total - shown);
    if (hidden)
      // A hint about records at other branches is a disclosure: log who asked (OD-031).
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: body.registeredBranchId,
        action: "student.duplicate_check.hidden_match",
        entity: "student",
        after: { hiddenMatches: hidden },
      });
    return new ProblemError(
      409,
      "POSSIBLE_DUPLICATE",
      "This student may already be registered",
      hidden
        ? `${hidden} possible match${hidden === 1 ? " is" : "es are"} registered at a branch you cannot see; ask a manager before creating a new record.`
        : "Check the matches; if this is a different person, confirm to create the record.",
      undefined,
      {
        matches: rows.map((s) => ({
          id: s.id,
          studentNo: s.studentNo,
          fullName: `${s.firstName} ${s.lastName}`,
          dateOfBirth: dateOnly(s.dateOfBirth),
          registeredBranchId: s.registeredBranchId,
          status: s.status,
        })),
        hiddenMatches: hidden,
      },
    );
  }

  async update(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateStudentBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.locked(tx, access, id, version, "student.write");
      const after = await tx.student.update({
        where: { id },
        data: {
          ...body,
          ...(body.dateOfBirth !== undefined
            ? { dateOfBirth: body.dateOfBirth ? toDate(body.dateOfBirth) : null }
            : {}),
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: after.registeredBranchId,
        action: "student.updated",
        entity: "student",
        entityId: id,
        before: studentDto(before),
        after: studentDto(after),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return studentDto(after);
    });
  }

  /** Withdrawal keeps every record (BR-STU-05). Ending enrolments follows once enrolments exist. */
  async setStatus(
    access: AccessContext,
    id: string,
    version: number,
    status: "active" | "withdrawn",
    reason: string,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.locked(tx, access, id, version, "student.write");
      if (before.status === status)
        throw Problems.conflict(
          status === "active" ? "STUDENT_ALREADY_ACTIVE" : "STUDENT_ALREADY_WITHDRAWN",
          status === "active" ? "Student is already active" : "Student is already withdrawn",
        );
      if (status === "active") await assertBranchActive(tx, before.registeredBranchId);
      const after = await tx.student.update({
        where: { id },
        data: { status, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await tx.studentStatusHistory.create({ data: { studentId: id, status, reason, by: access.userId } });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: after.registeredBranchId,
        action: status === "active" ? "student.reactivated" : "student.withdrawn",
        entity: "student",
        entityId: id,
        before: { status: before.status },
        after: { status: after.status },
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return studentDto(after);
    });
  }

  // ---- medical ---------------------------------------------------------------------------------

  async getMedical(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      await this.visible(tx, access, id, "student.medical.read");
      return medicalDto(id, await tx.studentMedical.findUnique({ where: { studentId: id } }));
    });
  }

  /** If-Match "0" creates the record; otherwise the current medical version. */
  async putMedical(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof MedicalBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.visible(tx, access, id, "student.medical.read");
      access.requireAt("student.write", s.registeredBranchId);
      await tx.$queryRaw`SELECT id FROM students WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.studentMedical.findUnique({ where: { studentId: id } });
      if ((before?.version ?? 0) !== version) throw Problems.stale();
      const after = before
        ? await tx.studentMedical.update({
            where: { studentId: id },
            data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
          })
        : await tx.studentMedical.create({ data: { studentId: id, ...body, updatedBy: access.userId } });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action: "student.medical.updated",
        entity: "student",
        entityId: id,
        // Field names only: medical details never enter the audit log.
        after: { changedFields: changedKeys(before ?? {}, body) },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return medicalDto(id, after);
    });
  }

  // ---- guardians -------------------------------------------------------------------------------

  async listGuardians(access: AccessContext, q: z.infer<typeof ListGuardiansQuery>) {
    if (!q.phone && !q.q)
      throw Problems.validation([{ path: "q", message: "Give a phone number or a name" }]);
    const scope = access.branchesFor("student.read");
    const where: Prisma.GuardianWhereInput = {
      ...(scope === "all"
        ? {}
        : {
            OR: [
              { createdBranchId: { in: [...scope] } },
              { students: { some: { student: { registeredBranchId: { in: [...scope] } } } } },
            ],
          }),
      ...(q.phone ? { phone: q.phone } : {}),
      ...(q.q ? { fullName: { contains: q.q, mode: "insensitive" } } : {}),
    };
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.guardian.findMany({ where, orderBy: { fullName: "asc" }, take: q.limit });
      return { data: rows.map(guardianDto) };
    });
  }

  async linkGuardian(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof LinkGuardianBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.visible(tx, access, studentId, "student.write");
      await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId}::uuid FOR UPDATE`;
      let guardian: Guardian;
      if (body.guardianId) {
        guardian = await this.visibleGuardian(tx, access, body.guardianId);
        const open = await tx.studentGuardian.findFirst({
          where: { studentId, guardianId: guardian.id, endedAt: null },
          select: { id: true },
        });
        if (open) throw Problems.conflict("GUARDIAN_ALREADY_LINKED", "This guardian is already linked");
      } else {
        guardian = await tx.guardian.create({
          data: {
            ...body.guardian!,
            createdBranchId: s.registeredBranchId,
            createdBy: access.userId,
            updatedBy: access.userId,
          },
        });
        await this.audit.record(tx, {
          actorUserId: access.userId,
          branchId: s.registeredBranchId,
          action: "guardian.created",
          entity: "guardian",
          entityId: guardian.id,
          after: guardianDto(guardian),
          ip: meta.ip,
          requestId: meta.requestId,
        });
      }
      if (body.isPrimary) await this.clearPrimary(tx, studentId, access.userId);
      const link = await tx.studentGuardian.create({
        data: {
          studentId,
          guardianId: guardian.id,
          relationship: body.relationship,
          isPrimary: body.isPrimary,
          isBilling: body.isBilling,
          isEmergency: body.isEmergency,
          canPickup: body.canPickup,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action: "student.guardian.linked",
        entity: "student",
        entityId: studentId,
        after: linkDto(link),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return linkDto({ ...link, guardian });
    });
  }

  async updateLink(
    access: AccessContext,
    linkId: string,
    version: number,
    body: z.infer<typeof UpdateLinkBody>,
    meta: RequestMeta,
  ) {
    return this.mutateLink(access, linkId, version, meta, "student.guardian.updated", async (tx, link) => {
      if (body.isPrimary) await this.clearPrimary(tx, link.studentId, access.userId, link.id);
      return tx.studentGuardian.update({
        where: { id: link.id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
    });
  }

  async endLink(access: AccessContext, linkId: string, version: number, reason: string, meta: RequestMeta) {
    return this.mutateLink(
      access,
      linkId,
      version,
      meta,
      "student.guardian.unlinked",
      async (tx, link) => {
        // Lock the student row: recordConsent locks it too, so the two cannot interleave.
        const [s] = await tx.$queryRaw<{ consent_guardian_id: string | null }[]>`
          SELECT consent_guardian_id FROM students WHERE id = ${link.studentId}::uuid FOR UPDATE`;
        if (s?.consent_guardian_id === link.guardianId)
          throw Problems.conflict(
            "GUARDIAN_GAVE_CONSENT",
            "This guardian gave the recorded consent",
            "Record consent from another linked guardian first.",
          );
        return tx.studentGuardian.update({
          where: { id: link.id },
          data: {
            isPrimary: false,
            endedAt: new Date(),
            endedBy: access.userId,
            endReason: reason,
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
        });
      },
      reason,
    );
  }

  private async mutateLink(
    access: AccessContext,
    linkId: string,
    version: number,
    meta: RequestMeta,
    action: string,
    fn: (tx: Tx, link: StudentGuardian) => Promise<StudentGuardian>,
    reason: string | null = null,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const link = await tx.studentGuardian.findUnique({ where: { id: linkId } });
      if (!link) throw Problems.notFound("Guardian link");
      const s = await this.visible(tx, access, link.studentId, "student.write", "Guardian link");
      const locked = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM student_guardians WHERE id = ${linkId}::uuid FOR UPDATE`;
      if (locked[0]!.version !== version) throw Problems.stale();
      if (link.endedAt) throw Problems.conflict("LINK_ENDED", "This guardian link has ended");
      const after = await fn(tx, link);
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action,
        entity: "student",
        entityId: link.studentId,
        before: linkDto(link),
        after: linkDto(after),
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return linkDto(after);
    });
  }

  private async clearPrimary(tx: Tx, studentId: string, userId: string, exceptLinkId?: string) {
    await tx.studentGuardian.updateMany({
      where: {
        studentId,
        endedAt: null,
        isPrimary: true,
        ...(exceptLinkId ? { id: { not: exceptLinkId } } : {}),
      },
      data: { isPrimary: false, version: { increment: 1 }, updatedAt: new Date(), updatedBy: userId },
    });
  }

  async updateGuardian(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateGuardianBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.visibleGuardian(tx, access, id);
      // Editable where the caller may write students: the creating branch or a linked student's branch.
      const branches = await this.guardianBranches(tx, before);
      const writable = branches.filter((b) => access.can("student.write", b));
      if (!writable.length) throw Problems.forbidden();
      const locked = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM guardians WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked[0]!.version !== version) throw Problems.stale();
      const after = await tx.guardian.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: writable[0]!,
        action: "guardian.updated",
        entity: "guardian",
        entityId: id,
        before: guardianDto(before),
        after: guardianDto(after),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return guardianDto(after);
    });
  }

  /** OD-015a: explicit guardian consent for keeping a minor's data (who and when). */
  async recordConsent(
    access: AccessContext,
    studentId: string,
    version: number,
    body: z.infer<typeof ConsentBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.locked(tx, access, studentId, version, "student.write");
      const [link] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM student_guardians
        WHERE student_id = ${studentId}::uuid AND guardian_id = ${body.guardianId}::uuid AND ended_at IS NULL
        FOR SHARE`;
      if (!link)
        throw Problems.business(
          "GUARDIAN_NOT_LINKED",
          "Consent must come from a guardian linked to this student",
        );
      const after = await tx.student.update({
        where: { id: studentId },
        data: {
          consentGuardianId: body.guardianId,
          consentRecordedAt: new Date(),
          consentRecordedBy: access.userId,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: after.registeredBranchId,
        action: "student.consent.recorded",
        entity: "student",
        entityId: studentId,
        before: { consent: studentDto(before).consent },
        after: { consent: studentDto(after).consent },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return studentDto(after);
    });
  }

  // ---- emergency contacts ----------------------------------------------------------------------

  async addContact(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof EmergencyContactBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.visible(tx, access, studentId, "student.write");
      const c = await tx.emergencyContact.create({
        data: { studentId, ...body, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action: "student.emergency_contact.added",
        entity: "student",
        entityId: studentId,
        after: contactDto(c),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return contactDto(c);
    });
  }

  async updateContact(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateEmergencyContactBody> | { isActive: false },
    meta: RequestMeta,
    reason: string | null = null,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.emergencyContact.findUnique({ where: { id } });
      if (!before) throw Problems.notFound("Emergency contact");
      const s = await this.visible(tx, access, before.studentId, "student.write", "Emergency contact");
      const locked = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM emergency_contacts WHERE id = ${id}::uuid FOR UPDATE`;
      if (locked[0]!.version !== version) throw Problems.stale();
      if (!before.isActive) throw Problems.conflict("CONTACT_INACTIVE", "This contact is no longer active");
      const after = await tx.emergencyContact.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: s.registeredBranchId,
        action:
          "isActive" in body ? "student.emergency_contact.removed" : "student.emergency_contact.updated",
        entity: "student",
        entityId: before.studentId,
        before: contactDto(before),
        after: contactDto(after),
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return contactDto(after);
    });
  }

  // ---- helpers ---------------------------------------------------------------------------------

  /**
   * Load a student the caller may act on with `permission`. Not visible at all → 404; visible
   * (student.read) but without the permission → 403.
   */
  private async visible(
    tx: Tx,
    access: AccessContext,
    id: string,
    permission: Permission,
    entity = "Student",
  ): Promise<Student> {
    const s = await tx.student.findUnique({ where: { id } });
    if (!s) throw Problems.notFound(entity);
    const branch = s.registeredBranchId;
    if (access.can(permission, branch)) return s;
    if (access.can("student.read", branch)) throw Problems.forbidden();
    throw Problems.notFound(entity);
  }

  private async locked(
    tx: Tx,
    access: AccessContext,
    id: string,
    version: number,
    permission: Permission,
  ): Promise<Student> {
    await this.visible(tx, access, id, permission);
    const rows = await tx.$queryRaw<
      { version: number }[]
    >`SELECT version FROM students WHERE id = ${id}::uuid FOR UPDATE`;
    if (rows[0]!.version !== version) throw Problems.stale();
    return tx.student.findUniqueOrThrow({ where: { id } });
  }

  private async guardianBranches(tx: Tx, g: Guardian): Promise<string[]> {
    const links = await tx.studentGuardian.findMany({
      where: { guardianId: g.id },
      select: { student: { select: { registeredBranchId: true } } },
    });
    return [...new Set([g.createdBranchId, ...links.map((l) => l.student.registeredBranchId)])];
  }

  private async visibleGuardian(tx: Tx, access: AccessContext, id: string): Promise<Guardian> {
    const g = await tx.guardian.findUnique({ where: { id } });
    if (!g) throw Problems.notFound("Guardian");
    const branches = await this.guardianBranches(tx, g);
    if (!branches.some((b) => access.can("student.read", b) || access.can("student.write", b)))
      throw Problems.notFound("Guardian");
    return g;
  }
}
