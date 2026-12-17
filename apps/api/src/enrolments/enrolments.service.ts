import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { ClassMember, Enrolment } from "../generated/prisma/client.js";
import type { AddMemberBody, CreateEnrolmentBody, WaitlistBody } from "./enrolments.schemas.js";

const enrolmentDto = (e: Enrolment & { programme?: { name: string } }) => ({
  id: e.id,
  branchId: e.branchId,
  studentId: e.studentId,
  programmeId: e.programmeId,
  programmeName: e.programme?.name,
  status: e.status,
  startDate: dateOnly(e.startDate)!,
  endDate: dateOnly(e.endDate),
  endReason: e.endReason,
  version: e.version,
});

const memberDto = (m: ClassMember) => ({
  id: m.id,
  classId: m.classId,
  enrolmentId: m.enrolmentId,
  studentId: m.studentId,
  joinedOn: dateOnly(m.joinedOn)!,
  leftOn: dateOnly(m.leftOn),
  leftReason: m.leftReason,
  version: m.version,
});

/** Today's date at the branch (YYYY-MM-DD). */
export async function branchToday(tx: Tx, branchId: string): Promise<string> {
  const r = await tx.$queryRaw<{ today: Date }[]>`
    SELECT (now() AT TIME ZONE timezone)::date AS today FROM branches WHERE id = ${branchId}::uuid`;
  return dateOnly(r[0]!.today)!;
}

@Injectable()
export class EnrolmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- programme enrolments ----------------------------------------------------------------------

  async listForStudent(access: AccessContext, studentId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.student(tx, access, studentId, "enrolment.read");
      const rows = await tx.enrolment.findMany({
        where: { studentId: s.id },
        include: {
          programme: { select: { name: true } },
          members: { include: { class: { select: { name: true } } }, orderBy: { joinedOn: "desc" } },
          waitlist: { where: { status: "waiting" }, include: { class: { select: { name: true } } } },
        },
        orderBy: [{ status: "asc" }, { startDate: "desc" }],
      });
      return {
        data: rows.map((e) => ({
          ...enrolmentDto(e),
          classes: e.members.map((m) => ({ ...memberDto(m), className: m.class.name })),
          waiting: e.waitlist.map((w) => ({ id: w.id, classId: w.classId, className: w.class.name })),
        })),
      };
    });
  }

  async create(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof CreateEnrolmentBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.student(tx, access, studentId, "enrolment.write");
      if (s.status !== "active")
        throw Problems.conflict("STUDENT_WITHDRAWN", "Reactivate the student before enrolling them");
      // OD-036: students enrol at the branch they are registered at.
      const p = await tx.programme.findFirst({
        where: { id: body.programmeId, branchId: s.registeredBranchId },
      });
      if (!p)
        throw Problems.validation([
          { path: "programmeId", message: "Choose a programme at the student's registered branch" },
        ]);
      if (!p.isActive) throw Problems.business("PROGRAMME_INACTIVE", "This programme is no longer offered");
      const existing = await tx.enrolment.findFirst({
        where: { studentId, programmeId: p.id, status: "active" },
      });
      if (existing)
        throw Problems.conflict("ALREADY_ENROLLED", "The student is already enrolled in this programme");
      const e = await tx.enrolment.create({
        data: {
          branchId: p.branchId,
          studentId,
          programmeId: p.id,
          startDate: toDate(body.startDate),
          createdBy: access.userId,
          updatedBy: access.userId,
        },
        include: { programme: { select: { name: true } } },
      });
      await this.log(
        tx,
        access,
        meta,
        "enrolment.created",
        "student",
        studentId,
        null,
        enrolmentDto(e),
        e.branchId,
      );
      return enrolmentDto(e);
    });
  }

  /** End an enrolment: the student leaves its classes and waiting lists on the same date. */
  async end(
    access: AccessContext,
    id: string,
    version: number,
    endDate: string,
    reason: string,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const e = await tx.enrolment.findUnique({ where: { id } });
      if (!e || !access.can("enrolment.read", e.branchId)) throw Problems.notFound("Enrolment");
      access.requireAt("enrolment.write", e.branchId);
      await lockVersion(tx, "enrolments", id, version, "Enrolment");
      if (e.status !== "active")
        throw Problems.conflict("ENROLMENT_ENDED", "This enrolment has already ended");
      if (endDate < dateOnly(e.startDate)!)
        throw Problems.validation([{ path: "endDate", message: "Must not be before the start date" }]);
      // OD-040: memberships are not ended silently (money may be involved); staff cancel them first.
      const running = await tx.membership.findFirst({
        where: { enrolmentId: id, status: { not: "cancelled" }, endDate: { gt: toDate(endDate) } },
      });
      if (running)
        throw Problems.conflict(
          "MEMBERSHIP_RUNNING",
          "A membership on this enrolment runs past this date",
          `Cancel or shorten the membership "${running.planName}" first.`,
        );
      const after = await tx.enrolment.update({
        where: { id },
        data: {
          status: "ended",
          endDate: toDate(endDate),
          endReason: reason,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
        include: { programme: { select: { name: true } } },
      });
      const left = await tx.$executeRaw`
        UPDATE class_members SET left_on = greatest(joined_on, ${endDate}::date), left_reason = ${reason},
               version = version + 1, updated_at = now(), updated_by = ${access.userId}::uuid
         WHERE enrolment_id = ${id}::uuid AND left_on IS NULL`;
      await tx.waitlistEntry.updateMany({
        where: { enrolmentId: id, status: "waiting" },
        data: {
          status: "removed",
          resolvedAt: new Date(),
          resolvedBy: access.userId,
          resolutionReason: reason,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "enrolment.ended",
        "student",
        e.studentId,
        enrolmentDto(e),
        { ...enrolmentDto(after), classesLeft: left },
        e.branchId,
        reason,
      );
      return enrolmentDto(after);
    });
  }

  // ---- class roster and waiting list ------------------------------------------------------------

  async roster(access: AccessContext, classId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const c = await this.readableClass(tx, access, classId);
      const today = await branchToday(tx, c.branchId);
      const members = await tx.classMember.findMany({
        where: { classId, OR: [{ leftOn: null }, { leftOn: { gte: toDate(today) } }] },
        include: { student: { select: { firstName: true, lastName: true, studentNo: true } } },
        orderBy: [{ student: { firstName: "asc" } }, { student: { lastName: "asc" } }],
      });
      const waiting = await tx.waitlistEntry.findMany({
        where: { classId, status: "waiting" },
        include: { student: { select: { firstName: true, lastName: true, studentNo: true } } },
        orderBy: { createdAt: "asc" },
      });
      const current = members.filter((m) => m.leftOn === null).length;
      const name = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`;
      return {
        classId,
        capacity: c.capacity,
        placesTaken: current,
        placesLeft: Math.max(0, c.capacity - current),
        members: members.map((m) => ({
          ...memberDto(m),
          studentName: name(m.student),
          studentNo: m.student.studentNo,
        })),
        waiting: waiting.map((w, i) => ({
          id: w.id,
          position: i + 1,
          enrolmentId: w.enrolmentId,
          studentId: w.studentId,
          studentName: name(w.student),
          studentNo: w.student.studentNo,
          notes: w.notes,
          since: w.createdAt.toISOString(),
        })),
      };
    });
  }

  async addMember(
    access: AccessContext,
    classId: string,
    body: z.infer<typeof AddMemberBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const { c, e } = await this.classAndEnrolment(tx, access, classId, body.enrolmentId);
      if (body.joinedOn < dateOnly(e.startDate)!)
        throw Problems.validation([
          { path: "joinedOn", message: "Must not be before the enrolment started" },
        ]);
      await this.requirePlace(tx, c.id, c.capacity);
      const m = await tx.classMember.create({
        data: {
          branchId: c.branchId,
          classId,
          enrolmentId: e.id,
          studentId: e.studentId,
          joinedOn: toDate(body.joinedOn),
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.member_added",
        "class",
        classId,
        null,
        memberDto(m),
        c.branchId,
      );
      return memberDto(m);
    });
  }

  async leave(
    access: AccessContext,
    id: string,
    version: number,
    leftOn: string,
    reason: string,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const m = await tx.classMember.findUnique({ where: { id } });
      if (!m || !(access.can("enrolment.read", m.branchId) || access.can("class.read", m.branchId)))
        throw Problems.notFound("Class member");
      access.requireAt("enrolment.write", m.branchId);
      await lockVersion(tx, "class_members", id, version, "Class member");
      if (m.leftOn) throw Problems.conflict("ALREADY_LEFT", "The student has already left this class");
      if (leftOn < dateOnly(m.joinedOn)!)
        throw Problems.validation([{ path: "leftOn", message: "Must not be before the date they joined" }]);
      const after = await tx.classMember.update({
        where: { id },
        data: {
          leftOn: toDate(leftOn),
          leftReason: reason,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.member_left",
        "class",
        m.classId,
        memberDto(m),
        memberDto(after),
        m.branchId,
        reason,
      );
      return memberDto(after);
    });
  }

  async addToWaitlist(
    access: AccessContext,
    classId: string,
    body: z.infer<typeof WaitlistBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const { c, e } = await this.classAndEnrolment(tx, access, classId, body.enrolmentId);
      const taken = await tx.classMember.count({ where: { classId, leftOn: null } });
      if (taken < c.capacity)
        throw Problems.conflict(
          "PLACES_AVAILABLE",
          "This class has places",
          "Add the student to the class instead.",
        );
      const already = await tx.waitlistEntry.findFirst({
        where: { classId, studentId: e.studentId, status: "waiting" },
      });
      if (already) throw Problems.conflict("ALREADY_WAITING", "The student is already on this waiting list");
      const w = await tx.waitlistEntry.create({
        data: {
          branchId: c.branchId,
          classId,
          enrolmentId: e.id,
          studentId: e.studentId,
          notes: body.notes,
          createdBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.waitlist_added",
        "class",
        classId,
        null,
        { studentId: w.studentId, enrolmentId: w.enrolmentId },
        c.branchId,
      );
      return { id: w.id, classId, studentId: w.studentId, status: w.status };
    });
  }

  /** OD-037: staff place someone from the waiting list when a place frees; nothing is automatic. */
  async place(access: AccessContext, entryId: string, joinedOn: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const w = await tx.waitlistEntry.findUnique({ where: { id: entryId } });
      if (!w || !(access.can("enrolment.read", w.branchId) || access.can("class.read", w.branchId)))
        throw Problems.notFound("Waiting list entry");
      const { c, e } = await this.classAndEnrolment(tx, access, w.classId, w.enrolmentId);
      if (w.status !== "waiting") throw Problems.conflict("NOT_WAITING", "This entry is no longer waiting");
      if (joinedOn < dateOnly(e.startDate)!)
        throw Problems.validation([
          { path: "joinedOn", message: "Must not be before the enrolment started" },
        ]);
      await this.requirePlace(tx, c.id, c.capacity);
      const m = await tx.classMember.create({
        data: {
          branchId: c.branchId,
          classId: c.id,
          enrolmentId: e.id,
          studentId: e.studentId,
          joinedOn: toDate(joinedOn),
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await tx.waitlistEntry.update({
        where: { id: entryId },
        data: { status: "placed", resolvedAt: new Date(), resolvedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.waitlist_placed",
        "class",
        c.id,
        null,
        memberDto(m),
        c.branchId,
      );
      return memberDto(m);
    });
  }

  async removeFromWaitlist(access: AccessContext, entryId: string, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const w = await tx.waitlistEntry.findUnique({ where: { id: entryId } });
      if (!w || !(access.can("enrolment.read", w.branchId) || access.can("class.read", w.branchId)))
        throw Problems.notFound("Waiting list entry");
      access.requireAt("enrolment.write", w.branchId);
      const locked = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM waitlist_entries WHERE id = ${entryId}::uuid FOR UPDATE`;
      if (locked[0]?.status !== "waiting")
        throw Problems.conflict("NOT_WAITING", "This entry is no longer waiting");
      await tx.waitlistEntry.update({
        where: { id: entryId },
        data: {
          status: "removed",
          resolvedAt: new Date(),
          resolvedBy: access.userId,
          resolutionReason: reason,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.waitlist_removed",
        "class",
        w.classId,
        { studentId: w.studentId },
        null,
        w.branchId,
        reason,
      );
      return { id: entryId, status: "removed" };
    });
  }

  // ---- helpers -----------------------------------------------------------------------------------

  private async student(
    tx: Tx,
    access: AccessContext,
    id: string,
    perm: "enrolment.read" | "enrolment.write",
  ) {
    const s = await tx.student.findUnique({ where: { id } });
    if (
      !s ||
      !(
        access.can("student.read", s.registeredBranchId) || access.can("enrolment.read", s.registeredBranchId)
      )
    )
      throw Problems.notFound("Student");
    access.requireAt(perm, s.registeredBranchId);
    return s;
  }

  private async readableClass(tx: Tx, access: AccessContext, id: string) {
    const c = await tx.class.findUnique({
      where: { id },
      include: { coaches: { where: { removedAt: null }, select: { employeeId: true } } },
    });
    if (!c) throw Problems.notFound("Class");
    if (
      access.can("class.read", c.branchId) ||
      access.can("enrolment.read", c.branchId) ||
      access.can("class.write", c.branchId)
    )
      return c;
    if (access.can("class.read_assigned", c.branchId)) {
      const u = await tx.user.findUnique({ where: { id: access.userId }, select: { employeeId: true } });
      if (u?.employeeId && c.coaches.some((x) => x.employeeId === u.employeeId)) return c;
    }
    throw Problems.notFound("Class");
  }

  /** Class (locked, for the places check) and an active enrolment in its programme. */
  private async classAndEnrolment(tx: Tx, access: AccessContext, classId: string, enrolmentId: string) {
    const c = await this.readableClass(tx, access, classId);
    access.requireAt("enrolment.write", c.branchId);
    await tx.$queryRaw`SELECT id FROM classes WHERE id = ${classId}::uuid FOR UPDATE`;
    if (!c.isActive) throw Problems.conflict("CLASS_CLOSED", "This class is closed");
    const e = await tx.enrolment.findUnique({ where: { id: enrolmentId } });
    if (!e || e.branchId !== c.branchId || e.programmeId !== c.programmeId)
      throw Problems.validation([
        { path: "enrolmentId", message: "Choose an enrolment in this class's programme" },
      ]);
    if (e.status !== "active") throw Problems.conflict("ENROLMENT_ENDED", "This enrolment has ended");
    const member = await tx.classMember.findFirst({
      where: { classId, studentId: e.studentId, leftOn: null },
    });
    if (member) throw Problems.conflict("ALREADY_IN_CLASS", "The student is already in this class");
    return { c, e };
  }

  private async requirePlace(tx: Tx, classId: string, capacity: number) {
    const taken = await tx.classMember.count({ where: { classId, leftOn: null } });
    if (taken >= capacity)
      throw Problems.conflict(
        "CLASS_FULL",
        "This class is full",
        "Add the student to the waiting list, or raise the number of places.",
      );
  }

  private log(
    tx: Tx,
    access: AccessContext,
    meta: RequestMeta,
    action: string,
    entity: string,
    entityId: string,
    before: unknown,
    after: unknown,
    branchId: string | null = null,
    reason: string | null = null,
  ) {
    return this.audit.record(tx, {
      actorUserId: access.userId,
      branchId,
      action,
      entity,
      entityId,
      before: before ?? undefined,
      after: after ?? undefined,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
