import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import type { AccessContext, BranchSet } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { Account, FinanceSettings } from "../generated/prisma/client.js";
import type {
  AsOfQuery,
  CreateAccountBody,
  ReportQuery,
  UpdateAccountBody,
  UpdateSettingsBody,
} from "./finance.schemas.js";
import { branchSql, D, money, ZERO } from "./ledger.js";

const settingsDto = (s: FinanceSettings) => ({
  vatRegistered: s.vatRegistered,
  vatRate: D(s.vatRate).toFixed(2),
  pricesIncludeVat: s.pricesIncludeVat,
  taxRegistrationNo: s.taxRegistrationNo,
  invoiceDueDays: s.invoiceDueDays,
  maxDiscountPercent: D(s.maxDiscountPercent).toFixed(2),
  version: s.version,
});

const accountDto = (a: Account) => ({
  id: a.id,
  code: a.code,
  name: a.name,
  type: a.type,
  systemKey: a.systemKey,
  isActive: a.isActive,
  version: a.version,
});

/**
 * Finance settings, chart of accounts, accounting periods and reports (FIN-011..015, RPT-002).
 * Reports read the ledger, so they always agree with the posted journals (BR-FIN-10).
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- settings -------------------------------------------------------------------------------------

  async getSettings(access: AccessContext) {
    if (!(["finance.read", "invoice.write", "fee.manage"] as const).some((p) => access.hasAnywhere(p)))
      throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) =>
      settingsDto(await tx.financeSettings.findUniqueOrThrow({ where: { id: 1 } })),
    );
  }

  async updateSettings(
    access: AccessContext,
    version: number,
    body: z.infer<typeof UpdateSettingsBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("finance.coa.manage");
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.financeSettings.findUniqueOrThrow({ where: { id: 1 } });
      const rows = await tx.$queryRaw<
        { version: number }[]
      >`SELECT version FROM finance_settings WHERE id = 1 FOR UPDATE`;
      if (rows[0]!.version !== version) throw Problems.stale();
      const after = await tx.financeSettings.update({
        where: { id: 1 },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "finance_settings.updated",
        entity: "finance_settings",
        entityId: "00000000-0000-0000-0000-000000000001",
        before: settingsDto(before),
        after: settingsDto(after),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return settingsDto(after);
    });
  }

  // ---- accounts -------------------------------------------------------------------------------------

  async listAccounts(access: AccessContext) {
    if (!(["finance.read", "expense.write", "invoice.write"] as const).some((p) => access.hasAnywhere(p)))
      throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) => ({
      data: (await tx.account.findMany({ orderBy: { code: "asc" } })).map(accountDto),
    }));
  }

  async createAccount(access: AccessContext, body: z.infer<typeof CreateAccountBody>, meta: RequestMeta) {
    access.requireOrgWide("finance.coa.manage");
    return this.prisma.scoped(access, async (tx) => {
      if (await tx.account.findUnique({ where: { code: body.code } }))
        throw Problems.conflict("DUPLICATE_CODE", `Account ${body.code} already exists`);
      const a = await tx.account.create({
        data: { ...body, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(tx, access, meta, "account.created", a.id, null, accountDto(a));
      return accountDto(a);
    });
  }

  async updateAccount(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateAccountBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("finance.coa.manage");
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.account.findUnique({ where: { id } });
      if (!before) throw Problems.notFound("Account");
      if (body.isActive === false && before.systemKey)
        throw Problems.conflict("SYSTEM_ACCOUNT", "This account is used automatically and stays active");
      await lockVersion(tx, "accounts", id, version, "Account");
      const after = await tx.account.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(tx, access, meta, "account.updated", id, accountDto(before), accountDto(after));
      return accountDto(after);
    });
  }

  // ---- periods --------------------------------------------------------------------------------------

  async listPeriods(access: AccessContext) {
    if (!access.hasAnywhere("finance.read")) throw Problems.forbidden();
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.accountingPeriod.findMany({ orderBy: { startsOn: "desc" }, take: 36 });
      return {
        data: rows.map((p) => ({
          id: p.id,
          month: dateOnly(p.startsOn)!.slice(0, 7),
          startsOn: dateOnly(p.startsOn)!,
          endsOn: dateOnly(p.endsOn)!,
          status: p.status,
          closedAt: p.closedAt?.toISOString() ?? null,
          version: p.version,
        })),
      };
    });
  }

  /** Close a finished month: nothing more can be posted into it (BR-FIN-08). */
  async setPeriod(
    access: AccessContext,
    id: string,
    version: number,
    close: boolean,
    reason: string | null,
    meta: RequestMeta,
  ) {
    access.requireOrgWide(close ? "finance.period.close" : "finance.period.reopen");
    return this.prisma.scoped(access, async (tx) => {
      const p = await tx.accountingPeriod.findUnique({ where: { id } });
      if (!p) throw Problems.notFound("Period");
      await lockVersion(tx, "accounting_periods", id, version, "Period");
      if (close && p.status === "closed")
        throw Problems.conflict("ALREADY_CLOSED", "This month is already closed");
      if (!close && p.status === "open")
        throw Problems.conflict("ALREADY_OPEN", "This month is already open");
      if (close) {
        // A month is finished only once it has ended at every branch, in each branch's own time zone.
        const r = await tx.$queryRaw<{ today: Date }[]>`
          SELECT coalesce(min((now() AT TIME ZONE timezone)::date), current_date) AS today FROM branches`;
        if (dateOnly(p.endsOn)! >= dateOnly(r[0]!.today)!)
          throw Problems.conflict("PERIOD_NOT_FINISHED", "Only a finished month can be closed");
      }
      const after = await tx.accountingPeriod.update({
        where: { id },
        data: {
          status: close ? "closed" : "open",
          closedBy: close ? access.userId : null,
          closedAt: close ? new Date() : null,
          version: { increment: 1 },
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: close ? "period.closed" : "period.reopened",
        entity: "accounting_period",
        entityId: id,
        before: { status: p.status },
        after: { status: after.status },
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return {
        id,
        month: dateOnly(after.startsOn)!.slice(0, 7),
        status: after.status,
        version: after.version,
      };
    });
  }

  // ---- reports --------------------------------------------------------------------------------------

  /** Income and expenses from the ledger, plus money in and money owed, per currency. */
  async summary(access: AccessContext, q: z.infer<typeof ReportQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    if (q.from > q.to) throw Problems.validation([{ path: "to", message: "Must be on or after the start" }]);
    return this.prisma.scoped(access, async (tx) => {
      const lines = await tx.$queryRaw<
        { code: string; name: string; type: string; currency: string; debit: string; credit: string }[]
      >`
        SELECT a.code, a.name, a.type, l.currency, sum(l.debit)::text AS debit, sum(l.credit)::text AS credit
        FROM journal_lines l
        JOIN journal_entries e ON e.id = l.entry_id AND e.status <> 'draft'
        JOIN accounts a ON a.id = l.account_id
        WHERE a.type IN ('income', 'expense') AND e.posting_date BETWEEN ${toDate(q.from)}::date AND ${toDate(q.to)}::date
          AND ${branchSql(scope, "l.branch_id")}
        GROUP BY a.code, a.name, a.type, l.currency
        ORDER BY a.code`;
      const received = await tx.$queryRaw<{ currency: string; method: string; total: string }[]>`
        SELECT currency, method, sum(amount)::text AS total FROM payments
        WHERE received_on BETWEEN ${toDate(q.from)}::date AND ${toDate(q.to)}::date AND ${branchSql(scope, "branch_id")}
        GROUP BY currency, method`;
      const refunded = await tx.$queryRaw<{ currency: string; total: string }[]>`
        SELECT currency, sum(amount)::text AS total FROM refunds
        WHERE status = 'approved' AND paid_on BETWEEN ${toDate(q.from)}::date AND ${toDate(q.to)}::date
          AND ${branchSql(scope, "branch_id")}
        GROUP BY currency`;
      const owed = await this.owed(tx, scope);
      const currencies = new Set([
        ...lines.map((l) => l.currency),
        ...received.map((r) => r.currency),
        ...owed.map((o) => o.currency),
      ]);
      return {
        from: q.from,
        to: q.to,
        data: [...currencies].sort().map((c) => {
          const mine = lines.filter((l) => l.currency === c);
          const income = mine
            .filter((l) => l.type === "income")
            .map((l) => ({ code: l.code, name: l.name, amount: D(l.credit).minus(D(l.debit)) }));
          const expenses = mine
            .filter((l) => l.type === "expense")
            .map((l) => ({ code: l.code, name: l.name, amount: D(l.debit).minus(D(l.credit)) }));
          const incomeTotal = income.reduce((a, l) => a.plus(l.amount), ZERO);
          const expenseTotal = expenses.reduce((a, l) => a.plus(l.amount), ZERO);
          const inByMethod = received.filter((r) => r.currency === c);
          const out = refunded.find((r) => r.currency === c);
          return {
            currency: c,
            income: income.map((l) => ({ ...l, amount: money(l.amount, c)! })),
            incomeTotal: money(incomeTotal, c)!,
            expenses: expenses.map((l) => ({ ...l, amount: money(l.amount, c)! })),
            expenseTotal: money(expenseTotal, c)!,
            profit: money(incomeTotal.minus(expenseTotal), c)!,
            received: money(
              inByMethod.reduce((a, r) => a.plus(D(r.total)), ZERO),
              c,
            )!,
            receivedByMethod: inByMethod.map((r) => ({ method: r.method, amount: money(r.total, c)! })),
            refunded: money(out ? D(out.total) : ZERO, c)!,
            owedNow: money(owed.find((o) => o.currency === c)?.owed ?? ZERO, c)!,
          };
        }),
      };
    });
  }

  /** Debits and credits per account up to a date. Total debits always equal total credits. */
  async trialBalance(access: AccessContext, q: z.infer<typeof AsOfQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.$queryRaw<
        { code: string; name: string; type: string; currency: string; debit: string; credit: string }[]
      >`
        SELECT a.code, a.name, a.type, l.currency, sum(l.debit)::text AS debit, sum(l.credit)::text AS credit
        FROM journal_lines l
        JOIN journal_entries e ON e.id = l.entry_id AND e.status <> 'draft'
        JOIN accounts a ON a.id = l.account_id
        WHERE e.posting_date <= ${toDate(q.asOf)}::date AND ${branchSql(scope, "l.branch_id")}
        GROUP BY a.code, a.name, a.type, l.currency
        ORDER BY l.currency, a.code`;
      const currencies = [...new Set(rows.map((r) => r.currency))];
      return {
        asOf: q.asOf,
        data: currencies.map((c) => {
          const accounts = rows
            .filter((r) => r.currency === c)
            .map((r) => {
              const net = D(r.debit).minus(D(r.credit));
              return {
                code: r.code,
                name: r.name,
                type: r.type,
                debit: money(net.gt(0) ? net : ZERO, c)!,
                credit: money(net.lt(0) ? net.negated() : ZERO, c)!,
              };
            });
          return {
            currency: c,
            accounts,
            totalDebit: money(
              accounts.reduce((a, r) => a.plus(D(r.debit)), ZERO),
              c,
            )!,
            totalCredit: money(
              accounts.reduce((a, r) => a.plus(D(r.credit)), ZERO),
              c,
            )!,
          };
        }),
      };
    });
  }

  /** Money owed: unpaid invoice balances grouped by how late they are. */
  async receivables(access: AccessContext, q: { branchId?: string[] }) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          id: string;
          number: string;
          branch_id: string;
          student_id: string;
          student_name: string;
          student_no: string;
          due_date: Date;
          currency: string;
          balance: string;
          days_late: number;
        }[]
      >`
        SELECT i.id, i.number, i.branch_id, i.student_id, s.first_name || ' ' || s.last_name AS student_name,
               s.student_no, i.due_date, i.currency,
               (i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0))::text AS balance,
               greatest(((now() AT TIME ZONE b.timezone)::date - i.due_date), 0)::int AS days_late
        FROM invoices i
        JOIN students s ON s.id = i.student_id
        JOIN branches b ON b.id = i.branch_id
        WHERE i.status = 'issued' AND ${branchSql(scope, "i.branch_id")}
          AND i.total > coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0)
        ORDER BY i.due_date, i.number
        LIMIT 500`;
      // Totals come from their own query with no row limit, so they always match "owed now".
      const agg = await tx.$queryRaw<
        { currency: string; current: string; d30: string; d60: string; d61: string; total: string }[]
      >`
        WITH open AS (
          SELECT i.currency,
                 i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0) AS balance,
                 greatest(((now() AT TIME ZONE b.timezone)::date - i.due_date), 0) AS late
          FROM invoices i JOIN branches b ON b.id = i.branch_id
          WHERE i.status = 'issued' AND ${branchSql(scope, "i.branch_id")}
        )
        SELECT currency,
               coalesce(sum(balance) FILTER (WHERE late = 0), 0)::text AS current,
               coalesce(sum(balance) FILTER (WHERE late BETWEEN 1 AND 30), 0)::text AS d30,
               coalesce(sum(balance) FILTER (WHERE late BETWEEN 31 AND 60), 0)::text AS d60,
               coalesce(sum(balance) FILTER (WHERE late > 60), 0)::text AS d61,
               sum(balance)::text AS total
        FROM open WHERE balance > 0 GROUP BY currency ORDER BY currency`;
      return {
        totals: agg.map((t) => ({
          currency: t.currency,
          current: money(t.current, t.currency)!,
          days1to30: money(t.d30, t.currency)!,
          days31to60: money(t.d60, t.currency)!,
          days61plus: money(t.d61, t.currency)!,
          total: money(t.total, t.currency)!,
        })),
        data: rows.map((r) => ({
          invoiceId: r.id,
          number: r.number,
          branchId: r.branch_id,
          studentId: r.student_id,
          studentName: r.student_name,
          studentNo: r.student_no,
          dueDate: dateOnly(r.due_date)!,
          currency: r.currency,
          balance: money(r.balance, r.currency)!,
          daysLate: r.days_late,
        })),
      };
    });
  }

  /** Dashboard money block for the current month (null without finance.read). */
  async dashboardBlock(tx: Tx, scope: BranchSet | null) {
    if (!scope) return null;
    // "This month" is each branch's own calendar month in its time zone.
    const invoiced = await tx.$queryRaw<{ currency: string; total: string }[]>`
      SELECT i.currency, sum(i.total)::text AS total FROM invoices i JOIN branches b ON b.id = i.branch_id
      WHERE i.status = 'issued'
        AND i.issue_date >= date_trunc('month', now() AT TIME ZONE b.timezone)::date
        AND i.issue_date <= (now() AT TIME ZONE b.timezone)::date
        AND ${branchSql(scope, "i.branch_id")}
      GROUP BY i.currency`;
    const received = await tx.$queryRaw<{ currency: string; total: string }[]>`
      SELECT p.currency, sum(p.amount)::text AS total FROM payments p JOIN branches b ON b.id = p.branch_id
      WHERE p.received_on >= date_trunc('month', now() AT TIME ZONE b.timezone)::date
        AND p.received_on <= (now() AT TIME ZONE b.timezone)::date
        AND ${branchSql(scope, "p.branch_id")}
      GROUP BY p.currency`;
    const owed = await this.owed(tx, scope);
    const currencies = new Set([...invoiced, ...received, ...owed].map((r) => r.currency));
    return [...currencies].sort().map((c) => ({
      currency: c,
      invoicedThisMonth: money(invoiced.find((r) => r.currency === c)?.total ?? ZERO, c)!,
      receivedThisMonth: money(received.find((r) => r.currency === c)?.total ?? ZERO, c)!,
      owedNow: money(owed.find((r) => r.currency === c)?.owed ?? ZERO, c)!,
    }));
  }

  private async owed(tx: Tx, scope: BranchSet) {
    const rows = await tx.$queryRaw<{ currency: string; owed: string }[]>`
      SELECT i.currency, sum(i.total - coalesce(p.paid, 0))::text AS owed
      FROM invoices i
      LEFT JOIN (SELECT invoice_id, sum(amount) AS paid FROM payment_allocations GROUP BY invoice_id) p ON p.invoice_id = i.id
      WHERE i.status = 'issued' AND ${branchSql(scope, "i.branch_id")}
      GROUP BY i.currency`;
    return rows.map((r) => ({ currency: r.currency, owed: D(r.owed) }));
  }

  private log(
    tx: Tx,
    access: AccessContext,
    meta: RequestMeta,
    action: string,
    id: string,
    before: unknown,
    after: unknown,
  ) {
    return this.audit.record(tx, {
      actorUserId: access.userId,
      branchId: null,
      action,
      entity: "account",
      entityId: id,
      before: before ?? undefined,
      after: after ?? undefined,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
