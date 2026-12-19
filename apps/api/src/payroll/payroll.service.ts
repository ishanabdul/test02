import { Injectable } from "@nestjs/common";
import { calculatePay, coveredDays, minorUnits, type PayKind } from "@redbelt/shared";
import type { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { ProblemError, Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import { checkPlaces } from "../finance/finance.schemas.js";
import { D, money, post, round, systemAccounts, ZERO } from "../finance/ledger.js";
import type { Compensation, LeaveRequest, PayrollLine, PayrollRun } from "../generated/prisma/client.js";
import type {
  CompensationBody,
  CreateRunBody,
  DecideBody,
  LeaveBody,
  LeaveQuery,
  LineBody,
  PayBody,
} from "./payroll.schemas.js";

const DAY = 86_400_000;
const addDays = (iso: string, n: number) => dateOnly(new Date(Date.parse(iso) + n * DAY))!;

const compDto = (c: Compensation) => ({
  id: c.id,
  employeeId: c.employeeId,
  kind: c.kind,
  amount: money(c.amount, c.currency)!,
  currency: c.currency,
  startsOn: dateOnly(c.startsOn)!,
  endsOn: dateOnly(c.endsOn),
  note: c.note,
  version: c.version,
});

const leaveDto = (l: LeaveRequest & { employee?: { fullName: string; employeeNo: string } }) => ({
  id: l.id,
  branchId: l.branchId,
  employeeId: l.employeeId,
  employeeName: l.employee?.fullName ?? null,
  employeeNo: l.employee?.employeeNo ?? null,
  kind: l.kind,
  startsOn: dateOnly(l.startsOn)!,
  endsOn: dateOnly(l.endsOn)!,
  days: l.days,
  reason: l.reason,
  status: l.status,
  requestedBy: l.requestedBy,
  requestedAt: l.requestedAt.toISOString(),
  decidedBy: l.decidedBy,
  decidedAt: l.decidedAt?.toISOString() ?? null,
  decisionNote: l.decisionNote,
  version: l.version,
});

const runHead = (r: PayrollRun) => ({
  id: r.id,
  month: dateOnly(r.month)!.slice(0, 7),
  currency: r.currency,
  status: r.status,
  submittedBy: r.submittedBy,
  approvedBy: r.approvedBy,
  finalisedBy: r.finalisedBy,
  finalisedAt: r.finalisedAt?.toISOString() ?? null,
  paidOn: dateOnly(r.paidOn),
  paidMethod: r.paidMethod,
  returnedReason: r.returnedReason,
  calculatedAt: r.calculatedAt?.toISOString() ?? null,
  version: r.version,
});

/**
 * Staff pay, leave and payroll runs (PAY-001..006, HR-004). Calculation is the pure `calculatePay`
 * in @redbelt/shared; this service gathers its inputs, keeps the workflow and posts to the ledger.
 * Runs are organisation-wide work; leave follows the branch it was requested at.
 */
@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- compensation ---------------------------------------------------------------------------------

  private requirePayView(access: AccessContext) {
    if (!access.hasOrgWide("payroll.read") && !access.hasOrgWide("hr.sensitive.read"))
      throw Problems.forbidden();
  }

  async listCompensations(access: AccessContext, employeeId: string) {
    this.requirePayView(access);
    return this.prisma.scoped(access, async (tx) => {
      await this.employee(tx, employeeId);
      const rows = await tx.compensation.findMany({
        where: { employeeId },
        orderBy: [{ startsOn: "desc" }, { kind: "asc" }],
      });
      return { data: rows.map(compDto) };
    });
  }

  async addCompensation(
    access: AccessContext,
    employeeId: string,
    body: z.infer<typeof CompensationBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("payroll.prepare");
    try {
      minorUnits(body.currency);
    } catch {
      throw Problems.validation([{ path: "currency", message: "This currency is not supported" }]);
    }
    if (!checkPlaces(body.amount, body.currency))
      throw Problems.validation([
        { path: "amount", message: `At most ${minorUnits(body.currency)} decimal places` },
      ]);
    return this.prisma.scoped(access, async (tx) => {
      await this.employee(tx, employeeId);
      // A new rate replaces the current one of the same kind from its first day.
      const later = await tx.compensation.findFirst({
        where: { employeeId, kind: body.kind, endsOn: { gte: toDate(body.startsOn) } },
        orderBy: { startsOn: "desc" },
      });
      if (later)
        throw Problems.conflict(
          "RATE_OVERLAPS",
          `A ${body.kind.replace("_", " ")} rate already covers ${body.startsOn}`,
          "Choose a first day after the last day of the existing rate.",
        );
      const current = await tx.compensation.findFirst({
        where: { employeeId, kind: body.kind, endsOn: null },
      });
      if (current) {
        if (dateOnly(current.startsOn)! >= body.startsOn)
          throw Problems.conflict(
            "RATE_STARTS_TOO_EARLY",
            `The new rate must start after ${dateOnly(current.startsOn)}, when the current one started`,
          );
        await lockVersion(tx, "compensations", current.id, current.version, "Pay rate");
        await tx.compensation.update({
          where: { id: current.id },
          data: { endsOn: toDate(addDays(body.startsOn, -1)), version: { increment: 1 } },
        });
      }
      const row = await tx.compensation.create({
        data: {
          employeeId,
          kind: body.kind,
          amount: body.amount,
          currency: body.currency,
          startsOn: toDate(body.startsOn),
          note: body.note ?? null,
          createdBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "compensation.added",
        "compensation",
        row.id,
        current && compDto(current),
        compDto(row),
      );
      return compDto(row);
    });
  }

  async endCompensation(
    access: AccessContext,
    id: string,
    version: number,
    endsOn: string,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("payroll.prepare");
    return this.prisma.scoped(access, async (tx) => {
      const c = await tx.compensation.findUnique({ where: { id } });
      if (!c) throw Problems.notFound("Pay rate");
      await lockVersion(tx, "compensations", id, version, "Pay rate");
      if (c.endsOn) throw Problems.conflict("ALREADY_ENDED", "This pay rate has already ended");
      if (endsOn < dateOnly(c.startsOn)!)
        throw Problems.validation([{ path: "endsOn", message: "Must be on or after the first day" }]);
      const after = await tx.compensation.update({
        where: { id },
        data: { endsOn: toDate(endsOn), version: { increment: 1 } },
      });
      await this.log(tx, access, meta, "compensation.ended", "compensation", id, compDto(c), compDto(after));
      return compDto(after);
    });
  }

  // ---- leave ----------------------------------------------------------------------------------------

  async listLeave(access: AccessContext, q: z.infer<typeof LeaveQuery>) {
    const scope = access.branchesFor("employee.read");
    if (scope !== "all" && scope.size === 0) throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.leaveRequest.findMany({
        where: {
          ...(scope === "all" ? {} : { branchId: { in: [...scope] } }),
          ...(q.employeeId ? { employeeId: q.employeeId } : {}),
          ...(q.status ? { status: q.status } : {}),
        },
        include: { employee: { select: { fullName: true, employeeNo: true } } },
        orderBy: [{ startsOn: "desc" }],
        take: 200,
      });
      // The reason can be medical: only HR (sensitive) and the person who asked see it.
      return {
        data: rows.map((l) => {
          const d = leaveDto(l);
          return access.can("hr.sensitive.read", l.branchId) || l.requestedBy === access.userId
            ? d
            : { ...d, reason: null };
        }),
      };
    });
  }

  async requestLeave(
    access: AccessContext,
    employeeId: string,
    body: z.infer<typeof LeaveBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      await this.employee(tx, employeeId);
      if (!access.can("employee.read", body.branchId) && !access.can("employee.write", body.branchId))
        throw Problems.notFound("Branch");
      access.requireAt("employee.write", body.branchId);
      const assigned = await tx.employeeBranchAssignment.findFirst({
        where: {
          employeeId,
          branchId: body.branchId,
          startDate: { lte: toDate(body.startsOn) },
          OR: [{ endDate: null }, { endDate: { gte: toDate(body.startsOn) } }],
        },
      });
      if (!assigned)
        throw Problems.validation([
          { path: "branchId", message: "The employee does not work at this branch then" },
        ]);
      const days = Math.round((Date.parse(body.endsOn) - Date.parse(body.startsOn)) / DAY) + 1;
      try {
        const row = await tx.leaveRequest.create({
          data: {
            branchId: body.branchId,
            employeeId,
            kind: body.kind,
            startsOn: toDate(body.startsOn),
            endsOn: toDate(body.endsOn),
            days,
            reason: body.reason ?? null,
            requestedBy: access.userId,
          },
        });
        await this.log(
          tx,
          access,
          meta,
          "leave.requested",
          "leave_request",
          row.id,
          null,
          leaveDto(row),
          row.branchId,
        );
        return leaveDto(row);
      } catch (e) {
        if (String((e as Error).message).includes("leave_no_overlap"))
          throw Problems.conflict("LEAVE_OVERLAPS", "This person already has leave on some of these days");
        throw e;
      }
    });
  }

  async decideLeave(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof DecideBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const l = await tx.leaveRequest.findUnique({ where: { id } });
      if (!l || !access.can("employee.read", l.branchId)) throw Problems.notFound("Leave request");
      access.requireAt("employee.write", l.branchId);
      await lockVersion(tx, "leave_requests", id, version, "Leave request");
      if (l.status !== "requested")
        throw Problems.conflict("ALREADY_DECIDED", "This request has already been decided");
      if (l.requestedBy === access.userId)
        throw new ProblemError(403, "SAME_PERSON", "Someone else must decide your own request");
      const after = await tx.leaveRequest.update({
        where: { id },
        data: {
          status: body.approve ? "approved" : "rejected",
          decidedBy: access.userId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
          version: { increment: 1 },
        },
      });
      await this.log(
        tx,
        access,
        meta,
        body.approve ? "leave.approved" : "leave.rejected",
        "leave_request",
        id,
        leaveDto(l),
        leaveDto(after),
        l.branchId,
        body.note ?? null,
      );
      return leaveDto(after);
    });
  }

  async cancelLeave(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const l = await tx.leaveRequest.findUnique({ where: { id } });
      if (!l || !access.can("employee.read", l.branchId)) throw Problems.notFound("Leave request");
      access.requireAt("employee.write", l.branchId);
      await lockVersion(tx, "leave_requests", id, version, "Leave request");
      if (!["requested", "approved"].includes(l.status))
        throw Problems.conflict("NOT_CANCELLABLE", "Only requested or approved leave can be cancelled");
      // Leave already counted in a finalised payroll stays as paid; corrections go in a later run.
      const after = await tx.leaveRequest.update({
        where: { id },
        data: { status: "cancelled", decisionNote: reason, version: { increment: 1 } },
      });
      await this.log(
        tx,
        access,
        meta,
        "leave.cancelled",
        "leave_request",
        id,
        leaveDto(l),
        leaveDto(after),
        l.branchId,
        reason,
      );
      return leaveDto(after);
    });
  }

  // ---- payroll runs ---------------------------------------------------------------------------------

  async listRuns(access: AccessContext) {
    access.requireOrgWide("payroll.read");
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.payrollRun.findMany({
        orderBy: [{ month: "desc" }, { createdAt: "desc" }],
        take: 120,
      });
      const totals = await tx.payrollLine.groupBy({ by: ["runId"], _sum: { amount: true } });
      const counts = await tx.$queryRaw<{ run_id: string; n: number }[]>`
        SELECT run_id, count(DISTINCT employee_id)::int AS n FROM payroll_lines GROUP BY run_id`;
      return {
        data: rows.map((r) => ({
          ...runHead(r),
          net: money(totals.find((t) => t.runId === r.id)?._sum.amount ?? ZERO, r.currency)!,
          people: counts.find((c) => c.run_id === r.id)?.n ?? 0,
        })),
      };
    });
  }

  async createRun(access: AccessContext, body: z.infer<typeof CreateRunBody>, meta: RequestMeta) {
    access.requireOrgWide("payroll.prepare");
    try {
      minorUnits(body.currency);
    } catch {
      throw Problems.validation([{ path: "currency", message: "This currency is not supported" }]);
    }
    return this.prisma.scoped(access, async (tx) => {
      const month = `${body.month}-01`;
      const existing = await tx.payrollRun.findFirst({
        where: { month: toDate(month), currency: body.currency, status: { not: "cancelled" } },
      });
      if (existing)
        throw Problems.conflict(
          "RUN_EXISTS",
          `There is already a ${body.currency} payroll for ${body.month}`,
        );
      // Serialise starts for the same month so two at once get a clear answer, not a 500.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payroll:${month}:${body.currency}`}))`;
      const again = await tx.payrollRun.findFirst({
        where: { month: toDate(month), currency: body.currency, status: { not: "cancelled" } },
      });
      if (again)
        throw Problems.conflict(
          "RUN_EXISTS",
          `There is already a ${body.currency} payroll for ${body.month}`,
        );
      const run = await tx.payrollRun.create({
        data: {
          month: toDate(month),
          currency: body.currency,
          preparedBy: access.userId,
          createdBy: access.userId,
        },
      });
      await this.calculate(tx, access, run);
      await this.log(tx, access, meta, "payroll.created", "payroll_run", run.id, null, runHead(run));
      return this.runDto(tx, run.id);
    });
  }

  async getRun(access: AccessContext, id: string) {
    access.requireOrgWide("payroll.read");
    return this.prisma.scoped(access, async (tx) => this.runDto(tx, id));
  }

  async recalculate(access: AccessContext, id: string, version: number, meta: RequestMeta) {
    access.requireOrgWide("payroll.prepare");
    return this.prisma.scoped(access, async (tx) => {
      const run = await this.lockRun(tx, id, version);
      if (run.status !== "draft")
        throw Problems.conflict("NOT_DRAFT", "Only a draft payroll can be recalculated");
      await tx.payrollLine.deleteMany({ where: { runId: id, auto: true } });
      await this.calculate(tx, access, run);
      await tx.payrollRun.update({ where: { id }, data: { version: { increment: 1 } } });
      await this.log(tx, access, meta, "payroll.recalculated", "payroll_run", id, null, null);
      return this.runDto(tx, id);
    });
  }

  async addLine(
    access: AccessContext,
    runId: string,
    version: number,
    body: z.infer<typeof LineBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("payroll.prepare");
    return this.prisma.scoped(access, async (tx) => {
      const run = await this.lockRun(tx, runId, version);
      if (run.status !== "draft")
        throw Problems.conflict("NOT_DRAFT", "Lines can only be added to a draft payroll");
      await this.employee(tx, body.employeeId);
      const branch = await tx.branch.findUnique({ where: { id: body.branchId } });
      if (!branch) throw Problems.validation([{ path: "branchId", message: "Choose a branch" }]);
      if (!checkPlaces(body.rate.replace("-", ""), run.currency))
        throw Problems.validation([
          { path: "rate", message: `At most ${minorUnits(run.currency)} decimal places` },
        ]);
      let rate = D(body.rate);
      if (body.kind !== "adjustment" && rate.isNegative())
        throw Problems.validation([{ path: "rate", message: "Enter the amount without a minus sign" }]);
      if (body.kind === "deduction") rate = rate.negated();
      const amount = round(rate.times(body.quantity), run.currency);
      if (amount.isZero()) throw Problems.validation([{ path: "rate", message: "Must not be zero" }]);
      const line = await tx.payrollLine.create({
        data: {
          runId,
          branchId: body.branchId,
          employeeId: body.employeeId,
          kind: body.kind,
          description: body.description,
          quantity: body.quantity,
          rate: rate.toFixed(),
          amount: amount.toFixed(),
          createdBy: access.userId,
        },
      });
      await tx.payrollRun.update({ where: { id: runId }, data: { version: { increment: 1 } } });
      await this.log(
        tx,
        access,
        meta,
        "payroll.line_added",
        "payroll_run",
        runId,
        null,
        lineDto(line, run.currency),
      );
      return this.runDto(tx, runId);
    });
  }

  async removeLine(access: AccessContext, lineId: string, meta: RequestMeta) {
    access.requireOrgWide("payroll.prepare");
    return this.prisma.scoped(access, async (tx) => {
      const line = await tx.payrollLine.findUnique({ where: { id: lineId } });
      if (!line) throw Problems.notFound("Payroll line");
      // Lock the run so a removal never races a submit or approval.
      await tx.$queryRaw`SELECT id FROM payroll_runs WHERE id = ${line.runId}::uuid FOR UPDATE`;
      const run = await tx.payrollRun.findUniqueOrThrow({ where: { id: line.runId } });
      if (run.status !== "draft")
        throw Problems.conflict("NOT_DRAFT", "Lines can only be removed from a draft payroll");
      if (line.auto)
        throw Problems.conflict("CALCULATED_LINE", "Calculated lines change by recalculating, not by hand");
      await tx.payrollLine.delete({ where: { id: lineId } });
      await tx.payrollRun.update({ where: { id: run.id }, data: { version: { increment: 1 } } });
      await this.log(
        tx,
        access,
        meta,
        "payroll.line_removed",
        "payroll_run",
        run.id,
        lineDto(line, run.currency),
        null,
      );
      return this.runDto(tx, run.id);
    });
  }

  async transition(
    access: AccessContext,
    id: string,
    version: number,
    action: "submit" | "approve" | "return" | "finalise" | "cancel",
    reason: string | null,
    meta: RequestMeta,
  ) {
    const perm = {
      submit: "payroll.prepare",
      cancel: "payroll.prepare",
      approve: "payroll.approve",
      return: "payroll.approve",
      finalise: "payroll.finalise",
    } as const;
    access.requireOrgWide(perm[action]);
    return this.prisma.scoped(access, async (tx) => {
      const run = await this.lockRun(tx, id, version);
      const need = {
        submit: ["draft"],
        cancel: ["draft"],
        approve: ["in_review"],
        return: ["in_review", "approved"],
        finalise: ["approved"],
      }[action];
      if (!need.includes(run.status))
        throw Problems.conflict(
          "WRONG_STATUS",
          `A ${run.status.replace("_", " ")} payroll cannot be ${action === "return" ? "returned" : action + "d"}`,
        );
      const now = new Date();
      let data: Record<string, unknown>;
      if (action === "submit") {
        const lines = await tx.payrollLine.findMany({ where: { runId: id } });
        if (!lines.length) throw Problems.business("EMPTY_PAYROLL", "There is nobody to pay in this payroll");
        const net = new Map<string, ReturnType<typeof D>>();
        for (const l of lines) net.set(l.employeeId, (net.get(l.employeeId) ?? ZERO).plus(D(l.amount)));
        if ([...net.values()].some((v) => v.isNegative()))
          throw Problems.business(
            "NEGATIVE_PAY",
            "Someone's pay would be below zero",
            "Check the deductions before sending it for approval.",
          );
        data = {
          status: "in_review",
          submittedBy: access.userId,
          submittedAt: now,
          returnedReason: null,
          approvedBy: null,
          approvedAt: null,
        };
      } else if (action === "approve") {
        if (run.submittedBy === access.userId)
          throw new ProblemError(
            403,
            "SAME_PERSON",
            "Someone else must approve a payroll you sent for approval",
          );
        data = { status: "approved", approvedBy: access.userId, approvedAt: now };
      } else if (action === "return") {
        data = { status: "draft", returnedReason: reason, approvedBy: null, approvedAt: null };
      } else if (action === "cancel") {
        data = { status: "cancelled" };
      } else {
        await this.postAccrual(tx, access, run);
        data = { status: "finalised", finalisedBy: access.userId, finalisedAt: now };
      }
      const after = await tx.payrollRun.update({
        where: { id },
        data: { ...data, version: { increment: 1 } },
      });
      await this.log(
        tx,
        access,
        meta,
        `payroll.${action === "return" ? "returned" : action + (action.endsWith("e") ? "d" : "ed")}`,
        "payroll_run",
        id,
        runHead(run),
        runHead(after),
        null,
        reason,
      );
      return this.runDto(tx, id);
    });
  }

  async markPaid(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof PayBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("payroll.finalise");
    return this.prisma.scoped(access, async (tx) => {
      const run = await this.lockRun(tx, id, version);
      if (run.status !== "finalised")
        throw Problems.conflict("WRONG_STATUS", "Only a finalised payroll can be marked paid");
      const month = dateOnly(run.month)!;
      if (body.paidOn < month)
        throw Problems.validation([{ path: "paidOn", message: "Must not be before the payroll month" }]);
      const acc = await systemAccounts(tx);
      for (const b of await this.branchTotals(tx, id)) {
        const today = await branchToday(tx, b.branchId);
        if (body.paidOn > today)
          throw Problems.validation([{ path: "paidOn", message: "Must not be in the future" }]);
        if (b.total.isZero()) continue;
        // A branch whose lines net below zero (e.g. a deduction charged there) reduces what is paid out,
        // so the payments always add up to the run's net pay and clear salaries payable.
        const amount = b.total.abs();
        const journalId = await post(tx, access, {
          branchId: b.branchId,
          date: body.paidOn,
          currency: run.currency,
          sourceType: "payroll_payment",
          sourceId: id,
          memo: `Salaries paid ${month.slice(0, 7)}`,
          lines: b.total.gt(0)
            ? [
                { accountId: acc.salaries_payable, debit: amount },
                { accountId: acc[body.method], credit: amount },
              ]
            : [
                { accountId: acc[body.method], debit: amount },
                { accountId: acc.salaries_payable, credit: amount },
              ],
        });
        await tx.payrollPosting.create({
          data: {
            runId: id,
            branchId: b.branchId,
            kind: "payment",
            amount: b.total.toFixed(),
            journalEntryId: journalId,
          },
        });
      }
      const after = await tx.payrollRun.update({
        where: { id },
        data: {
          status: "paid",
          paidBy: access.userId,
          paidOn: toDate(body.paidOn),
          paidMethod: body.method,
          version: { increment: 1 },
        },
      });
      await this.log(tx, access, meta, "payroll.paid", "payroll_run", id, runHead(run), runHead(after));
      return this.runDto(tx, id);
    });
  }

  async payslip(access: AccessContext, runId: string, employeeId: string) {
    access.requireOrgWide("payroll.read");
    return this.prisma.scoped(access, async (tx) => {
      const run = await tx.payrollRun.findUnique({ where: { id: runId } });
      if (!run) throw Problems.notFound("Payroll");
      const e = await this.employee(tx, employeeId);
      const lines = await tx.payrollLine.findMany({
        where: { runId, employeeId },
        orderBy: [{ auto: "desc" }, { createdAt: "asc" }],
      });
      if (!lines.length) throw Problems.notFound("Payslip");
      const branches = await tx.branch.findMany({
        where: { id: { in: [...new Set(lines.map((l) => l.branchId))] } },
        select: { id: true, name: true },
      });
      const earned = lines.filter((l) => D(l.amount).gt(0)).reduce((a, l) => a.plus(D(l.amount)), ZERO);
      const taken = lines.filter((l) => D(l.amount).lt(0)).reduce((a, l) => a.plus(D(l.amount)), ZERO);
      return {
        run: runHead(run),
        employee: { id: e.id, fullName: e.fullName, employeeNo: e.employeeNo },
        branches,
        lines: lines.map((l) => lineDto(l, run.currency)),
        earnings: money(earned, run.currency)!,
        deductions: money(taken.negated(), run.currency)!,
        net: money(earned.plus(taken), run.currency)!,
        final: ["finalised", "paid"].includes(run.status),
      };
    });
  }

  // ---- internals ------------------------------------------------------------------------------------

  private async employee(tx: Tx, id: string) {
    const e = await tx.employee.findUnique({ where: { id } });
    if (!e) throw Problems.notFound("Employee");
    return e;
  }

  private async lockRun(tx: Tx, id: string, version: number) {
    const run = await tx.payrollRun.findUnique({ where: { id } });
    if (!run) throw Problems.notFound("Payroll");
    await lockVersion(tx, "payroll_runs", id, version, "Payroll");
    return run;
  }

  /** Build the calculated lines for everyone with a pay rate in this month and currency. */
  private async calculate(tx: Tx, access: AccessContext, run: PayrollRun) {
    const month = dateOnly(run.month)!;
    const end = `${month.slice(0, 8)}${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, "0")}`;
    const comps = await tx.compensation.findMany({
      where: {
        currency: run.currency,
        startsOn: { lte: toDate(end) },
        OR: [{ endsOn: null }, { endsOn: { gte: toDate(month) } }],
      },
    });
    const people = [...new Set(comps.map((c) => c.employeeId))];
    if (!people.length) return;
    const assignments = await tx.employeeBranchAssignment.findMany({
      where: {
        employeeId: { in: people },
        startDate: { lte: toDate(end) },
        OR: [{ endDate: null }, { endDate: { gte: toDate(month) } }],
      },
    });
    const taught = await tx.$queryRaw<{ employee_id: string; branch_id: string; day: Date; n: number }[]>`
      SELECT sc.employee_id, s.branch_id, s.local_date AS day, count(DISTINCT s.id)::int AS n
      FROM session_coaches sc JOIN class_sessions s ON s.id = sc.session_id
      WHERE s.status = 'held' AND sc.removed_at IS NULL
        AND s.local_date BETWEEN ${toDate(month)}::date AND ${toDate(end)}::date
        AND sc.employee_id = ANY(${people}::uuid[])
      GROUP BY sc.employee_id, s.branch_id, s.local_date`;
    const leave = await tx.leaveRequest.findMany({
      where: {
        employeeId: { in: people },
        kind: "unpaid",
        status: "approved",
        startsOn: { lte: toDate(end) },
        endsOn: { gte: toDate(month) },
      },
    });
    const rows: Omit<PayrollLine, "id" | "createdAt">[] = [];
    for (const employeeId of people) {
      const days = new Map<string, number>();
      for (const a of assignments.filter((x) => x.employeeId === employeeId))
        days.set(
          a.branchId,
          (days.get(a.branchId) ?? 0) + coveredDays(month, dateOnly(a.startDate)!, dateOnly(a.endDate)),
        );
      const lines = calculatePay({
        month,
        currency: run.currency,
        compensations: comps
          .filter((c) => c.employeeId === employeeId)
          .map((c) => ({
            kind: c.kind as PayKind,
            amount: D(c.amount).toFixed(),
            currency: c.currency,
            from: dateOnly(c.startsOn)!,
            to: dateOnly(c.endsOn),
          })),
        assignments: [...days].map(([branchId, d]) => ({ branchId, days: d })),
        classesTaught: taught
          .filter((t) => t.employee_id === employeeId)
          .map((t) => ({ branchId: t.branch_id, date: dateOnly(t.day)!, count: t.n })),
        unpaidLeaveDates: leave
          .filter((l) => l.employeeId === employeeId)
          .flatMap((l) => {
            const out: string[] = [];
            for (let d = dateOnly(l.startsOn)!; d <= dateOnly(l.endsOn)!; d = addDays(d, 1)) out.push(d);
            return out;
          }),
      });
      for (const l of lines)
        rows.push({
          runId: run.id,
          branchId: l.branchId,
          employeeId,
          kind: l.kind,
          description: l.description,
          quantity: D(l.quantity) as never,
          rate: D(l.rate) as never,
          amount: D(l.amount) as never,
          auto: true,
          createdBy: access.userId,
        });
    }
    if (rows.length)
      await tx.payrollLine.createMany({
        data: rows.map((r) => ({
          ...r,
          quantity: String(r.quantity),
          rate: String(r.rate),
          amount: String(r.amount),
        })),
      });
    await tx.payrollRun.update({ where: { id: run.id }, data: { calculatedAt: new Date() } });
  }

  private async branchTotals(tx: Tx, runId: string) {
    const g = await tx.payrollLine.groupBy({ by: ["branchId"], where: { runId }, _sum: { amount: true } });
    return g
      .map((x) => ({ branchId: x.branchId, total: D(x._sum.amount ?? 0) }))
      .sort((a, b) => a.branchId.localeCompare(b.branchId));
  }

  /** Salary cost per branch: Dr Salaries / Cr Salaries payable, dated the last day of the month. */
  private async postAccrual(tx: Tx, access: AccessContext, run: PayrollRun) {
    const month = dateOnly(run.month)!;
    const last = dateOnly(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)))!;
    const acc = await systemAccounts(tx);
    for (const b of await this.branchTotals(tx, run.id)) {
      if (b.total.isZero()) continue;
      const positive = b.total.gt(0);
      const amount = b.total.abs();
      const journalId = await post(tx, access, {
        branchId: b.branchId,
        date: last,
        currency: run.currency,
        sourceType: "payroll",
        sourceId: run.id,
        memo: `Salaries ${month.slice(0, 7)}`,
        lines: positive
          ? [
              { accountId: acc.salaries, debit: amount },
              { accountId: acc.salaries_payable, credit: amount },
            ]
          : [
              { accountId: acc.salaries_payable, debit: amount },
              { accountId: acc.salaries, credit: amount },
            ],
      });
      await tx.payrollPosting.create({
        data: {
          runId: run.id,
          branchId: b.branchId,
          kind: "accrual",
          amount: b.total.toFixed(),
          journalEntryId: journalId,
        },
      });
    }
  }

  private async runDto(tx: Tx, id: string) {
    const run = await tx.payrollRun.findUnique({ where: { id } });
    if (!run) throw Problems.notFound("Payroll");
    const lines = await tx.payrollLine.findMany({
      where: { runId: id },
      include: { employee: { select: { fullName: true, employeeNo: true } } },
      orderBy: [{ auto: "desc" }, { createdAt: "asc" }],
    });
    const byEmployee = new Map<string, typeof lines>();
    for (const l of lines) byEmployee.set(l.employeeId, [...(byEmployee.get(l.employeeId) ?? []), l]);
    const c = run.currency;
    const employees = [...byEmployee]
      .map(([employeeId, ls]) => {
        const earned = ls.filter((l) => D(l.amount).gt(0)).reduce((a, l) => a.plus(D(l.amount)), ZERO);
        const taken = ls.filter((l) => D(l.amount).lt(0)).reduce((a, l) => a.plus(D(l.amount)), ZERO);
        return {
          employeeId,
          fullName: ls[0]!.employee.fullName,
          employeeNo: ls[0]!.employee.employeeNo,
          lines: ls.map((l) => lineDto(l, c)),
          earnings: money(earned, c)!,
          deductions: money(taken.negated(), c)!,
          net: money(earned.plus(taken), c)!,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    // People with a monthly rate but no branch in the month get no salary line: say so.
    const month = dateOnly(run.month)!;
    const warnings: string[] = [];
    if (run.status === "draft") {
      const end = dateOnly(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)))!;
      const missing = await tx.$queryRaw<{ full_name: string }[]>`
        SELECT DISTINCT e.full_name FROM compensations c JOIN employees e ON e.id = c.employee_id
        WHERE c.kind = 'monthly' AND c.currency = ${c} AND c.starts_on <= ${toDate(end)}::date
          AND (c.ends_on IS NULL OR c.ends_on >= ${toDate(month)}::date)
          AND NOT EXISTS (SELECT 1 FROM employee_branch_assignments a WHERE a.employee_id = c.employee_id
            AND a.start_date <= ${toDate(end)}::date AND (a.end_date IS NULL OR a.end_date >= ${toDate(month)}::date))
        ORDER BY 1`;
      for (const m of missing)
        warnings.push(
          `${m.full_name} has a monthly salary but works at no branch this month, so it is not included.`,
        );
      const hourly = await tx.$queryRaw<{ full_name: string }[]>`
        SELECT DISTINCT e.full_name FROM compensations c JOIN employees e ON e.id = c.employee_id
        WHERE c.kind = 'hourly' AND c.currency = ${c} AND c.starts_on <= ${toDate(end)}::date
          AND (c.ends_on IS NULL OR c.ends_on >= ${toDate(month)}::date) ORDER BY 1`;
      for (const m of hourly) warnings.push(`${m.full_name} is paid by the hour: add their hours as a line.`);
    }
    const branchTotals = await this.branchTotals(tx, id);
    const total = branchTotals.reduce((a, b) => a.plus(b.total), ZERO);
    return {
      ...runHead(run),
      employees,
      branchTotals: branchTotals.map((b) => ({ branchId: b.branchId, total: money(b.total, c)! })),
      net: money(total, c)!,
      warnings,
    };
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

const lineDto = (l: PayrollLine, currency: string) => ({
  id: l.id,
  branchId: l.branchId,
  employeeId: l.employeeId,
  kind: l.kind,
  description: l.description,
  quantity: D(l.quantity).toFixed(),
  rate: money(l.rate, currency)!,
  amount: money(l.amount, currency)!,
  auto: l.auto,
});
