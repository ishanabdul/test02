import { Injectable } from "@nestjs/common";
import type { Permission } from "@redbelt/shared";
import type { AccessContext, BranchSet } from "../access/access-context.js";
import { Problems } from "../common/problem.js";
import { dateOnly } from "../common/schemas.js";
import { PrismaService } from "../database/prisma.service.js";
import { FinanceService } from "../finance/finance.service.js";
import { Prisma } from "../generated/prisma/client.js";

export interface Dashboard {
  /** Students registered at branches in scope (student.read); null when not permitted. */
  students: { active: number; newLast30Days: number } | null;
  /** Today's sessions at each branch's local date (class.read). */
  today: { sessions: number; cancelled: number; registersTaken: number } | null;
  /** Marks on sessions held in the last 7 days (attendance.read). */
  attendance7Days: { present: number; late: number; absent: number; excused: number } | null;
  /** Memberships (enrolment.read). */
  memberships: {
    current: number;
    paused: number;
    endingSoon: {
      id: string;
      studentId: string;
      studentName: string;
      planName: string;
      branchId: string;
      endDate: string;
    }[];
  } | null;
  /** Money this month and owed now, per currency (finance.read). */
  money: { currency: string; invoicedThisMonth: string; receivedThisMonth: string; owedNow: string }[] | null;
}

const ENDING_DAYS = 14;

/**
 * Dashboard v1 (RPT-001): operational counts in one request. Each block is computed only for the
 * branches where the caller holds that block's permission, and is null when they hold it nowhere.
 * Money comes from finance (Phase 5).
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly finance: FinanceService,
  ) {}

  async get(access: AccessContext, requested: string[] | undefined): Promise<Dashboard> {
    if (requested?.length && !requested.every((b) => access.can("branch.read", b)))
      throw Problems.forbidden("One or more requested branches are outside your scope");
    const scope = (p: Permission): BranchSet | null => {
      const s = access.branchesFor(p);
      const narrowed: BranchSet = requested?.length
        ? new Set(requested.filter((b) => s === "all" || s.has(b)))
        : s;
      return narrowed !== "all" && narrowed.size === 0 ? null : narrowed;
    };
    const where = (s: BranchSet, column: string) =>
      s === "all" ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(column)} = ANY(${[...s]}::uuid[])`;

    const studentScope = scope("student.read");
    const classScope = scope("class.read");
    const attendanceScope = scope("attendance.read");
    const memberScope = scope("enrolment.read");
    const moneyScope = scope("finance.read");

    return this.prisma.scoped(access, async (tx) => {
      let students: Dashboard["students"] = null;
      if (studentScope) {
        const [r] = await tx.$queryRaw<{ active: bigint; recent: bigint }[]>`
          SELECT count(*) FILTER (WHERE status = 'active') AS active,
                 count(*) FILTER (WHERE created_at >= now() - interval '30 days') AS recent
            FROM students WHERE ${where(studentScope, "registered_branch_id")}`;
        students = { active: Number(r!.active), newLast30Days: Number(r!.recent) };
      }

      let today: Dashboard["today"] = null;
      if (classScope) {
        const [r] = await tx.$queryRaw<{ sessions: bigint; cancelled: bigint; taken: bigint }[]>`
          SELECT count(*) FILTER (WHERE s.status <> 'cancelled') AS sessions,
                 count(*) FILTER (WHERE s.status = 'cancelled') AS cancelled,
                 count(*) FILTER (WHERE s.status = 'held') AS taken
            FROM class_sessions s JOIN branches b ON b.id = s.branch_id
           WHERE s.local_date = (now() AT TIME ZONE b.timezone)::date AND ${where(classScope, "s.branch_id")}`;
        today = {
          sessions: Number(r!.sessions),
          cancelled: Number(r!.cancelled),
          registersTaken: Number(r!.taken),
        };
      }

      let attendance7Days: Dashboard["attendance7Days"] = null;
      if (attendanceScope) {
        const rows = await tx.$queryRaw<{ status: string; n: bigint }[]>`
          SELECT a.status, count(*) AS n
            FROM attendance a
            JOIN class_sessions s ON s.id = a.session_id
            JOIN branches b ON b.id = s.branch_id
           WHERE s.local_date BETWEEN (now() AT TIME ZONE b.timezone)::date - 6 AND (now() AT TIME ZONE b.timezone)::date
             AND ${where(attendanceScope, "a.branch_id")}
           GROUP BY a.status`;
        const n = (k: string) => Number(rows.find((r) => r.status === k)?.n ?? 0);
        attendance7Days = {
          present: n("present"),
          late: n("late"),
          absent: n("absent"),
          excused: n("excused"),
        };
      }

      let memberships: Dashboard["memberships"] = null;
      if (memberScope) {
        const [c] = await tx.$queryRaw<{ current: bigint; paused: bigint }[]>`
          SELECT count(*) FILTER (WHERE m.status = 'active' AND m.start_date <= t.today AND m.end_date >= t.today) AS current,
                 count(*) FILTER (WHERE m.status = 'paused') AS paused
            FROM memberships m
            JOIN branches b ON b.id = m.branch_id
            CROSS JOIN LATERAL (SELECT (now() AT TIME ZONE b.timezone)::date AS today) t
           WHERE ${where(memberScope, "m.branch_id")}`;
        const ending = await tx.$queryRaw<
          {
            id: string;
            student_id: string;
            first_name: string;
            last_name: string;
            plan_name: string;
            branch_id: string;
            end_date: Date;
          }[]
        >`
          SELECT m.id, m.student_id, st.first_name, st.last_name, m.plan_name, m.branch_id, m.end_date
            FROM memberships m
            JOIN branches b ON b.id = m.branch_id
            JOIN students st ON st.id = m.student_id
           WHERE m.status = 'active'
             AND m.end_date BETWEEN (now() AT TIME ZONE b.timezone)::date
                                AND (now() AT TIME ZONE b.timezone)::date + ${ENDING_DAYS}::int
             AND NOT EXISTS (SELECT 1 FROM memberships r WHERE r.renewed_from_id = m.id AND r.status <> 'cancelled')
             AND ${where(memberScope, "m.branch_id")}
           ORDER BY m.end_date, st.last_name
           LIMIT 10`;
        memberships = {
          current: Number(c!.current),
          paused: Number(c!.paused),
          endingSoon: ending.map((r) => ({
            id: r.id,
            studentId: r.student_id,
            studentName: `${r.first_name} ${r.last_name}`,
            planName: r.plan_name,
            branchId: r.branch_id,
            endDate: dateOnly(r.end_date)!,
          })),
        };
      }
      const r = await tx.$queryRaw<{ from: Date; to: Date }[]>`
        SELECT date_trunc('month', current_date)::date AS from, current_date AS to`;
      const money = await this.finance.dashboardBlock(tx, moneyScope, {
        from: dateOnly(r[0]!.from)!,
        to: dateOnly(r[0]!.to)!,
      });
      return { students, today, attendance7Days, memberships, money };
    });
  }
}
