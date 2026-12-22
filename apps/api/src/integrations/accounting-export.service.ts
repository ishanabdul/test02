import { Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Problems } from "../common/problem.js";
import { BranchIdsQuery, IsoDate } from "../common/schemas.js";
import { PrismaService } from "../database/prisma.service.js";
import { branchSql } from "../finance/ledger.js";

export const ExportQuery = z
  .object({ from: IsoDate, to: IsoDate, branchId: BranchIdsQuery })
  .refine((q) => q.from <= q.to, { path: ["to"], message: "Must be on or after the start" })
  .refine((q) => Date.parse(q.to) - Date.parse(q.from) <= 366 * 86_400_000, {
    path: ["to"],
    message: "At most one year at a time",
  });

const HEADER = [
  "entry",
  "date",
  "branch",
  "source",
  "memo",
  "account_code",
  "account_name",
  "debit",
  "credit",
  "currency",
];

/** One CSV cell. Text that a spreadsheet would run as a formula is prefixed with an apostrophe. */
export function csvCell(v: string, text = true): string {
  const safe = text && /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/**
 * Posted journal lines as CSV for an outside accounting system (AccountingExport port, FIN/RPT).
 * Provider-neutral: any system that imports a general journal can read it.
 */
@Injectable()
export class AccountingExportService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async journals(access: AccessContext, q: z.infer<typeof ExportQuery>, meta: RequestMeta) {
    if (!access.hasAnywhere("report.export") || !access.hasAnywhere("finance.read"))
      throw Problems.forbidden();
    const scope = access.resolveBranchFilter("report.export", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.$queryRaw<
        {
          number: bigint;
          posting_date: Date;
          code: string;
          source_type: string;
          memo: string;
          acode: string;
          aname: string;
          debit: string;
          credit: string;
          currency: string;
        }[]
      >(Prisma.sql`
        SELECT e.number, e.posting_date, b.code, e.source_type, e.memo, a.code AS acode, a.name AS aname,
               l.debit::text, l.credit::text, l.currency
        FROM journal_entries e
        JOIN journal_lines l ON l.entry_id = e.id
        JOIN accounts a ON a.id = l.account_id
        JOIN branches b ON b.id = e.branch_id
        WHERE e.status = 'posted' AND e.posting_date BETWEEN ${q.from}::date AND ${q.to}::date
          AND ${branchSql(scope, "e.branch_id")}
        ORDER BY e.posting_date, e.number, a.code`);
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "finance.journals_exported",
        entity: "journal_entries",
        after: { from: q.from, to: q.to, branches: scope === "all" ? "all" : [...scope], lines: rows.length },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      const lines = rows.map((r) =>
        [
          csvCell(String(r.number), false),
          csvCell(r.posting_date.toISOString().slice(0, 10), false),
          csvCell(r.code),
          csvCell(r.source_type),
          csvCell(r.memo),
          csvCell(r.acode),
          csvCell(r.aname),
          csvCell(r.debit, false),
          csvCell(r.credit, false),
          csvCell(r.currency),
        ].join(","),
      );
      return [HEADER.join(","), ...lines].join("\r\n") + "\r\n";
    });
  }
}
