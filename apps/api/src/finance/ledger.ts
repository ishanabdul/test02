import { randomUUID } from "node:crypto";
import { type DecimalValue, MoneyDecimal, minorUnits } from "@redbelt/shared";
import type { AccessContext, BranchSet } from "../access/access-context.js";
import { Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import type { Tx } from "../database/prisma.service.js";
import { Prisma } from "../generated/prisma/client.js";

/**
 * The double-entry core (FIN-001..004). Every business document posts through `post`, inside the
 * same transaction as the document. The database refuses an unbalanced, edited or closed-period
 * journal as well (migration 20261218000100); these checks give a clear answer first.
 */

export type SystemAccount =
  | "cash"
  | "card"
  | "bank_transfer"
  | "cheque"
  | "receivable"
  | "vat_payable"
  | "customer_credit"
  | "membership_income"
  | "registration_income"
  | "other_income"
  | "refunds"
  | "salaries"
  | "salaries_payable"
  | "inventory"
  | "interbranch"
  | "sales_income"
  | "cogs"
  | "stock_writeoff";

export type PaymentMethod = "cash" | "card" | "bank_transfer" | "cheque";

export interface LedgerLine {
  accountId: string;
  debit?: DecimalValue;
  credit?: DecimalValue;
  description?: string;
}

export const D = (v: { toString(): string } | string | number) => new MoneyDecimal(v.toString());
export const ZERO = new MoneyDecimal(0);

/** Round to the currency's minor units, half-up (OD-012 default). */
export const round = (v: DecimalValue, currency: string) =>
  v.toDecimalPlaces(minorUnits(currency), MoneyDecimal.ROUND_HALF_UP);

/** A stored amount as the API's decimal string. */
export const money = (v: { toString(): string } | null | undefined, currency: string) =>
  v === null || v === undefined ? null : D(v).toFixed(minorUnits(currency));

/** Ids of the accounts the API posts to automatically, by system key. */
export async function systemAccounts(tx: Tx): Promise<Record<SystemAccount, string>> {
  const rows = await tx.account.findMany({ where: { systemKey: { not: null } } });
  const map = Object.fromEntries(rows.map((r) => [r.systemKey!, r.id])) as Record<SystemAccount, string>;
  return map;
}

export async function assertOpenPeriod(tx: Tx, date: string) {
  const p = await tx.accountingPeriod.findFirst({
    where: { startsOn: { lte: toDate(date) }, endsOn: { gte: toDate(date) } },
  });
  if (p?.status === "closed")
    throw Problems.conflict(
      "PERIOD_CLOSED",
      `The books for ${date.slice(0, 7)} are closed`,
      "Choose a date in an open month, or ask the accountant to reopen it.",
    );
  // A month not used yet opens by itself, but never one before a closed month (the database agrees).
  if (!p) {
    const later = await tx.accountingPeriod.findFirst({
      where: { status: "closed", startsOn: { gt: toDate(date) } },
      orderBy: { startsOn: "asc" },
    });
    if (later)
      throw Problems.conflict(
        "PERIOD_CLOSED",
        `The books are closed up to ${dateOnly(later.endsOn)!.slice(0, 7)}`,
        "Choose a date after the last closed month, or ask the accountant to reopen it.",
      );
  }
}

/**
 * Create and post a balanced journal. Lines with a zero amount are left out. Returns the entry id.
 */
export async function post(
  tx: Tx,
  access: AccessContext,
  j: {
    branchId: string;
    date: string;
    currency: string;
    sourceType: string;
    sourceId: string;
    memo: string;
    lines: LedgerLine[];
    reversesId?: string;
  },
): Promise<string> {
  await assertOpenPeriod(tx, j.date);
  const lines = j.lines.filter((l) => !(l.debit ?? ZERO).isZero() || !(l.credit ?? ZERO).isZero());
  // Each line is a debit or a credit, never negative (the database checks this too).
  if (
    lines.some(
      (l) =>
        (l.debit ?? ZERO).isNeg() ||
        (l.credit ?? ZERO).isNeg() ||
        (!(l.debit ?? ZERO).isZero() && !(l.credit ?? ZERO).isZero()),
    )
  )
    throw new Error(`Journal line with a negative amount or both sides for ${j.sourceType}`);
  const dr = lines.reduce((a, l) => a.plus(l.debit ?? ZERO), ZERO);
  const cr = lines.reduce((a, l) => a.plus(l.credit ?? ZERO), ZERO);
  if (!dr.equals(cr) || lines.length < 2) throw new Error(`Unbalanced journal for ${j.sourceType}`);
  const id = randomUUID();
  await tx.journalEntry.create({
    data: {
      id,
      branchId: j.branchId,
      postingDate: toDate(j.date),
      sourceType: j.sourceType,
      sourceId: j.sourceId,
      reversesId: j.reversesId ?? null,
      memo: j.memo,
    },
  });
  await tx.journalLine.createMany({
    data: lines.map((l) => ({
      entryId: id,
      accountId: l.accountId,
      branchId: j.branchId,
      debit: (l.debit ?? ZERO).toFixed(),
      credit: (l.credit ?? ZERO).toFixed(),
      currency: j.currency,
      description: l.description ?? null,
    })),
  });
  await tx.journalEntry.update({
    where: { id },
    data: { status: "posted", postedBy: access.userId, postedAt: new Date() },
  });
  return id;
}

/** Post the mirror image of a journal on `date` and mark the original reversed (FIN-004). */
export async function reverse(
  tx: Tx,
  access: AccessContext,
  entryId: string,
  date: string,
  sourceType: string,
  memo: string,
) {
  const e = await tx.journalEntry.findUniqueOrThrow({ where: { id: entryId }, include: { lines: true } });
  // Also enforced by the unique reverses_id: an entry is reversed at most once.
  if (e.status !== "posted")
    throw Problems.conflict("NOT_POSTED", `This journal entry is ${e.status}, not posted`);
  const id = await post(tx, access, {
    branchId: e.branchId,
    date,
    currency: e.lines[0]!.currency,
    sourceType,
    sourceId: e.sourceId!,
    memo,
    reversesId: e.id,
    lines: e.lines.map((l) => ({
      accountId: l.accountId,
      debit: D(l.credit),
      credit: D(l.debit),
      description: l.description ?? undefined,
    })),
  });
  await tx.journalEntry.update({ where: { id: e.id }, data: { status: "reversed" } });
  return id;
}

/** Next gap-free number for a branch document: INV-<branch code>-<year>-00001 (BR-FIN-14). */
export async function nextNumber(
  tx: Tx,
  branchId: string,
  kind: "invoice" | "receipt" | "refund" | "expense",
  date: string,
) {
  const year = Number(date.slice(0, 4));
  const rows = await tx.$queryRaw<
    { n: number }[]
  >`SELECT next_document_no(${branchId}::uuid, ${kind}, ${year}::int) AS n`;
  const n = rows[0]!.n;
  const b = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { code: true } });
  const prefix = { invoice: "INV", receipt: "RCT", refund: "RFD", expense: "EXP" }[kind];
  return `${prefix}-${b.code}-${year}-${String(n).padStart(5, "0")}`;
}

export const iso = (d: Date) => dateOnly(d)!;

/** SQL filter on a `branch_id` column for a resolved scope ("all" = no filter). */
export const branchSql = (scope: BranchSet, column: string) =>
  scope === "all" ? Prisma.sql`TRUE` : Prisma.sql`${Prisma.raw(column)} = ANY(${[...scope]}::uuid[])`;
