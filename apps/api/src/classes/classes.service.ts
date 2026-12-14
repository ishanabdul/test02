import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import { type AccessContext, type BranchSet, branchWhere } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { lockVersion } from "../common/locking.js";
import { ProblemError, Problems } from "../common/problem.js";
import { dateOnly } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { Prisma, type Facility } from "../generated/prisma/client.js";
import {
  type CoachList,
  type CreateClassBody,
  type CreateFacilityBody,
  type CreateScheduleBody,
  type CreateSessionBody,
  HORIZON_DEFAULT_WEEKS,
  HORIZON_MAX_WEEKS,
  type ListClassesQuery,
  type ListFacilitiesQuery,
  type ListSessionsQuery,
  type RescheduleSessionBody,
  type UpdateClassBody,
  type UpdateFacilityBody,
} from "./classes.schemas.js";

type Coach = z.infer<typeof CoachList>[number];

const facilityDto = (f: Facility) => ({
  id: f.id,
  branchId: f.branchId,
  name: f.name,
  kind: f.kind,
  capacity: f.capacity,
  isActive: f.isActive,
  version: f.version,
});

const hhmm = (d: Date) => d.toISOString().slice(11, 16);
const timeValue = (s: string) => new Date(`1970-01-01T${s}:00.000Z`);
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

interface SessionRow {
  id: string;
  branch_id: string;
  class_id: string;
  class_name: string;
  programme_name: string;
  local_date: Date;
  start_time: string;
  end_time: string;
  starts_at: Date;
  ends_at: Date;
  status: string;
  cancel_reason: string | null;
  facility_id: string | null;
  facility_name: string | null;
  rescheduled_from_id: string | null;
  version: number;
  coaches: { employeeId: string; fullName: string; role: string }[];
}
const sessionDto = (r: SessionRow) => ({
  id: r.id,
  branchId: r.branch_id,
  classId: r.class_id,
  className: r.class_name,
  programmeName: r.programme_name,
  date: dateOnly(r.local_date)!,
  startTime: r.start_time,
  endTime: r.end_time,
  startsAt: r.starts_at.toISOString(),
  endsAt: r.ends_at.toISOString(),
  status: r.status,
  cancelReason: r.cancel_reason,
  facilityId: r.facility_id,
  facilityName: r.facility_name,
  rescheduledFromId: r.rescheduled_from_id,
  version: r.version,
  coaches: r.coaches,
});

interface Candidate {
  local_date: Date;
  start_time: string;
  end_time: string;
  facility_busy: boolean;
  class_busy: boolean;
  busy_coaches: string[] | null;
}

/** Prisma SQL fragment `col = ANY(set)` (or TRUE for "all"). */
const inSet = (col: Prisma.Sql, set: BranchSet) =>
  set === "all" ? Prisma.sql`TRUE` : Prisma.sql`${col} = ANY(${[...set]}::uuid[])`;

@Injectable()
export class ClassesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- facilities --------------------------------------------------------------------------------

  async listFacilities(access: AccessContext, q: z.infer<typeof ListFacilitiesQuery>) {
    const scope = access.resolveBranchFilter("facility.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.facility.findMany({
        where: { ...branchWhere(scope), ...(q.status === "active" ? { isActive: true } : {}) },
        orderBy: [{ branchId: "asc" }, { name: "asc" }],
      });
      return { data: rows.map(facilityDto) };
    });
  }

  async createFacility(access: AccessContext, body: z.infer<typeof CreateFacilityBody>, meta: RequestMeta) {
    if (!access.can("facility.write", body.branchId))
      throw access.can("facility.read", body.branchId) ? Problems.forbidden() : Problems.notFound("Branch");
    return this.prisma.scoped(access, async (tx) => {
      await assertBranchActive(tx, body.branchId);
      await this.facilityNameFree(tx, body.branchId, body.name);
      const f = await tx.facility.create({
        data: { ...body, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "facility.created",
        "facility",
        f.id,
        null,
        facilityDto(f),
        f.branchId,
      );
      return facilityDto(f);
    });
  }

  async updateFacility(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateFacilityBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.facility.findUnique({ where: { id } });
      if (!before || !access.can("facility.read", before.branchId)) throw Problems.notFound("Facility");
      access.requireAt("facility.write", before.branchId);
      await lockVersion(tx, "facilities", id, version, "Facility");
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase())
        await this.facilityNameFree(tx, before.branchId, body.name, id);
      if (body.isActive === false) {
        const using = await tx.class.count({ where: { facilityId: id, isActive: true } });
        if (using)
          throw Problems.conflict(
            "FACILITY_IN_USE",
            "Classes still use this facility",
            `Move ${using} active class${using === 1 ? "" : "es"} to another facility first.`,
          );
      }
      const after = await tx.facility.update({
        where: { id },
        data: {
          ...body,
          kind: body.kind === undefined ? undefined : body.kind || null,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "facility.updated",
        "facility",
        id,
        facilityDto(before),
        facilityDto(after),
        after.branchId,
      );
      return facilityDto(after);
    });
  }

  // ---- classes -----------------------------------------------------------------------------------

  async listClasses(access: AccessContext, q: z.infer<typeof ListClassesQuery>) {
    const { full, assigned } = this.readScopes(access, q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const me = await this.myEmployeeId(tx, access);
      // Prisma treats `OR: [{}]` as matching nothing, so "every branch" must leave the filter out.
      let scope: Prisma.ClassWhereInput = {};
      if (full !== "all") {
        const or: Prisma.ClassWhereInput[] = [];
        if (full.size) or.push(branchWhere(full) as Prisma.ClassWhereInput);
        if (me && (assigned === "all" || assigned.size))
          or.push({
            ...(branchWhere(assigned) as Prisma.ClassWhereInput),
            coaches: { some: { employeeId: me, removedAt: null } },
          });
        if (!or.length) return { data: [] };
        scope = { OR: or };
      }
      const rows = await tx.class.findMany({
        where: {
          ...scope,
          ...(q.programmeId ? { programmeId: q.programmeId } : {}),
          ...(q.status === "all" ? {} : { isActive: q.status === "active" }),
        },
        include: {
          programme: { select: { name: true } },
          facility: { select: { name: true } },
          coaches: { where: { removedAt: null }, include: { employee: { select: { fullName: true } } } },
          schedules: { where: { OR: [{ validTo: null }, { validTo: { gte: new Date() } }] } },
        },
        orderBy: [{ branchId: "asc" }, { name: "asc" }],
      });
      return { data: rows.map((c) => this.classDto(c)) };
    });
  }

  async getClass(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      const c = await this.readableClass(tx, access, id);
      const upcoming = await tx.classSession.count({
        where: { classId: id, status: "scheduled", startsAt: { gt: new Date() } },
      });
      return { ...this.classDto(c, true), upcomingSessions: upcoming };
    });
  }

  async createClass(access: AccessContext, body: z.infer<typeof CreateClassBody>, meta: RequestMeta) {
    if (!access.can("class.write", body.branchId))
      throw access.can("class.read", body.branchId) ? Problems.forbidden() : Problems.notFound("Branch");
    return this.prisma.scoped(access, async (tx) => {
      await assertBranchActive(tx, body.branchId);
      const programme = await tx.programme.findFirst({
        where: { id: body.programmeId, branchId: body.branchId },
      });
      if (!programme)
        throw Problems.validation([{ path: "programmeId", message: "Choose a programme of this branch" }]);
      if (!programme.isActive)
        throw Problems.business("PROGRAMME_INACTIVE", "This programme is no longer offered");
      if (body.facilityId) await this.usableFacility(tx, body.facilityId, body.branchId);
      await this.classNameFree(tx, body.branchId, body.name);
      await this.checkCoachesAssigned(tx, body.branchId, body.coaches);
      const c = await tx.class.create({
        data: {
          branchId: body.branchId,
          programmeId: body.programmeId,
          name: body.name,
          facilityId: body.facilityId,
          capacity: body.capacity,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      for (const coach of body.coaches)
        await tx.classCoach.create({
          data: { classId: c.id, branchId: c.branchId, ...coach, addedBy: access.userId },
        });
      const full = await this.loadClass(tx, c.id);
      await this.log(
        tx,
        access,
        meta,
        "class.created",
        "class",
        c.id,
        null,
        this.classDto(full!),
        c.branchId,
      );
      return this.classDto(full!, true);
    });
  }

  async updateClass(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateClassBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.writableClass(tx, access, id);
      await lockVersion(tx, "classes", id, version, "Class");
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase())
        await this.classNameFree(tx, before.branchId, body.name, id);
      if (body.capacity !== undefined) {
        const taken = await tx.classMember.count({ where: { classId: id, leftOn: null } });
        if (body.capacity < taken)
          throw Problems.conflict(
            "CAPACITY_BELOW_MEMBERS",
            "More students are in the class than that",
            `${taken} students are in this class; move some to another class first.`,
          );
      }
      const facilityChanged = body.facilityId !== undefined && body.facilityId !== before.facilityId;
      if (facilityChanged && body.facilityId) {
        await this.usableFacility(tx, body.facilityId, before.branchId);
        // Upcoming sessions move with the class: refuse if the new room is taken at any of them.
        const clashes = await tx.$queryRaw<{ local_date: Date }[]>`
          SELECT s.local_date FROM class_sessions s
           WHERE s.class_id = ${id}::uuid AND s.status = 'scheduled' AND s.starts_at > now()
             AND EXISTS (SELECT 1 FROM class_sessions x
                          WHERE x.facility_id = ${body.facilityId}::uuid AND x.status <> 'cancelled'
                            AND x.id <> s.id AND tstzrange(x.starts_at, x.ends_at) && tstzrange(s.starts_at, s.ends_at))
           ORDER BY s.starts_at LIMIT 20`;
        if (clashes.length)
          throw this.conflicts(
            clashes.map((c) => ({ date: dateOnly(c.local_date)!, reasons: ["The facility is booked"] })),
          );
      }
      const after = await tx.class.update({
        where: { id },
        data: {
          name: body.name,
          capacity: body.capacity,
          facilityId: body.facilityId === undefined ? undefined : (body.facilityId ?? null),
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      if (facilityChanged)
        await tx.$executeRaw`
          UPDATE class_sessions SET facility_id = ${after.facilityId}::uuid, version = version + 1,
                 updated_at = now(), updated_by = ${access.userId}::uuid
           WHERE class_id = ${id}::uuid AND status = 'scheduled' AND starts_at > now()`;
      const full = await this.loadClass(tx, id);
      await this.log(
        tx,
        access,
        meta,
        "class.updated",
        "class",
        id,
        this.classDto(before),
        this.classDto(full!),
        after.branchId,
      );
      return this.classDto(full!, true);
    });
  }

  /** Close a class: ends its schedules and cancels its upcoming sessions. History is kept. */
  async closeClass(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.writableClass(tx, access, id);
      await lockVersion(tx, "classes", id, version, "Class");
      if (!before.isActive) throw Problems.conflict("CLASS_CLOSED", "This class is already closed");
      await tx.$executeRaw`
        UPDATE class_schedules s
           SET valid_to = greatest(s.valid_from - 1, (now() AT TIME ZONE b.timezone)::date),
               end_reason = ${reason}, version = s.version + 1, updated_at = now(), updated_by = ${access.userId}::uuid
          FROM branches b
         WHERE b.id = s.branch_id AND s.class_id = ${id}::uuid
           AND (s.valid_to IS NULL OR s.valid_to > (now() AT TIME ZONE b.timezone)::date)`;
      const cancelled = await this.cancelUpcoming(tx, access, Prisma.sql`class_id = ${id}::uuid`, reason);
      const after = await tx.class.update({
        where: { id },
        data: { isActive: false, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.closed",
        "class",
        id,
        { isActive: true },
        { isActive: false, cancelledSessions: cancelled },
        after.branchId,
        reason,
      );
      return { ...this.classDto((await this.loadClass(tx, id))!, true), cancelledSessions: cancelled };
    });
  }

  async reopenClass(access: AccessContext, id: string, version: number, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.writableClass(tx, access, id);
      await lockVersion(tx, "classes", id, version, "Class");
      if (before.isActive) throw Problems.conflict("CLASS_OPEN", "This class is already open");
      await assertBranchActive(tx, before.branchId);
      const programme = await tx.programme.findUnique({ where: { id: before.programmeId } });
      if (!programme?.isActive)
        throw Problems.business("PROGRAMME_INACTIVE", "Its programme is no longer offered");
      const after = await tx.class.update({
        where: { id },
        data: { isActive: true, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "class.reopened",
        "class",
        id,
        { isActive: false },
        { isActive: true },
        after.branchId,
      );
      return this.classDto((await this.loadClass(tx, id))!, true);
    });
  }

  /**
   * Replace the class's coaches (OD-034): the change applies to every upcoming session; sessions
   * that have started or finished keep the coaches they had.
   */
  async setCoaches(access: AccessContext, id: string, version: number, coaches: Coach[], meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.writableClass(tx, access, id);
      await lockVersion(tx, "classes", id, version, "Class");
      const current = new Map(before.coaches.map((c) => [c.employeeId, c]));
      const next = new Map(coaches.map((c) => [c.employeeId, c]));
      const added = coaches.filter((c) => !current.has(c.employeeId));
      const removed = before.coaches.filter((c) => !next.has(c.employeeId));
      const roleChanged = coaches.filter(
        (c) => current.has(c.employeeId) && current.get(c.employeeId)!.role !== c.role,
      );
      await this.checkCoachesAssigned(tx, before.branchId, added);

      for (const r of removed) {
        await tx.classCoach.update({
          where: { id: r.id },
          data: { removedAt: new Date(), removedBy: access.userId },
        });
        await tx.$executeRaw`
          UPDATE session_coaches sc SET removed_at = now(), removed_by = ${access.userId}::uuid
            FROM class_sessions s
           WHERE s.id = sc.session_id AND s.class_id = ${id}::uuid AND s.status = 'scheduled'
             AND s.starts_at > now() AND sc.employee_id = ${r.employeeId}::uuid AND sc.removed_at IS NULL`;
      }
      for (const c of roleChanged) {
        await tx.classCoach.update({ where: { id: current.get(c.employeeId)!.id }, data: { role: c.role } });
        await tx.$executeRaw`
          UPDATE session_coaches sc SET role = ${c.role}
            FROM class_sessions s
           WHERE s.id = sc.session_id AND s.class_id = ${id}::uuid AND s.status = 'scheduled'
             AND s.starts_at > now() AND sc.employee_id = ${c.employeeId}::uuid AND sc.removed_at IS NULL`;
      }
      if (added.length) {
        const clashes: { date: string; reasons: string[] }[] = [];
        for (const c of added) {
          const busy = await tx.$queryRaw<{ local_date: Date; full_name: string }[]>`
            SELECT s.local_date, e.full_name FROM class_sessions s, employees e
             WHERE s.class_id = ${id}::uuid AND s.status = 'scheduled' AND s.starts_at > now()
               AND e.id = ${c.employeeId}::uuid
               AND employee_busy(${c.employeeId}::uuid, s.starts_at, s.ends_at, s.id)
             ORDER BY s.starts_at LIMIT 20`;
          for (const b of busy)
            clashes.push({
              date: dateOnly(b.local_date)!,
              reasons: [`${b.full_name} teaches another class then`],
            });
        }
        if (clashes.length) throw this.conflicts(clashes);
        for (const c of added) {
          await tx.classCoach.create({
            data: { classId: id, branchId: before.branchId, ...c, addedBy: access.userId },
          });
          await tx.$executeRaw`
            INSERT INTO session_coaches (session_id, branch_id, employee_id, role, period, added_by)
            SELECT s.id, s.branch_id, ${c.employeeId}::uuid, ${c.role}, tstzrange(s.starts_at, s.ends_at), ${access.userId}::uuid
              FROM class_sessions s
             WHERE s.class_id = ${id}::uuid AND s.status = 'scheduled' AND s.starts_at > now()`;
        }
      }
      await tx.class.update({
        where: { id },
        data: { version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      const after = await this.loadClass(tx, id);
      await this.log(
        tx,
        access,
        meta,
        "class.coaches_changed",
        "class",
        id,
        { coaches: before.coaches.map((c) => ({ employeeId: c.employeeId, role: c.role })) },
        { coaches },
        before.branchId,
      );
      return this.classDto(after!, true);
    });
  }

  // ---- schedules and sessions --------------------------------------------------------------------

  async createSchedule(
    access: AccessContext,
    classId: string,
    body: z.infer<typeof CreateScheduleBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const c = await this.writableClass(tx, access, classId);
      await lockVersion(tx, "classes", classId, c.version, "Class");
      if (!c.isActive) throw Problems.conflict("CLASS_CLOSED", "Reopen the class before adding a schedule");
      const overlap = c.schedules.find(
        (s) =>
          s.weekday === body.weekday &&
          hhmm(s.startTime) < body.endTime &&
          body.startTime < hhmm(s.endTime) &&
          (s.validTo === null || dateOnly(s.validTo)! >= body.validFrom) &&
          (body.validTo === null || body.validTo >= dateOnly(s.validFrom)!),
      );
      if (overlap)
        throw Problems.conflict(
          "SCHEDULE_OVERLAP",
          "This class already meets at that time",
          `It already has a ${hhmm(overlap.startTime)}–${hhmm(overlap.endTime)} slot on that day.`,
        );
      const s = await tx.classSchedule.create({
        data: {
          classId,
          branchId: c.branchId,
          weekday: body.weekday,
          startTime: timeValue(body.startTime),
          endTime: timeValue(body.endTime),
          validFrom: new Date(`${body.validFrom}T00:00:00.000Z`),
          validTo: body.validTo ? new Date(`${body.validTo}T00:00:00.000Z`) : null,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      const until = await this.horizon(tx, c.branchId, body.generateUntil);
      const generated = await this.generate(tx, access, classId, until, s.id);
      const dto = this.scheduleDto(s);
      await this.log(
        tx,
        access,
        meta,
        "class.schedule_added",
        "class",
        classId,
        null,
        { ...dto, generated },
        c.branchId,
      );
      return { ...dto, generatedSessions: generated };
    });
  }

  async endSchedule(access: AccessContext, id: string, lastDate: string, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.classSchedule.findUnique({ where: { id } });
      if (!s) throw Problems.notFound("Schedule");
      await this.writableClass(tx, access, s.classId);
      await lockVersion(tx, "class_schedules", id, s.version, "Schedule");
      const from = dateOnly(s.validFrom)!;
      if (lastDate < addDays(from, -1))
        throw Problems.validation([
          { path: "lastDate", message: "Must not be before the schedule's first date" },
        ]);
      if (s.validTo && dateOnly(s.validTo)! <= lastDate)
        throw Problems.conflict("SCHEDULE_ENDED", "This schedule already ends on or before that date");
      const after = await tx.classSchedule.update({
        where: { id },
        data: {
          validTo: new Date(`${lastDate}T00:00:00.000Z`),
          endReason: reason,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      const cancelled = await this.cancelUpcoming(
        tx,
        access,
        Prisma.sql`schedule_id = ${id}::uuid AND local_date > ${lastDate}::date`,
        reason,
      );
      await this.log(
        tx,
        access,
        meta,
        "class.schedule_ended",
        "class",
        s.classId,
        this.scheduleDto(s),
        { ...this.scheduleDto(after), cancelledSessions: cancelled },
        s.branchId,
        reason,
      );
      return { ...this.scheduleDto(after), cancelledSessions: cancelled };
    });
  }

  async generateSessions(access: AccessContext, classId: string, until: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const c = await this.writableClass(tx, access, classId);
      await lockVersion(tx, "classes", classId, c.version, "Class");
      if (!c.isActive) throw Problems.conflict("CLASS_CLOSED", "This class is closed");
      const horizon = await this.horizon(tx, c.branchId, until);
      const generated = await this.generate(tx, access, classId, horizon);
      await this.log(
        tx,
        access,
        meta,
        "class.sessions_generated",
        "class",
        classId,
        null,
        { until: horizon, generated },
        c.branchId,
      );
      return { generatedSessions: generated, until: horizon };
    });
  }

  async createSession(
    access: AccessContext,
    classId: string,
    body: z.infer<typeof CreateSessionBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const c = await this.writableClass(tx, access, classId);
      await lockVersion(tx, "classes", classId, c.version, "Class");
      if (!c.isActive) throw Problems.conflict("CLASS_CLOSED", "Reopen the class before adding a session");
      const id = await this.insertOneOff(tx, access, classId, body, null);
      const dto = await this.sessionById(tx, id);
      await this.log(tx, access, meta, "class.session_added", "class_session", id, null, dto, c.branchId);
      return dto;
    });
  }

  async cancelSession(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.writableSession(tx, access, id, version);
      await tx.classSession.update({
        where: { id },
        data: {
          status: "cancelled",
          cancelReason: reason,
          cancelledAt: new Date(),
          cancelledBy: access.userId,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      const after = await this.sessionById(tx, id);
      await this.log(
        tx,
        access,
        meta,
        "class.session_cancelled",
        "class_session",
        id,
        { status: s.status },
        { status: "cancelled" },
        s.branchId,
        reason,
      );
      return after;
    });
  }

  /** Move one session: the original is cancelled (kept, with the reason) and a linked new one is created. */
  async rescheduleSession(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof RescheduleSessionBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.writableSession(tx, access, id, version);
      await tx.classSession.update({
        where: { id },
        data: {
          status: "cancelled",
          cancelReason: `Rescheduled: ${body.reason}`,
          cancelledAt: new Date(),
          cancelledBy: access.userId,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      const newId = await this.insertOneOff(tx, access, s.classId, body, s);
      const dto = await this.sessionById(tx, newId);
      await this.log(
        tx,
        access,
        meta,
        "class.session_rescheduled",
        "class_session",
        id,
        await this.sessionById(tx, id),
        dto,
        s.branchId,
        body.reason,
      );
      return dto;
    });
  }

  async listSessions(access: AccessContext, q: z.infer<typeof ListSessionsQuery>) {
    const { full, assigned } = this.readScopes(access, q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const me = await this.myEmployeeId(tx, access);
      const fullCond =
        full !== "all" && full.size === 0 ? Prisma.sql`FALSE` : inSet(Prisma.sql`s.branch_id`, full);
      const assignedCond =
        me && (assigned === "all" || assigned.size)
          ? Prisma.sql`(${inSet(Prisma.sql`s.branch_id`, assigned)} AND EXISTS (
              SELECT 1 FROM session_coaches mine WHERE mine.session_id = s.id
                 AND mine.employee_id = ${me}::uuid AND mine.removed_at IS NULL))`
          : Prisma.sql`FALSE`;
      const rows = await this.sessionQuery(
        tx,
        Prisma.sql`s.local_date BETWEEN ${q.from}::date AND ${q.to}::date
          AND (${fullCond} OR ${assignedCond})
          ${q.classId ? Prisma.sql`AND s.class_id = ${q.classId}::uuid` : Prisma.empty}
          ${q.includeCancelled ? Prisma.empty : Prisma.sql`AND s.status <> 'cancelled'`}`,
      );
      return { data: rows.map(sessionDto) };
    });
  }

  // ---- helpers -----------------------------------------------------------------------------------

  /** Branches where the caller sees every class, and where they see only classes they coach. */
  private readScopes(access: AccessContext, requested: string[] | undefined) {
    const full = access.branchesFor("class.read");
    const assigned = access.branchesFor("class.read_assigned");
    if (!requested?.length) return { full, assigned };
    const ok = (b: string) => full === "all" || assigned === "all" || full.has(b) || assigned.has(b);
    if (!requested.every(ok))
      throw Problems.forbidden("One or more requested branches are outside your scope");
    const narrow = (set: BranchSet) =>
      new Set(requested.filter((b) => set === "all" || set.has(b))) as ReadonlySet<string>;
    return { full: narrow(full), assigned: narrow(assigned) };
  }

  private async myEmployeeId(tx: Tx, access: AccessContext) {
    const u = await tx.user.findUnique({ where: { id: access.userId }, select: { employeeId: true } });
    return u?.employeeId ?? null;
  }

  private loadClass(tx: Tx, id: string) {
    return tx.class.findUnique({
      where: { id },
      include: {
        programme: { select: { name: true } },
        facility: { select: { name: true } },
        coaches: {
          where: { removedAt: null },
          include: { employee: { select: { fullName: true } } },
          orderBy: { addedAt: "asc" },
        },
        schedules: { orderBy: [{ weekday: "asc" }, { startTime: "asc" }] },
      },
    });
  }

  private async readableClass(tx: Tx, access: AccessContext, id: string) {
    const c = await this.loadClass(tx, id);
    if (!c) throw Problems.notFound("Class");
    if (access.can("class.read", c.branchId) || access.can("class.write", c.branchId)) return c;
    if (access.can("class.read_assigned", c.branchId)) {
      const me = await this.myEmployeeId(tx, access);
      if (me && c.coaches.some((x) => x.employeeId === me)) return c;
    }
    throw Problems.notFound("Class");
  }

  private async writableClass(tx: Tx, access: AccessContext, id: string) {
    const c = await this.readableClass(tx, access, id);
    access.requireAt("class.write", c.branchId);
    return c;
  }

  private async writableSession(tx: Tx, access: AccessContext, id: string, version: number) {
    const s = await tx.classSession.findUnique({ where: { id } });
    if (!s) throw Problems.notFound("Session");
    await this.writableClass(tx, access, s.classId);
    await lockVersion(tx, "class_sessions", id, version, "Session");
    if (s.status === "cancelled")
      throw Problems.conflict("SESSION_CANCELLED", "This session is already cancelled");
    if (s.status === "held" || s.startsAt <= new Date())
      throw Problems.conflict(
        "SESSION_STARTED",
        "This session has already started; it can no longer be changed",
      );
    return s;
  }

  private classDto(c: NonNullable<Awaited<ReturnType<ClassesService["loadClass"]>>>, withSchedules = false) {
    return {
      id: c.id,
      branchId: c.branchId,
      programmeId: c.programmeId,
      programmeName: c.programme.name,
      name: c.name,
      facilityId: c.facilityId,
      facilityName: c.facility?.name ?? null,
      capacity: c.capacity,
      isActive: c.isActive,
      version: c.version,
      coaches: c.coaches.map((x) => ({
        employeeId: x.employeeId,
        fullName: x.employee.fullName,
        role: x.role,
      })),
      schedules: (withSchedules
        ? c.schedules
        : c.schedules.filter((s) => s.validTo === null || s.validTo >= new Date(Date.now() - 86_400_000))
      ).map((s) => this.scheduleDto(s)),
    };
  }

  private scheduleDto(s: {
    id: string;
    weekday: number;
    startTime: Date;
    endTime: Date;
    validFrom: Date;
    validTo: Date | null;
    endReason: string | null;
    version: number;
  }) {
    return {
      id: s.id,
      weekday: s.weekday,
      startTime: hhmm(s.startTime),
      endTime: hhmm(s.endTime),
      validFrom: dateOnly(s.validFrom)!,
      validTo: dateOnly(s.validTo),
      endReason: s.endReason,
      version: s.version,
    };
  }

  /** OD-033: default horizon, never beyond the maximum. Dates are the branch's local dates. */
  private async horizon(tx: Tx, branchId: string, requested?: string) {
    const r = await tx.$queryRaw<{ today: Date }[]>`
      SELECT (now() AT TIME ZONE timezone)::date AS today FROM branches WHERE id = ${branchId}::uuid`;
    const today = dateOnly(r[0]!.today)!;
    const max = addDays(today, HORIZON_MAX_WEEKS * 7);
    const until = requested ?? addDays(today, HORIZON_DEFAULT_WEEKS * 7);
    if (until > max)
      throw Problems.validation([
        {
          path: "until",
          message: `Sessions can be generated at most ${HORIZON_MAX_WEEKS} weeks ahead (${max})`,
        },
      ]);
    return until;
  }

  /** Candidate sessions from the class's schedules up to `until`, with what each would clash with. */
  private candidates(classId: string, until: string, scheduleId?: string) {
    return Prisma.sql`
      WITH cand AS (
        SELECT sc.id AS schedule_id, sc.class_id, sc.branch_id, c.facility_id, d::date AS local_date,
               sc.start_time, sc.end_time,
               (d::date + sc.start_time) AT TIME ZONE b.timezone AS starts_at,
               (d::date + sc.end_time) AT TIME ZONE b.timezone AS ends_at
          FROM class_schedules sc
          JOIN classes c ON c.id = sc.class_id
          JOIN branches b ON b.id = sc.branch_id
          CROSS JOIN LATERAL generate_series(
            greatest(sc.valid_from, (now() AT TIME ZONE b.timezone)::date),
            least(coalesce(sc.valid_to, ${until}::date), ${until}::date),
            interval '1 day') AS d
         WHERE sc.class_id = ${classId}::uuid
           ${scheduleId ? Prisma.sql`AND sc.id = ${scheduleId}::uuid` : Prisma.empty}
           AND extract(isodow FROM d) = sc.weekday
           AND NOT EXISTS (SELECT 1 FROM class_sessions x WHERE x.schedule_id = sc.id AND x.local_date = d::date)
      ),
      future AS (SELECT * FROM cand WHERE starts_at > now())`;
  }

  private async generate(tx: Tx, access: AccessContext, classId: string, until: string, scheduleId?: string) {
    const cand = this.candidates(classId, until, scheduleId);
    const checked = await tx.$queryRaw<Candidate[]>`${cand}
      SELECT f.local_date, to_char(f.start_time, 'HH24:MI') AS start_time, to_char(f.end_time, 'HH24:MI') AS end_time,
             (f.facility_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM class_sessions x WHERE x.facility_id = f.facility_id AND x.status <> 'cancelled'
                   AND tstzrange(x.starts_at, x.ends_at) && tstzrange(f.starts_at, f.ends_at))) AS facility_busy,
             EXISTS (SELECT 1 FROM class_sessions x WHERE x.class_id = f.class_id AND x.status <> 'cancelled'
                        AND tstzrange(x.starts_at, x.ends_at) && tstzrange(f.starts_at, f.ends_at)) AS class_busy,
             (SELECT array_agg(e.full_name ORDER BY e.full_name)
                FROM class_coaches cc JOIN employees e ON e.id = cc.employee_id
               WHERE cc.class_id = f.class_id AND cc.removed_at IS NULL
                 AND employee_busy(cc.employee_id, f.starts_at, f.ends_at, NULL)) AS busy_coaches
        FROM future f ORDER BY f.starts_at`;
    const clashes = checked
      .map((c) => ({
        date: dateOnly(c.local_date)!,
        startTime: c.start_time,
        endTime: c.end_time,
        reasons: [
          ...(c.facility_busy ? ["The facility is booked"] : []),
          ...(c.class_busy ? ["The class already has a session then"] : []),
          ...(c.busy_coaches ?? []).map((n) => `${n} teaches another class then`),
        ],
      }))
      .filter((c) => c.reasons.length);
    if (clashes.length) throw this.conflicts(clashes);
    if (!checked.length) return 0;
    const inserted = await tx.$queryRaw<{ id: string }[]>`${cand},
      ins AS (
        INSERT INTO class_sessions (branch_id, class_id, schedule_id, local_date, starts_at, ends_at, facility_id, created_by, updated_by)
        SELECT branch_id, class_id, schedule_id, local_date, starts_at, ends_at, facility_id, ${access.userId}::uuid, ${access.userId}::uuid
          FROM future
        RETURNING id
      )
      SELECT id FROM ins`;
    await this.copyClassCoaches(
      tx,
      access,
      classId,
      inserted.map((r) => r.id),
    );
    return inserted.length;
  }

  /** Insert a one-off session (or the new half of a reschedule) after checking for clashes. */
  private async insertOneOff(
    tx: Tx,
    access: AccessContext,
    classId: string,
    body: { date: string; startTime: string; endTime: string },
    from: { id: string; branchId: string } | null,
  ) {
    const rows = await tx.$queryRaw<
      { starts_at: Date; ends_at: Date; facility_id: string | null; branch_id: string; past: boolean }[]
    >`SELECT (${body.date}::date + ${body.startTime}::time) AT TIME ZONE b.timezone AS starts_at,
             (${body.date}::date + ${body.endTime}::time) AT TIME ZONE b.timezone AS ends_at,
             c.facility_id, c.branch_id,
             (${body.date}::date + ${body.startTime}::time) AT TIME ZONE b.timezone <= now() AS past
        FROM classes c JOIN branches b ON b.id = c.branch_id WHERE c.id = ${classId}::uuid`;
    const t = rows[0]!;
    if (t.past) throw Problems.validation([{ path: "date", message: "Choose a time in the future" }]);
    const busy = await tx.$queryRaw<
      { facility_busy: boolean; class_busy: boolean; busy_coaches: string[] | null }[]
    >`
      SELECT (${t.facility_id}::uuid IS NOT NULL AND EXISTS (
                SELECT 1 FROM class_sessions x WHERE x.facility_id = ${t.facility_id}::uuid AND x.status <> 'cancelled'
                   AND tstzrange(x.starts_at, x.ends_at) && tstzrange(${t.starts_at}::timestamptz, ${t.ends_at}::timestamptz))) AS facility_busy,
             EXISTS (SELECT 1 FROM class_sessions x WHERE x.class_id = ${classId}::uuid AND x.status <> 'cancelled'
                        AND tstzrange(x.starts_at, x.ends_at) && tstzrange(${t.starts_at}::timestamptz, ${t.ends_at}::timestamptz)) AS class_busy,
             (SELECT array_agg(e.full_name ORDER BY e.full_name)
                FROM ${from ? Prisma.sql`session_coaches cc` : Prisma.sql`class_coaches cc`}
                JOIN employees e ON e.id = cc.employee_id
               WHERE ${from ? Prisma.sql`cc.session_id = ${from.id}::uuid` : Prisma.sql`cc.class_id = ${classId}::uuid`}
                 AND cc.removed_at IS NULL
                 AND employee_busy(cc.employee_id, ${t.starts_at}::timestamptz, ${t.ends_at}::timestamptz, NULL)) AS busy_coaches`;
    const b = busy[0]!;
    const reasons = [
      ...(b.facility_busy ? ["The facility is booked"] : []),
      ...(b.class_busy ? ["The class already has a session then"] : []),
      ...(b.busy_coaches ?? []).map((n) => `${n} teaches another class then`),
    ];
    if (reasons.length)
      throw this.conflicts([{ date: body.date, startTime: body.startTime, endTime: body.endTime, reasons }]);
    const created = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO class_sessions (branch_id, class_id, local_date, starts_at, ends_at, facility_id, rescheduled_from_id, created_by, updated_by)
      VALUES (${t.branch_id}::uuid, ${classId}::uuid, ${body.date}::date, ${t.starts_at}::timestamptz, ${t.ends_at}::timestamptz,
              ${t.facility_id}::uuid, ${from?.id ?? null}::uuid, ${access.userId}::uuid, ${access.userId}::uuid)
      RETURNING id`;
    const id = created[0]!.id;
    if (from)
      await tx.$executeRaw`
        INSERT INTO session_coaches (session_id, branch_id, employee_id, role, period, added_by)
        SELECT ${id}::uuid, branch_id, employee_id, role, tstzrange(${t.starts_at}::timestamptz, ${t.ends_at}::timestamptz), ${access.userId}::uuid
          FROM session_coaches WHERE session_id = ${from.id}::uuid AND removed_at IS NULL`;
    else await this.copyClassCoaches(tx, access, classId, [id]);
    return id;
  }

  private async copyClassCoaches(tx: Tx, access: AccessContext, classId: string, sessionIds: string[]) {
    if (!sessionIds.length) return;
    await tx.$executeRaw`
      INSERT INTO session_coaches (session_id, branch_id, employee_id, role, period, added_by)
      SELECT s.id, s.branch_id, cc.employee_id, cc.role, tstzrange(s.starts_at, s.ends_at), ${access.userId}::uuid
        FROM class_sessions s JOIN class_coaches cc ON cc.class_id = s.class_id AND cc.removed_at IS NULL
       WHERE s.class_id = ${classId}::uuid AND s.id = ANY(${sessionIds}::uuid[])`;
  }

  private async cancelUpcoming(tx: Tx, access: AccessContext, where: Prisma.Sql, reason: string) {
    return tx.$executeRaw`
      UPDATE class_sessions SET status = 'cancelled', cancel_reason = ${reason}, cancelled_at = now(),
             cancelled_by = ${access.userId}::uuid, version = version + 1, updated_at = now(),
             updated_by = ${access.userId}::uuid
       WHERE ${where} AND status = 'scheduled' AND starts_at > now()`;
  }

  private sessionQuery(tx: Tx, where: Prisma.Sql) {
    return tx.$queryRaw<SessionRow[]>`
      SELECT s.id, s.branch_id, s.class_id, c.name AS class_name, p.name AS programme_name, s.local_date,
             to_char(s.starts_at AT TIME ZONE b.timezone, 'HH24:MI') AS start_time,
             to_char(s.ends_at AT TIME ZONE b.timezone, 'HH24:MI') AS end_time,
             s.starts_at, s.ends_at, s.status, s.cancel_reason, s.facility_id, f.name AS facility_name,
             s.rescheduled_from_id, s.version,
             coalesce((SELECT json_agg(json_build_object('employeeId', e.id, 'fullName', e.full_name, 'role', sc.role)
                                ORDER BY sc.role DESC, e.full_name)
                         FROM session_coaches sc JOIN employees e ON e.id = sc.employee_id
                        WHERE sc.session_id = s.id AND sc.removed_at IS NULL), '[]'::json) AS coaches
        FROM class_sessions s
        JOIN classes c ON c.id = s.class_id
        JOIN programmes p ON p.id = c.programme_id
        JOIN branches b ON b.id = s.branch_id
        LEFT JOIN facilities f ON f.id = s.facility_id
       WHERE ${where}
       ORDER BY s.starts_at, c.name
       LIMIT 2000`;
  }

  private async sessionById(tx: Tx, id: string) {
    const rows = await this.sessionQuery(tx, Prisma.sql`s.id = ${id}::uuid`);
    return sessionDto(rows[0]!);
  }

  private conflicts(list: { date: string; startTime?: string; endTime?: string; reasons: string[] }[]) {
    return new ProblemError(
      409,
      "SCHEDULE_CONFLICT",
      "Some sessions clash with other bookings",
      `${list.length} session${list.length === 1 ? "" : "s"} clash. Change the time, room or coach and try again.`,
      undefined,
      { conflicts: list.slice(0, 20) },
    );
  }

  private async checkCoachesAssigned(tx: Tx, branchId: string, coaches: Coach[]) {
    if (!coaches.length) return;
    const ids = coaches.map((c) => c.employeeId);
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
    const ok = await tx.employeeBranchAssignment.findMany({
      where: {
        employeeId: { in: ids },
        branchId,
        startDate: { lte: today },
        OR: [{ endDate: null }, { endDate: { gte: today } }],
        employee: { status: "active" },
      },
      select: { employeeId: true },
    });
    const okSet = new Set(ok.map((o) => o.employeeId));
    const bad = coaches.findIndex((c) => !okSet.has(c.employeeId));
    if (bad >= 0)
      throw Problems.validation([
        { path: `coaches.${bad}.employeeId`, message: "Choose someone currently assigned to this branch" },
      ]);
  }

  private async usableFacility(tx: Tx, facilityId: string, branchId: string) {
    const f = await tx.facility.findFirst({ where: { id: facilityId, branchId } });
    if (!f) throw Problems.validation([{ path: "facilityId", message: "Choose a facility of this branch" }]);
    if (!f.isActive) throw Problems.business("FACILITY_INACTIVE", "This facility is no longer in use");
  }

  private async classNameFree(tx: Tx, branchId: string, name: string, except?: string) {
    const clash = await tx.class.findFirst({
      where: {
        branchId,
        name: { equals: name, mode: "insensitive" },
        ...(except ? { id: { not: except } } : {}),
      },
    });
    if (clash) throw Problems.conflict("NAME_TAKEN", "This branch already has a class with that name");
  }

  private async facilityNameFree(tx: Tx, branchId: string, name: string, except?: string) {
    const clash = await tx.facility.findFirst({
      where: {
        branchId,
        name: { equals: name, mode: "insensitive" },
        ...(except ? { id: { not: except } } : {}),
      },
    });
    if (clash) throw Problems.conflict("NAME_TAKEN", "This branch already has a facility with that name");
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
      after,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
