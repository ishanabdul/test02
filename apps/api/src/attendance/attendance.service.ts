import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { ProblemError, Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import { type Attendance, type AttendanceChange, Prisma } from "../generated/prisma/client.js";
import type { MakeupBody, MarkBody, SyncBody } from "./attendance.schemas.js";

type Mark = z.infer<typeof MarkBody>["marks"][number];

const recordDto = (a: Attendance & { changes?: AttendanceChange[] }) => ({
  id: a.id,
  sessionId: a.sessionId,
  studentId: a.studentId,
  status: a.status,
  isMakeup: a.isMakeup,
  note: a.note,
  recordedAt: a.recordedAt.toISOString(),
  version: a.version,
  changes: (a.changes ?? []).map((c) => ({
    kind: c.kind,
    oldStatus: c.oldStatus,
    newStatus: c.newStatus,
    reason: c.reason,
    changedAt: c.changedAt.toISOString(),
  })),
});

/**
 * Attendance (ATT-001..005). Who may mark: `attendance.write` at the branch, or
 * `attendance.write_assigned` when the user coaches that session. OD-006: marks can be changed
 * freely until the end of the session's day (branch time); after that a change is a correction
 * with a reason, by someone holding `attendance.correct`. OD-007: students outside the class are
 * recorded only as make-ups, by `attendance.write` holders.
 */
@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async register(access: AccessContext, sessionId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const ctx = await this.context(tx, access, sessionId);
      const date = toDate(ctx.date);
      const members = await tx.classMember.findMany({
        where: {
          classId: ctx.session.classId,
          joinedOn: { lte: date },
          OR: [{ leftOn: null }, { leftOn: { gte: date } }],
        },
        include: { student: { select: { firstName: true, lastName: true, studentNo: true } } },
      });
      const records = await tx.attendance.findMany({
        where: { sessionId },
        include: {
          changes: { orderBy: { changedAt: "asc" } },
          student: { select: { firstName: true, lastName: true, studentNo: true } },
        },
      });
      const byStudent = new Map(records.map((r) => [r.studentId, r]));
      const name = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`;
      const rows = [
        ...members.map((m) => ({
          studentId: m.studentId,
          studentName: name(m.student),
          studentNo: m.student.studentNo,
          isMakeup: false,
          record: byStudent.has(m.studentId) ? recordDto(byStudent.get(m.studentId)!) : null,
        })),
        ...records
          .filter((r) => !members.some((m) => m.studentId === r.studentId))
          .map((r) => ({
            studentId: r.studentId,
            studentName: name(r.student),
            studentNo: r.student.studentNo,
            isMakeup: r.isMakeup,
            record: recordDto(r),
          })),
      ].sort((a, b) => a.studentName.localeCompare(b.studentName));
      return {
        session: {
          id: ctx.session.id,
          classId: ctx.session.classId,
          className: ctx.className,
          branchId: ctx.session.branchId,
          date: ctx.date,
          startTime: ctx.startTime,
          endTime: ctx.endTime,
          status: ctx.session.status,
          cancelReason: ctx.session.cancelReason,
        },
        rows,
        rules: {
          canMark: ctx.canMark && ctx.session.status !== "cancelled" && ctx.date <= ctx.today,
          opensOn: ctx.date,
          editWindowOpen: ctx.today <= ctx.date,
          canCorrect: access.can("attendance.correct", ctx.session.branchId),
          canAddMakeup:
            access.can("attendance.write", ctx.session.branchId) && ctx.session.status !== "cancelled",
        },
      };
    });
  }

  async mark(access: AccessContext, sessionId: string, marks: Mark[], meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const ctx = await this.writable(tx, access, sessionId);
      const date = toDate(ctx.date);
      const members = await tx.classMember.findMany({
        where: {
          classId: ctx.session.classId,
          joinedOn: { lte: date },
          OR: [{ leftOn: null }, { leftOn: { gte: date } }],
        },
      });
      const memberOf = new Map(members.map((m) => [m.studentId, m]));
      const existing = new Map(
        (await tx.attendance.findMany({ where: { sessionId } })).map((r) => [r.studentId, r]),
      );
      const bad = marks.findIndex((m) => !memberOf.has(m.studentId) && !existing.has(m.studentId));
      if (bad >= 0)
        throw Problems.validation([
          {
            path: `marks.${bad}.studentId`,
            message: "Not in this class on this date; record a make-up instead",
          },
        ]);
      let created = 0;
      let changed = 0;
      for (const m of marks) {
        const prev = existing.get(m.studentId);
        if (!prev) {
          await tx.attendance.create({
            data: {
              branchId: ctx.session.branchId,
              sessionId,
              studentId: m.studentId,
              classMemberId: memberOf.get(m.studentId)?.id ?? null,
              status: m.status,
              note: m.note,
              recordedBy: access.userId,
              updatedBy: access.userId,
            },
          });
          created++;
        } else if (prev.status !== m.status || (m.note ?? null) !== prev.note) {
          if (!ctx.windowOpen && prev.status !== m.status)
            throw Problems.conflict(
              "CORRECTION_REQUIRED",
              "The register for this day is closed",
              "Changing a mark after the day of the session is a correction: give a reason (needs correction rights).",
            );
          await this.change(tx, access, prev, m.status, m.note, "edit", null);
          if (prev.status !== m.status) changed++;
        }
      }
      if (ctx.session.status === "scheduled")
        await tx.classSession.update({
          where: { id: sessionId },
          data: {
            status: "held",
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
        });
      await this.log(
        tx,
        access,
        meta,
        "attendance.marked",
        "class_session",
        sessionId,
        null,
        { created, changed, marks: marks.map((x) => ({ studentId: x.studentId, status: x.status })) },
        ctx.session.branchId,
      );
      return { created, changed };
    });
  }

  async makeup(
    access: AccessContext,
    sessionId: string,
    body: z.infer<typeof MakeupBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const ctx = await this.writable(tx, access, sessionId);
      access.requireAt("attendance.write", ctx.session.branchId);
      const date = toDate(ctx.date);
      const enrolled = await tx.enrolment.findFirst({
        where: {
          studentId: body.studentId,
          branchId: ctx.session.branchId,
          startDate: { lte: date },
          OR: [{ endDate: null }, { endDate: { gte: date } }],
        },
      });
      if (!enrolled)
        throw Problems.business(
          "NOT_ENROLLED",
          "The student has no enrolment at this branch on that date",
          "Make-ups are for enrolled students attending another class.",
        );
      const dup = await tx.attendance.findUnique({
        where: { sessionId_studentId: { sessionId, studentId: body.studentId } },
      });
      if (dup) throw Problems.conflict("ALREADY_MARKED", "This student is already on the register");
      const inClass = await tx.classMember.findFirst({
        where: {
          classId: ctx.session.classId,
          studentId: body.studentId,
          joinedOn: { lte: date },
          OR: [{ leftOn: null }, { leftOn: { gte: date } }],
        },
      });
      if (inClass)
        throw Problems.conflict("IN_CLASS", "The student is in this class; mark them on the register");
      const a = await tx.attendance.create({
        data: {
          branchId: ctx.session.branchId,
          sessionId,
          studentId: body.studentId,
          status: body.status,
          note: body.note,
          isMakeup: true,
          recordedBy: access.userId,
          updatedBy: access.userId,
        },
      });
      if (ctx.session.status === "scheduled")
        await tx.classSession.update({
          where: { id: sessionId },
          data: {
            status: "held",
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
        });
      await this.log(
        tx,
        access,
        meta,
        "attendance.makeup",
        "class_session",
        sessionId,
        null,
        recordDto(a),
        ctx.session.branchId,
      );
      return recordDto(a);
    });
  }

  async correct(
    access: AccessContext,
    id: string,
    version: number,
    status: string,
    reason: string,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const a = await tx.attendance.findUnique({ where: { id } });
      if (!a || !(access.can("attendance.read", a.branchId) || access.can("attendance.correct", a.branchId)))
        throw Problems.notFound("Attendance record");
      access.requireAt("attendance.correct", a.branchId);
      await lockVersion(tx, "attendance", id, version, "Attendance record");
      if (a.status === status) throw Problems.conflict("NO_CHANGE", "The record already has that status");
      const after = await this.change(tx, access, a, status, a.note, "correction", reason);
      await this.log(
        tx,
        access,
        meta,
        "attendance.corrected",
        "class_session",
        a.sessionId,
        { studentId: a.studentId, status: a.status },
        { studentId: a.studentId, status },
        a.branchId,
        reason,
      );
      return recordDto(after);
    });
  }

  async forStudent(access: AccessContext, studentId: string, from: string, to: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({ where: { id: studentId } });
      if (
        !s ||
        !(
          access.can("student.read", s.registeredBranchId) ||
          access.can("attendance.read", s.registeredBranchId)
        )
      )
        throw Problems.notFound("Student");
      access.requireAt("attendance.read", s.registeredBranchId);
      const rows = await tx.attendance.findMany({
        where: { studentId, session: { localDate: { gte: toDate(from), lte: toDate(to) } } },
        include: { session: { include: { class: { select: { name: true } } } }, changes: true },
        orderBy: { session: { startsAt: "desc" } },
      });
      const counts = { present: 0, absent: 0, late: 0, excused: 0 } as Record<string, number>;
      for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
      return {
        counts,
        data: rows.map((r) => ({
          ...recordDto(r),
          date: dateOnly(r.session.localDate)!,
          className: r.session.class.name,
        })),
      };
    });
  }

  // ---- offline attendance (ATT-007, ATT-008, OD-042) ------------------------------------------------

  /**
   * Registers the caller may mark from today to `days` ahead (branch-local dates), with the students
   * expected and any marks already saved. Names and student numbers only: nothing medical, no
   * guardians, nothing financial.
   */
  async offlinePack(access: AccessContext, days: number) {
    const full = access.branchesFor("attendance.write");
    const assigned = access.branchesFor("attendance.write_assigned");
    if (full !== "all" && full.size === 0 && assigned !== "all" && assigned.size === 0)
      throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) => {
      const me = (await tx.user.findUnique({ where: { id: access.userId }, select: { employeeId: true } }))
        ?.employeeId;
      const inSet = (set: typeof full, column: string) =>
        set === "all" ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(column)} = ANY(${[...set]}::uuid[])`;
      const sessions = await tx.$queryRaw<
        {
          id: string;
          class_id: string;
          class_name: string;
          branch_id: string;
          local_date: Date;
          start_time: string;
          end_time: string;
        }[]
      >`
        SELECT s.id, s.class_id, c.name AS class_name, s.branch_id, s.local_date,
               to_char(s.starts_at AT TIME ZONE b.timezone, 'HH24:MI') AS start_time,
               to_char(s.ends_at AT TIME ZONE b.timezone, 'HH24:MI') AS end_time
          FROM class_sessions s
          JOIN classes c ON c.id = s.class_id
          JOIN branches b ON b.id = s.branch_id
         WHERE s.status <> 'cancelled'
           AND s.local_date BETWEEN (now() AT TIME ZONE b.timezone)::date
                                AND (now() AT TIME ZONE b.timezone)::date + ${days}::int
           AND (${inSet(full, "s.branch_id")}
                OR (${me ?? null}::uuid IS NOT NULL AND ${inSet(assigned, "s.branch_id")}
                    AND EXISTS (SELECT 1 FROM session_coaches sc
                                 WHERE sc.session_id = s.id AND sc.employee_id = ${me ?? null}::uuid AND sc.removed_at IS NULL)))
         ORDER BY s.starts_at
         LIMIT 100`;
      const data = [];
      for (const ses of sessions) {
        const date = ses.local_date;
        const members = await tx.classMember.findMany({
          where: {
            classId: ses.class_id,
            joinedOn: { lte: date },
            OR: [{ leftOn: null }, { leftOn: { gte: date } }],
          },
          include: { student: { select: { firstName: true, lastName: true, studentNo: true } } },
        });
        const records = await tx.attendance.findMany({ where: { sessionId: ses.id } });
        const byStudent = new Map(records.map((r) => [r.studentId, r]));
        data.push({
          sessionId: ses.id,
          classId: ses.class_id,
          className: ses.class_name,
          branchId: ses.branch_id,
          date: dateOnly(date)!,
          startTime: ses.start_time,
          endTime: ses.end_time,
          rows: members
            .map((m) => {
              const r = byStudent.get(m.studentId);
              return {
                studentId: m.studentId,
                studentName: `${m.student.firstName} ${m.student.lastName}`,
                studentNo: m.student.studentNo,
                record: r ? { status: r.status, version: r.version } : null,
              };
            })
            .sort((a, b) => a.studentName.localeCompare(b.studentName)),
        });
      }
      return { generatedAt: new Date().toISOString(), data };
    });
  }

  /**
   * Apply marks recorded on a device. Idempotent on clientUuid: a mark already received returns its
   * stored result. The server re-checks permission, session, register window and class membership.
   * A mark that would replace a status someone else changed, or a change after the edit window, is
   * held for review (needs_review) instead of being applied.
   */
  async sync(access: AccessContext, body: z.infer<typeof SyncBody>, meta: RequestMeta) {
    const results = [];
    for (const mark of body.marks) {
      try {
        results.push(
          await this.syncOne(access, body.deviceId, mark, meta).catch((e: unknown) => {
            // The same mark arriving twice at once: the second insert loses the race, so answer again
            // from what the first stored.
            if ((e as { code?: string }).code === "P2002")
              return this.syncOne(access, body.deviceId, mark, meta);
            throw e;
          }),
        );
      } catch (e) {
        if (!(e instanceof ProblemError)) throw e;
        results.push({ clientUuid: mark.clientUuid, result: "rejected" as const, reasonCode: e.code });
      }
    }
    return { results };
  }

  private async syncOne(
    access: AccessContext,
    deviceId: string,
    mark: z.infer<typeof SyncBody>["marks"][number],
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const seen = await tx.attendanceSyncItem.findUnique({ where: { clientUuid: mark.clientUuid } });
      if (seen) {
        if (seen.userId !== access.userId)
          throw Problems.conflict("DUPLICATE_ID", "This mark id was already used");
        return { clientUuid: mark.clientUuid, result: seen.result, reasonCode: seen.reasonCode };
      }
      const ctx = await this.context(tx, access, mark.sessionId);
      const branchId = ctx.session.branchId;
      const store = (result: string, reasonCode: string | null, attendanceId: string | null = null) =>
        tx.attendanceSyncItem.create({
          data: {
            clientUuid: mark.clientUuid,
            branchId,
            sessionId: mark.sessionId,
            studentId: mark.studentId,
            status: mark.status,
            baseVersion: mark.baseVersion,
            deviceId,
            recordedAtDevice: new Date(mark.recordedAtDevice),
            userId: access.userId,
            result,
            reasonCode,
            attendanceId,
          },
        });
      const reject = async (code: string) => {
        await store("rejected", code);
        return { clientUuid: mark.clientUuid, result: "rejected" as const, reasonCode: code };
      };
      if (!ctx.canMark) return reject("FORBIDDEN");
      const locked = await tx.$queryRaw<{ status: string }[]>`
        SELECT status FROM class_sessions WHERE id = ${mark.sessionId}::uuid FOR UPDATE`;
      if (locked[0]!.status === "cancelled") return reject("SESSION_CANCELLED");
      if (ctx.date > ctx.today) return reject("REGISTER_NOT_OPEN");
      const date = toDate(ctx.date);
      const member = await tx.classMember.findFirst({
        where: {
          classId: ctx.session.classId,
          studentId: mark.studentId,
          joinedOn: { lte: date },
          OR: [{ leftOn: null }, { leftOn: { gte: date } }],
        },
      });
      if (!member) return reject("NOT_ON_REGISTER");

      const windowOpen = ctx.today <= ctx.date;
      const fullWriter = access.can("attendance.write", branchId);
      const existing = await tx.attendance.findUnique({
        where: { sessionId_studentId: { sessionId: mark.sessionId, studentId: mark.studentId } },
      });
      const review = async (code: string) => {
        await store("needs_review", code, existing?.id ?? null);
        return { clientUuid: mark.clientUuid, result: "needs_review" as const, reasonCode: code };
      };
      if (!existing) {
        // After the day only reception and managers fill in empty marks (OD-038); a coach's late sync waits for review.
        if (!windowOpen && !fullWriter) return review("REGISTER_CLOSED");
        const a = await tx.attendance.create({
          data: {
            branchId,
            sessionId: mark.sessionId,
            studentId: mark.studentId,
            classMemberId: member.id,
            status: mark.status,
            recordedBy: access.userId,
            updatedBy: access.userId,
            clientUuid: mark.clientUuid,
            deviceId,
            recordedAtDevice: new Date(mark.recordedAtDevice),
          },
        });
        await this.markHeld(tx, access, mark.sessionId, locked[0]!.status);
        await store("applied", null, a.id);
        await this.log(
          tx,
          access,
          meta,
          "attendance.synced",
          "class_session",
          mark.sessionId,
          null,
          { studentId: mark.studentId, status: mark.status, deviceId },
          branchId,
        );
        return { clientUuid: mark.clientUuid, result: "applied" as const, reasonCode: null };
      }
      if (existing.status === mark.status) {
        await store("unchanged", null, existing.id);
        return { clientUuid: mark.clientUuid, result: "unchanged" as const, reasonCode: null };
      }
      // The same person's own later change (e.g. a second tap while the first was sending) is not a clash (OD-042).
      const ownEarlierChange =
        existing.updatedBy === access.userId && new Date(mark.recordedAtDevice) >= existing.updatedAt;
      if (mark.baseVersion !== existing.version && !ownEarlierChange) return review("CHANGED_ELSEWHERE");
      if (!windowOpen) return review("CORRECTION_REQUIRED");
      await this.change(tx, access, existing, mark.status, existing.note, "edit", null);
      await store("applied", null, existing.id);
      await this.log(
        tx,
        access,
        meta,
        "attendance.synced",
        "class_session",
        mark.sessionId,
        { studentId: mark.studentId, status: existing.status },
        { studentId: mark.studentId, status: mark.status, deviceId },
        branchId,
      );
      return { clientUuid: mark.clientUuid, result: "applied" as const, reasonCode: null };
    });
  }

  /** Synced marks held for review at branches where the caller may correct attendance. */
  async syncReviews(access: AccessContext, status: "open" | "resolved") {
    const scope = access.branchesFor("attendance.correct");
    if (scope !== "all" && scope.size === 0) throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.attendanceSyncItem.findMany({
        where: {
          ...(scope === "all" ? {} : { branchId: { in: [...scope] } }),
          result: "needs_review",
          resolvedAt: status === "open" ? null : { not: null },
        },
        include: {
          student: { select: { firstName: true, lastName: true, studentNo: true } },
          session: { include: { class: { select: { name: true } } } },
        },
        orderBy: { receivedAt: status === "open" ? "asc" : "desc" },
        take: 200,
      });
      // The record as it is now, by session and student: a held mark may predate the record.
      const current = await tx.attendance.findMany({
        where: {
          sessionId: { in: [...new Set(rows.map((r) => r.sessionId))] },
          studentId: { in: [...new Set(rows.map((r) => r.studentId))] },
        },
        select: { sessionId: true, studentId: true, status: true, version: true },
      });
      const now = new Map(current.map((a) => [`${a.sessionId}/${a.studentId}`, a]));
      const users = await tx.user.findMany({
        where: { id: { in: [...new Set(rows.flatMap((r) => [r.userId, r.resolvedBy ?? r.userId]))] } },
        select: { id: true, fullName: true },
      });
      const userName = new Map(users.map((u) => [u.id, u.fullName]));
      return {
        data: rows.map((r) => ({
          id: r.id,
          branchId: r.branchId,
          sessionId: r.sessionId,
          className: r.session.class.name,
          date: dateOnly(r.session.localDate)!,
          studentId: r.studentId,
          studentName: `${r.student.firstName} ${r.student.lastName}`,
          studentNo: r.student.studentNo,
          proposedStatus: r.status,
          currentStatus: now.get(`${r.sessionId}/${r.studentId}`)?.status ?? null,
          currentVersion: now.get(`${r.sessionId}/${r.studentId}`)?.version ?? null,
          reasonCode: r.reasonCode,
          recordedBy: userName.get(r.userId) ?? null,
          recordedAtDevice: r.recordedAtDevice.toISOString(),
          receivedAt: r.receivedAt.toISOString(),
          resolution: r.resolution,
          resolutionReason: r.resolutionReason,
          resolvedBy: r.resolvedBy ? (userName.get(r.resolvedBy) ?? null) : null,
          resolvedAt: r.resolvedAt?.toISOString() ?? null,
        })),
      };
    });
  }

  /** Apply (as a correction with the reviewer's reason) or dismiss a held mark. */
  async resolveReview(
    access: AccessContext,
    id: string,
    action: "apply" | "dismiss",
    reason: string,
    currentVersion: number | null | undefined,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const item = await tx.attendanceSyncItem.findUnique({ where: { id } });
      if (
        !item ||
        item.result !== "needs_review" ||
        (!access.can("attendance.read", item.branchId) && !access.can("attendance.correct", item.branchId))
      )
        throw Problems.notFound("Review");
      access.requireAt("attendance.correct", item.branchId);
      await tx.$queryRaw`SELECT id FROM attendance_sync_items WHERE id = ${id}::uuid FOR UPDATE`;
      const fresh = await tx.attendanceSyncItem.findUniqueOrThrow({ where: { id } });
      if (fresh.resolvedAt) throw Problems.conflict("ALREADY_RESOLVED", "This review is already resolved");
      let attendanceId = fresh.attendanceId;
      if (action === "apply") {
        await tx.$queryRaw`SELECT id FROM attendance
          WHERE session_id = ${fresh.sessionId}::uuid AND student_id = ${fresh.studentId}::uuid FOR UPDATE`;
        const existing = await tx.attendance.findUnique({
          where: { sessionId_studentId: { sessionId: fresh.sessionId, studentId: fresh.studentId } },
        });
        // Never overwrite a mark the reviewer has not seen.
        if (currentVersion === undefined)
          throw Problems.validation([{ path: "currentVersion", message: "Required when applying" }]);
        if ((existing?.version ?? null) !== currentVersion) throw Problems.stale();
        const s = await tx.classSession.findUniqueOrThrow({ where: { id: fresh.sessionId } });
        if (s.status === "cancelled")
          throw Problems.conflict("SESSION_CANCELLED", "This session was cancelled");
        if (existing) {
          if (existing.status !== fresh.status)
            await this.change(tx, access, existing, fresh.status, existing.note, "correction", reason);
          attendanceId = existing.id;
        } else {
          const member = await tx.classMember.findFirst({
            where: {
              classId: s.classId,
              studentId: fresh.studentId,
              joinedOn: { lte: s.localDate },
              OR: [{ leftOn: null }, { leftOn: { gte: s.localDate } }],
            },
          });
          if (!member)
            throw Problems.conflict(
              "NOT_ON_REGISTER",
              "This student is no longer on the register for that day",
            );
          const a = await tx.attendance.create({
            data: {
              branchId: fresh.branchId,
              sessionId: fresh.sessionId,
              studentId: fresh.studentId,
              classMemberId: member.id,
              status: fresh.status,
              recordedBy: fresh.userId,
              updatedBy: access.userId,
              deviceId: fresh.deviceId,
              recordedAtDevice: fresh.recordedAtDevice,
              clientUuid: fresh.clientUuid,
            },
          });
          await this.markHeld(tx, access, s.id, s.status);
          attendanceId = a.id;
        }
      }
      await tx.attendanceSyncItem.update({
        where: { id },
        data: {
          resolvedAt: new Date(),
          resolvedBy: access.userId,
          resolution: action === "apply" ? "applied" : "dismissed",
          resolutionReason: reason,
          attendanceId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        action === "apply" ? "attendance.review_applied" : "attendance.review_dismissed",
        "class_session",
        fresh.sessionId,
        null,
        { studentId: fresh.studentId, status: fresh.status },
        fresh.branchId,
        reason,
      );
      return { id, resolution: action === "apply" ? "applied" : "dismissed" };
    });
  }

  private async markHeld(tx: Tx, access: AccessContext, sessionId: string, status: string) {
    if (status === "scheduled")
      await tx.classSession.update({
        where: { id: sessionId },
        data: { status: "held", version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
  }

  // ---- helpers -----------------------------------------------------------------------------------

  private async change(
    tx: Tx,
    access: AccessContext,
    prev: Attendance,
    status: string,
    note: string | null,
    kind: "edit" | "correction",
    reason: string | null,
  ) {
    if (prev.status !== status)
      await tx.attendanceChange.create({
        data: {
          attendanceId: prev.id,
          branchId: prev.branchId,
          kind,
          oldStatus: prev.status,
          newStatus: status,
          reason,
          changedBy: access.userId,
        },
      });
    return tx.attendance.update({
      where: { id: prev.id },
      data: { status, note, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      include: { changes: { orderBy: { changedAt: "asc" } } },
    });
  }

  private async context(tx: Tx, access: AccessContext, sessionId: string) {
    const rows = await tx.$queryRaw<{ start_time: string; end_time: string }[]>`
      SELECT to_char(s.starts_at AT TIME ZONE b.timezone, 'HH24:MI') AS start_time,
             to_char(s.ends_at AT TIME ZONE b.timezone, 'HH24:MI') AS end_time
        FROM class_sessions s JOIN branches b ON b.id = s.branch_id WHERE s.id = ${sessionId}::uuid`;
    const session = rows[0] ? await tx.classSession.findUnique({ where: { id: sessionId } }) : null;
    if (!session) throw Problems.notFound("Session");
    const branchId = session.branchId;
    const cls = await tx.class.findUnique({ where: { id: session.classId }, select: { name: true } });
    const me = (await tx.user.findUnique({ where: { id: access.userId }, select: { employeeId: true } }))
      ?.employeeId;
    const coaching =
      !!me &&
      !!(await tx.sessionCoach.findFirst({
        where: { sessionId, employeeId: me, removedAt: null },
        select: { id: true },
      }));
    const fullRead =
      access.can("attendance.read", branchId) ||
      access.can("attendance.write", branchId) ||
      access.can("class.read", branchId);
    const assigned =
      coaching &&
      (access.can("attendance.write_assigned", branchId) || access.can("class.read_assigned", branchId));
    if (!fullRead && !assigned) throw Problems.notFound("Session");
    const today = await branchToday(tx, branchId);
    const date = dateOnly(session.localDate)!;
    return {
      session,
      className: cls!.name,
      date,
      today,
      startTime: rows[0]!.start_time,
      endTime: rows[0]!.end_time,
      coaching,
      canMark:
        access.can("attendance.write", branchId) ||
        (coaching && access.can("attendance.write_assigned", branchId)),
    };
  }

  private async writable(tx: Tx, access: AccessContext, sessionId: string) {
    const ctx = await this.context(tx, access, sessionId);
    if (!ctx.canMark) throw Problems.forbidden();
    // Serialise registers for one session; re-read the status under the lock.
    const locked = await tx.$queryRaw<{ status: string }[]>`
      SELECT status FROM class_sessions WHERE id = ${sessionId}::uuid FOR UPDATE`;
    ctx.session.status = locked[0]!.status;
    if (ctx.session.status === "cancelled")
      throw Problems.conflict("SESSION_CANCELLED", "This session was cancelled");
    if (ctx.date > ctx.today)
      throw Problems.conflict("REGISTER_NOT_OPEN", "The register opens on the day of the session");
    const windowOpen = ctx.today <= ctx.date;
    const fullWriter = access.can("attendance.write", ctx.session.branchId);
    // OD-006: coaches work within the day; after it, reception and managers take over.
    if (!windowOpen && !fullWriter)
      throw Problems.forbidden(
        "The register for this session has closed; ask reception or a manager to correct it",
      );
    return { ...ctx, windowOpen };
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
