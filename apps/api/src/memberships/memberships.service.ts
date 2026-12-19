import { Injectable } from "@nestjs/common";
import { minorUnits } from "@redbelt/shared";
import type { z } from "zod";
import { type AccessContext, branchWhere } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import type {
  Enrolment,
  Membership,
  MembershipEvent,
  MembershipPlan,
  Prisma,
} from "../generated/prisma/client.js";
import type {
  CancelBody,
  CreatePlanBody,
  ListMembershipsQuery,
  ListPlansQuery,
  PauseBody,
  UpdatePlanBody,
} from "./memberships.schemas.js";

type Money = { toFixed(dp: number): string };
const amount = (v: Money, currency: string) => v.toFixed(minorUnits(currency));

const planDto = (p: MembershipPlan & { programme?: { name: string } | null }) => ({
  id: p.id,
  branchId: p.branchId,
  programmeId: p.programmeId,
  programmeName: p.programme?.name ?? null,
  name: p.name,
  durationMonths: p.durationMonths,
  classCount: p.classCount,
  price: amount(p.price, p.currency),
  registrationFee: amount(p.registrationFee, p.currency),
  currency: p.currency,
  isActive: p.isActive,
  version: p.version,
});

export type MembershipState = "upcoming" | "current" | "paused" | "ended" | "cancelled";

/** What a membership means today: stored status plus where today falls. */
export function membershipState(m: Pick<Membership, "status" | "startDate" | "endDate">, today: string) {
  if (m.status === "cancelled") return "cancelled";
  if (m.status === "paused") return "paused";
  if (dateOnly(m.startDate)! > today) return "upcoming";
  if (dateOnly(m.endDate)! < today) return "ended";
  return "current";
}

const eventDto = (e: MembershipEvent) => ({
  id: e.id,
  kind: e.kind,
  from: dateOnly(e.fromDate),
  to: dateOnly(e.toDate),
  reason: e.reason,
  at: e.createdAt.toISOString(),
});

const membershipDto = (
  m: Membership & { events?: MembershipEvent[]; renewals?: { id: string; status: string }[] },
  today: string,
  classesUsed?: number,
) => ({
  id: m.id,
  branchId: m.branchId,
  studentId: m.studentId,
  enrolmentId: m.enrolmentId,
  planId: m.planId,
  planName: m.planName,
  durationMonths: m.durationMonths,
  classCount: m.classCount,
  ...(classesUsed !== undefined ? { classesUsed } : {}),
  price: amount(m.price, m.currency),
  registrationFee: amount(m.registrationFee, m.currency),
  currency: m.currency,
  startDate: dateOnly(m.startDate)!,
  endDate: dateOnly(m.endDate)!,
  status: m.status,
  state: membershipState(m, today) as MembershipState,
  pausedFrom: dateOnly(m.pausedFrom),
  cancelledOn: dateOnly(m.cancelledOn),
  cancelReason: m.cancelReason,
  renewedFromId: m.renewedFromId,
  // The renewal that still stands (a cancelled renewal can be replaced).
  renewedById: m.renewals?.find((r) => r.status !== "cancelled")?.id ?? null,
  version: m.version,
  ...(m.events ? { events: m.events.map(eventDto) } : {}),
});

/**
 * Classes attended (present or late) in each membership's dates, in classes of its enrolment's
 * programme (OD-041). Counted, not stored, so corrections are always reflected.
 */
async function classesUsed(tx: Tx, rows: { id: string }[]) {
  if (!rows.length) return new Map<string, number>();
  const ids = rows.map((r) => r.id);
  const counts = await tx.$queryRaw<{ id: string; n: number }[]>`
    SELECT m.id, count(a.id)::int AS n
    FROM memberships m
    JOIN enrolments e ON e.id = m.enrolment_id
    JOIN attendance a ON a.student_id = m.student_id AND a.status IN ('present', 'late')
    JOIN class_sessions s ON s.id = a.session_id
    JOIN classes c ON c.id = s.class_id AND c.programme_id = e.programme_id
    WHERE m.id = ANY(${ids}::uuid[]) AND s.local_date BETWEEN m.start_date AND m.end_date
    GROUP BY m.id`;
  return new Map(counts.map((c) => [c.id, c.n]));
}

const plusDays = (iso: string, n: number) => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return dateOnly(d)!;
};
const daysBetween = (from: string, to: string) =>
  Math.round((toDate(to).getTime() - toDate(from).getTime()) / 86_400_000);

/**
 * Membership plans (fee.read / fee.manage) and memberships sold on enrolments (enrolment.read /
 * enrolment.write) — MEM-001, MEM-003. No invoices, discounts, proration or refunds: those are
 * finance (Phase 5) and open decisions OD-008..OD-012. Lifecycle defaults: OD-039..OD-041.
 */
@Injectable()
export class MembershipsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- plans ---------------------------------------------------------------------------------------

  async listPlans(access: AccessContext, q: z.infer<typeof ListPlansQuery>) {
    const scope = access.resolveBranchFilter("fee.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      // Organisation-wide plans (no branch) are offered everywhere, so everyone with fee.read sees them.
      const where: Prisma.MembershipPlanWhereInput =
        scope === "all" && !q.branchId?.length
          ? {}
          : { OR: [{ branchId: null }, branchWhere(scope) as Prisma.MembershipPlanWhereInput] };
      const rows = await tx.membershipPlan.findMany({
        where: { ...where, ...(q.status === "all" ? {} : { isActive: q.status === "active" }) },
        include: { programme: { select: { name: true } } },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      });
      return { data: rows.map(planDto) };
    });
  }

  async createPlan(access: AccessContext, body: z.infer<typeof CreatePlanBody>, meta: RequestMeta) {
    if (body.branchId === null) access.requireOrgWide("fee.manage");
    else if (!access.can("fee.manage", body.branchId))
      throw access.can("fee.read", body.branchId) ? Problems.forbidden() : Problems.notFound("Branch");
    return this.prisma.scoped(access, async (tx) => {
      if (body.branchId) await assertBranchActive(tx, body.branchId);
      if (body.programmeId) {
        const p = await tx.programme.findFirst({ where: { id: body.programmeId, branchId: body.branchId! } });
        if (!p)
          throw Problems.validation([{ path: "programmeId", message: "Choose a programme at this branch" }]);
      }
      await this.uniqueName(tx, body.branchId, body.name);
      const p = await tx.membershipPlan.create({
        data: { ...body, createdBy: access.userId, updatedBy: access.userId },
        include: { programme: { select: { name: true } } },
      });
      await this.log(
        tx,
        access,
        meta,
        "membership_plan.created",
        "membership_plan",
        p.id,
        null,
        planDto(p),
        p.branchId,
      );
      return planDto(p);
    });
  }

  async updatePlan(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdatePlanBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.membershipPlan.findUnique({
        where: { id },
        include: { programme: { select: { name: true } } },
      });
      if (!before || (before.branchId !== null && !access.can("fee.read", before.branchId)))
        throw Problems.notFound("Membership plan");
      if (before.branchId === null) access.requireOrgWide("fee.manage");
      else access.requireAt("fee.manage", before.branchId);
      for (const key of ["price", "registrationFee"] as const) {
        const v = body[key];
        if (v !== undefined && (v.split(".")[1]?.length ?? 0) > minorUnits(before.currency))
          throw Problems.validation([
            {
              path: key,
              message: `At most ${minorUnits(before.currency)} decimal places for ${before.currency}`,
            },
          ]);
      }
      await lockVersion(tx, "membership_plans", id, version, "Membership plan");
      if (body.isActive && before.branchId) await assertBranchActive(tx, before.branchId);
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase())
        await this.uniqueName(tx, before.branchId, body.name, id);
      const after = await tx.membershipPlan.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
        include: { programme: { select: { name: true } } },
      });
      await this.log(
        tx,
        access,
        meta,
        "membership_plan.updated",
        "membership_plan",
        id,
        planDto(before),
        planDto(after),
        after.branchId,
      );
      return planDto(after);
    });
  }

  /** Active plans that can be sold on this enrolment: its branch (or organisation-wide), its programme (or any). */
  async plansFor(access: AccessContext, enrolmentId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const e = await this.enrolment(tx, access, enrolmentId, "enrolment.write");
      const rows = await tx.membershipPlan.findMany({
        where: this.applicable(e),
        include: { programme: { select: { name: true } } },
        orderBy: [{ durationMonths: "asc" }, { name: "asc" }],
      });
      return { data: rows.map(planDto) };
    });
  }

  // ---- memberships -------------------------------------------------------------------------------

  async listForStudent(access: AccessContext, studentId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({
        where: { id: studentId },
        select: { registeredBranchId: true },
      });
      if (
        !s ||
        !(
          access.can("enrolment.read", s.registeredBranchId) ||
          access.can("student.read", s.registeredBranchId)
        )
      )
        throw Problems.notFound("Student");
      access.requireAt("enrolment.read", s.registeredBranchId);
      const today = await branchToday(tx, s.registeredBranchId);
      const rows = await tx.membership.findMany({
        where: { studentId },
        include: {
          events: { orderBy: { createdAt: "asc" } },
          renewals: { select: { id: true, status: true } },
        },
        orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      });
      const used = await classesUsed(tx, rows);
      return { data: rows.map((m) => membershipDto(m, today, used.get(m.id) ?? 0)) };
    });
  }

  /** Memberships at branches in scope, by end date: e.g. those ending soon and not yet renewed. */
  async list(access: AccessContext, q: z.infer<typeof ListMembershipsQuery>) {
    const scope = access.resolveBranchFilter("enrolment.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.membership.findMany({
        where: {
          ...(branchWhere(scope) as Prisma.MembershipWhereInput),
          status: { not: "cancelled" },
          ...(q.endingFrom || q.endingTo
            ? {
                endDate: {
                  ...(q.endingFrom ? { gte: toDate(q.endingFrom) } : {}),
                  ...(q.endingTo ? { lte: toDate(q.endingTo) } : {}),
                },
              }
            : {}),
          ...(q.notRenewed === "true" ? { renewals: { none: { status: { not: "cancelled" } } } } : {}),
        },
        include: {
          renewals: { select: { id: true, status: true } },
          student: { select: { firstName: true, lastName: true, studentNo: true } },
        },
        orderBy: [{ endDate: "asc" }, { createdAt: "asc" }],
        take: 200,
      });
      const todayByBranch = new Map<string, string>();
      for (const b of new Set(rows.map((r) => r.branchId))) todayByBranch.set(b, await branchToday(tx, b));
      const used = await classesUsed(tx, rows);
      return {
        data: rows.map((m) => ({
          ...membershipDto(m, todayByBranch.get(m.branchId)!, used.get(m.id) ?? 0),
          studentName: `${m.student.firstName} ${m.student.lastName}`,
          studentNo: m.student.studentNo,
        })),
      };
    });
  }

  async sell(
    access: AccessContext,
    enrolmentId: string,
    planId: string,
    startDate: string,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const e = await this.enrolment(tx, access, enrolmentId, "enrolment.write");
      await tx.$queryRaw`SELECT id FROM enrolments WHERE id = ${enrolmentId}::uuid FOR UPDATE`;
      if (e.status !== "active") throw Problems.conflict("ENROLMENT_ENDED", "This enrolment has ended");
      if (startDate < dateOnly(e.startDate)!)
        throw Problems.validation([
          { path: "startDate", message: "Must not be before the enrolment started" },
        ]);
      const m = await this.create(tx, access, e, planId, startDate, null);
      await this.log(tx, access, meta, "membership.sold", "student", e.studentId, null, m, e.branchId);
      return m;
    });
  }

  async pause(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof PauseBody>,
    meta: RequestMeta,
  ) {
    return this.change(access, id, version, async (tx, m, today) => {
      if (m.status !== "active")
        throw Problems.conflict("MEMBERSHIP_NOT_ACTIVE", "Only an active membership can be paused");
      // Its renewal starts the day after it ends, so a pause could never be resumed (OD-039).
      const renewal = await tx.membership.findFirst({
        where: { renewedFromId: id, status: { not: "cancelled" } },
      });
      if (renewal)
        throw Problems.conflict(
          "ALREADY_RENEWED",
          "This membership has already been renewed",
          "Cancel the renewal first, or pause the renewal once it starts.",
        );
      if (body.from < dateOnly(m.startDate)! || body.from > dateOnly(m.endDate)!)
        throw Problems.validation([{ path: "from", message: "Choose a date within the membership" }]);
      const after = await this.update(tx, access, id, { status: "paused", pausedFrom: toDate(body.from) });
      await this.event(tx, access, m, "paused", body.from, null, body.reason);
      await this.log(
        tx,
        access,
        meta,
        "membership.paused",
        "student",
        m.studentId,
        membershipDto(m, today),
        membershipDto(after, today),
        m.branchId,
        body.reason,
      );
      return after;
    });
  }

  /** Resume: the paused days are added to the end date (OD-039). */
  async resume(access: AccessContext, id: string, version: number, on: string, meta: RequestMeta) {
    return this.change(access, id, version, async (tx, m, today) => {
      if (m.status !== "paused" || !m.pausedFrom)
        throw Problems.conflict("MEMBERSHIP_NOT_PAUSED", "This membership is not paused");
      const from = dateOnly(m.pausedFrom)!;
      if (on <= from) throw Problems.validation([{ path: "on", message: "Must be after the pause started" }]);
      const endDate = plusDays(dateOnly(m.endDate)!, daysBetween(from, on));
      // The enrolment may have ended while this was paused: never run past it (OD-040).
      await tx.$queryRaw`SELECT id FROM enrolments WHERE id = ${m.enrolmentId}::uuid FOR UPDATE`;
      const e = await tx.enrolment.findUnique({ where: { id: m.enrolmentId } });
      if (e && e.status !== "active" && e.endDate && endDate > dateOnly(e.endDate)!)
        throw Problems.conflict(
          "ENROLMENT_ENDED",
          `The enrolment ended on ${dateOnly(e.endDate)}`,
          "Resuming would run the membership past it. Cancel the membership instead.",
        );
      await this.noOverlap(tx, m, dateOnly(m.startDate)!, endDate);
      const after = await this.update(tx, access, id, {
        status: "active",
        pausedFrom: null,
        endDate: toDate(endDate),
      });
      await this.event(tx, access, m, "resumed", from, plusDays(on, -1), null);
      await this.log(
        tx,
        access,
        meta,
        "membership.resumed",
        "student",
        m.studentId,
        membershipDto(m, today),
        membershipDto(after, today),
        m.branchId,
      );
      return after;
    });
  }

  /** Cancel: the membership ends on `lastDay` (the day before it starts, to cancel one not yet begun). No refund logic (OD-010). */
  async cancel(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof CancelBody>,
    meta: RequestMeta,
  ) {
    return this.change(access, id, version, async (tx, m, today) => {
      const start = dateOnly(m.startDate)!;
      if (body.lastDay < plusDays(start, -1) || body.lastDay > dateOnly(m.endDate)!)
        throw Problems.validation([
          { path: "lastDay", message: "Choose a date between the day before it starts and its end date" },
        ]);
      const after = await this.update(tx, access, id, {
        status: "cancelled",
        pausedFrom: null,
        cancelledOn: toDate(today),
        cancelReason: body.reason,
        endDate: toDate(body.lastDay),
      });
      await this.event(tx, access, m, "cancelled", null, body.lastDay, body.reason);
      await this.log(
        tx,
        access,
        meta,
        "membership.cancelled",
        "student",
        m.studentId,
        membershipDto(m, today),
        membershipDto(after, today),
        m.branchId,
        body.reason,
      );
      return after;
    });
  }

  /** Renew: a new membership starting the day after this one ends, on the same or another plan. */
  async renew(
    access: AccessContext,
    id: string,
    version: number,
    planId: string | undefined,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const m = await this.locked(tx, access, id, version);
      if (m.status === "cancelled")
        throw Problems.conflict("MEMBERSHIP_CANCELLED", "A cancelled membership cannot be renewed");
      if (m.status === "paused")
        throw Problems.conflict(
          "MEMBERSHIP_PAUSED",
          "Resume this membership before renewing it",
          "Its end date is not known while it is paused.",
        );
      const already = await tx.membership.findFirst({
        where: { renewedFromId: id, status: { not: "cancelled" } },
      });
      if (already) throw Problems.conflict("ALREADY_RENEWED", "This membership has already been renewed");
      // Locked like `sell`, so ending the enrolment at the same moment cannot slip past its check.
      await tx.$queryRaw`SELECT id FROM enrolments WHERE id = ${m.enrolmentId}::uuid FOR UPDATE`;
      const e = await tx.enrolment.findUnique({ where: { id: m.enrolmentId } });
      if (!e || e.status !== "active") throw Problems.conflict("ENROLMENT_ENDED", "The enrolment has ended");
      const start = plusDays(dateOnly(m.endDate)!, 1);
      const next = await this.create(tx, access, e, planId ?? m.planId, start, id);
      await this.event(tx, access, m, "renewed", start, null, null);
      await this.log(
        tx,
        access,
        meta,
        "membership.renewed",
        "student",
        m.studentId,
        { id },
        next,
        m.branchId,
      );
      return next;
    });
  }

  // ---- helpers -----------------------------------------------------------------------------------

  private applicable(e: Enrolment): Prisma.MembershipPlanWhereInput {
    return {
      isActive: true,
      AND: [
        { OR: [{ branchId: null }, { branchId: e.branchId }] },
        { OR: [{ programmeId: null }, { programmeId: e.programmeId }] },
      ],
    };
  }

  private async create(
    tx: Tx,
    access: AccessContext,
    e: Enrolment,
    planId: string,
    startDate: string,
    renewedFromId: string | null,
  ) {
    const plan = await tx.membershipPlan.findFirst({ where: { id: planId, ...this.applicable(e) } });
    if (!plan)
      throw Problems.validation([
        { path: "planId", message: "Choose an active plan offered for this programme" },
      ]);
    const r = await tx.$queryRaw<{ end: Date }[]>`
      SELECT ((${startDate}::date + make_interval(months => ${plan.durationMonths}::int))::date - 1) AS end`;
    const endDate = dateOnly(r[0]!.end)!;
    await this.noOverlap(tx, { id: null, enrolmentId: e.id }, startDate, endDate);
    const m = await tx.membership.create({
      data: {
        branchId: e.branchId,
        studentId: e.studentId,
        enrolmentId: e.id,
        planId: plan.id,
        planName: plan.name,
        durationMonths: plan.durationMonths,
        classCount: plan.classCount,
        price: plan.price,
        registrationFee: renewedFromId ? 0 : plan.registrationFee,
        currency: plan.currency,
        startDate: toDate(startDate),
        endDate: toDate(endDate),
        renewedFromId,
        createdBy: access.userId,
        updatedBy: access.userId,
      },
    });
    await this.event(tx, access, m, "sold", startDate, endDate, null);
    return membershipDto(m, await branchToday(tx, e.branchId));
  }

  /** A friendly 409 before the exclusion constraint would refuse overlapping memberships. */
  private async noOverlap(tx: Tx, m: { id: string | null; enrolmentId: string }, start: string, end: string) {
    // Same test as the exclusion constraint: covered days (a membership cancelled before it began has none).
    const rows = await tx.$queryRaw<{ start_date: Date; end_date: Date }[]>`
      SELECT start_date, end_date FROM memberships
       WHERE enrolment_id = ${m.enrolmentId}::uuid
         AND (${m.id}::uuid IS NULL OR id <> ${m.id}::uuid)
         AND daterange(start_date, end_date + 1) && daterange(${start}::date, ${end}::date + 1)
       ORDER BY start_date LIMIT 1`;
    const clash = rows[0] ? { startDate: rows[0].start_date, endDate: rows[0].end_date } : null;
    if (clash)
      throw Problems.conflict(
        "MEMBERSHIP_OVERLAP",
        "These dates overlap another membership on this enrolment",
        `The other membership runs ${dateOnly(clash.startDate)} to ${dateOnly(clash.endDate)}.`,
      );
  }

  private async enrolment(
    tx: Tx,
    access: AccessContext,
    id: string,
    perm: "enrolment.read" | "enrolment.write",
  ) {
    const e = await tx.enrolment.findUnique({ where: { id } });
    if (!e || !access.can("enrolment.read", e.branchId)) throw Problems.notFound("Enrolment");
    access.requireAt(perm, e.branchId);
    return e;
  }

  private async locked(tx: Tx, access: AccessContext, id: string, version: number) {
    const m = await tx.membership.findUnique({ where: { id } });
    if (!m || !access.can("enrolment.read", m.branchId)) throw Problems.notFound("Membership");
    access.requireAt("enrolment.write", m.branchId);
    await lockVersion(tx, "memberships", id, version, "Membership");
    return m;
  }

  private change(
    access: AccessContext,
    id: string,
    version: number,
    fn: (tx: Tx, m: Membership, today: string) => Promise<Membership>,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const m = await this.locked(tx, access, id, version);
      if (m.status === "cancelled")
        throw Problems.conflict("MEMBERSHIP_CANCELLED", "This membership is cancelled");
      const today = await branchToday(tx, m.branchId);
      return membershipDto(await fn(tx, m, today), today);
    });
  }

  private update(tx: Tx, access: AccessContext, id: string, data: Prisma.MembershipUpdateInput) {
    return tx.membership.update({
      where: { id },
      data: { ...data, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
    });
  }

  private event(
    tx: Tx,
    access: AccessContext,
    m: { id: string; branchId: string },
    kind: string,
    from: string | null,
    to: string | null,
    reason: string | null,
  ) {
    return tx.membershipEvent.create({
      data: {
        membershipId: m.id,
        branchId: m.branchId,
        kind,
        fromDate: from ? toDate(from) : null,
        toDate: to ? toDate(to) : null,
        reason,
        createdBy: access.userId,
      },
    });
  }

  private async uniqueName(tx: Tx, branchId: string | null, name: string, except?: string) {
    const clash = await tx.membershipPlan.findFirst({
      where: {
        branchId,
        name: { equals: name, mode: "insensitive" },
        ...(except ? { id: { not: except } } : {}),
      },
    });
    if (clash) throw Problems.conflict("NAME_TAKEN", "A plan with that name already exists here");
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
