import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { type DecimalValue, minorUnits } from "@redbelt/shared";
import type { z } from "zod";
import { type AccessContext, branchWhere } from "../access/access-context.js";
import type { Permission } from "@redbelt/shared";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { ProblemError, Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import type { Invoice, InvoiceLine, Payment, PaymentAllocation, Refund } from "../generated/prisma/client.js";
import { Prisma } from "../generated/prisma/client.js";
import {
  checkPlaces,
  type DecideRefundBody,
  type ExpenseBody,
  type InvoiceItemsBody,
  type InvoiceMembershipBody,
  type ListQuery,
  type PaymentBody,
  type RefundBody,
} from "./finance.schemas.js";
import {
  D,
  iso,
  money,
  nextNumber,
  type PaymentMethod,
  post,
  reverse,
  round,
  systemAccounts,
  ZERO,
  branchSql,
} from "./ledger.js";

export type RawLine = {
  kind: "membership" | "registration" | "other" | "product";
  description: string;
  quantity: number;
  unitPrice: string;
  discount: string;
  accountId: string;
};

const plusDays = (isoDate: string, n: number) => {
  const d = toDate(isoDate);
  d.setUTCDate(d.getUTCDate() + n);
  return dateOnly(d)!;
};

export const invoiceState = (
  inv: Pick<Invoice, "status" | "dueDate">,
  balance: DecimalValue,
  paid: DecimalValue,
  today: string,
) => {
  if (inv.status === "void") return "void";
  if (balance.lte(0)) return "paid";
  if (dateOnly(inv.dueDate)! < today) return "overdue";
  return paid.gt(0) ? "part_paid" : "unpaid";
};

/**
 * Invoices, payments (receipts), customer credit, refunds and expenses (FIN-005..010). Each document
 * posts its journal in the same transaction. Rules Red Belt has not confirmed are settings (OD-043).
 * Per-student money changes are serialised by locking the student row.
 */
@Injectable()
export class BillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- invoices -------------------------------------------------------------------------------------

  async invoiceMembership(
    access: AccessContext,
    membershipId: string,
    body: z.infer<typeof InvoiceMembershipBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const m = await tx.membership.findUnique({ where: { id: membershipId } });
      if (!m || !(access.can("finance.read", m.branchId) || access.can("invoice.write", m.branchId)))
        throw Problems.notFound("Membership");
      access.requireAt("invoice.write", m.branchId);
      await this.lockStudent(tx, m.studentId);
      if (m.status === "cancelled")
        throw Problems.conflict("MEMBERSHIP_CANCELLED", "A cancelled membership cannot be invoiced");
      const existing = await tx.invoice.findFirst({ where: { membershipId, status: { not: "void" } } });
      if (existing)
        throw Problems.conflict(
          "ALREADY_INVOICED",
          `This membership is already on invoice ${existing.number}`,
        );
      // Payments are taken at the student's home branch in its currency, so an invoice anywhere else
      // could never be paid. Refuse it rather than leave it open for good (OD-043).
      const student = await tx.student.findUniqueOrThrow({
        where: { id: m.studentId },
        select: { registeredBranch: { select: { id: true, currency: true } } },
      });
      if (m.branchId !== student.registeredBranch.id || m.currency !== student.registeredBranch.currency)
        throw Problems.conflict(
          "NOT_HOME_BRANCH",
          "Only memberships at the student's home branch, in its currency, can be invoiced for now",
        );
      const acc = await systemAccounts(tx);
      if (D(body.discount).gt(D(m.price)))
        throw Problems.validation([{ path: "discount", message: "Must not be more than the price" }]);
      if (!checkPlaces(body.discount, m.currency))
        throw Problems.validation([
          { path: "discount", message: `At most ${minorUnits(m.currency)} decimal places` },
        ]);
      const lines: RawLine[] = [
        {
          kind: "membership",
          description: `${m.planName}, ${dateOnly(m.startDate)} to ${dateOnly(m.endDate)}`,
          quantity: 1,
          unitPrice: D(m.price).toFixed(),
          discount: body.discount,
          accountId: acc.membership_income,
        },
      ];
      if (D(m.registrationFee).gt(0))
        lines.push({
          kind: "registration",
          description: "Registration fee",
          quantity: 1,
          unitPrice: D(m.registrationFee).toFixed(),
          discount: "0",
          accountId: acc.registration_income,
        });
      const inv = await this.issue(tx, access, {
        branchId: m.branchId,
        studentId: m.studentId,
        membershipId: m.id,
        currency: m.currency,
        lines,
        discountReason: body.discountReason,
        note: body.note,
      });
      await this.log(tx, access, meta, "invoice.issued", "invoice", inv.id, null, inv, m.branchId);
      return inv;
    });
  }

  async invoiceItems(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof InvoiceItemsBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.student(tx, access, studentId, "invoice.write");
      const branch = await tx.branch.findUniqueOrThrow({ where: { id: s.registeredBranchId } });
      const acc = await systemAccounts(tx);
      const lines: RawLine[] = [];
      for (const [i, l] of body.lines.entries()) {
        for (const key of ["unitPrice", "discount"] as const)
          if (!checkPlaces(l[key], branch.currency))
            throw Problems.validation([
              { path: `lines.${i}.${key}`, message: `At most ${minorUnits(branch.currency)} decimal places` },
            ]);
        if (D(l.discount).gt(D(l.unitPrice).times(l.quantity)))
          throw Problems.validation([
            { path: `lines.${i}.discount`, message: "Must not be more than the line" },
          ]);
        let accountId = acc.other_income;
        if (l.accountId) {
          const a = await tx.account.findUnique({ where: { id: l.accountId } });
          if (!a || a.type !== "income" || !a.isActive || a.systemKey === "refunds")
            throw Problems.validation([
              { path: `lines.${i}.accountId`, message: "Choose an active income account" },
            ]);
          accountId = a.id;
        }
        lines.push({ kind: "other", ...l, accountId });
      }
      const inv = await this.issue(tx, access, {
        branchId: s.registeredBranchId,
        studentId,
        membershipId: null,
        currency: branch.currency,
        lines,
        discountReason: body.discountReason,
        note: body.note,
      });
      await this.log(tx, access, meta, "invoice.issued", "invoice", inv.id, null, inv, s.registeredBranchId);
      return inv;
    });
  }

  /**
   * Compute VAT and totals, check the discount limit, post Dr receivable / Cr income and VAT.
   * Also used inside other modules' transactions (stock sales).
   */
  async issue(
    tx: Tx,
    access: AccessContext,
    d: {
      branchId: string;
      studentId: string;
      membershipId: string | null;
      currency: string;
      lines: RawLine[];
      discountReason?: string;
      note?: string;
    },
  ) {
    const settings = await tx.financeSettings.findUniqueOrThrow({ where: { id: 1 } });
    const vat = settings.vatRegistered;
    const rate = vat ? D(settings.vatRate) : ZERO;
    const computed = d.lines.map((l, i) => {
      const gross = D(l.unitPrice).times(l.quantity);
      const discount = D(l.discount);
      if (discount.gt(0) && !gross.isZero()) {
        const pct = discount.div(gross).times(100);
        if (pct.gt(D(settings.maxDiscountPercent)) && !access.can("fee.manage", d.branchId))
          throw new ProblemError(
            403,
            "DISCOUNT_LIMIT",
            `Discounts above ${D(settings.maxDiscountPercent).toFixed()}% need a manager`,
            "Ask someone who manages fees to issue this invoice, or lower the discount.",
          );
      }
      const after = gross.minus(discount);
      let net = after;
      let tax = ZERO;
      if (vat && rate.gt(0)) {
        if (settings.pricesIncludeVat) {
          tax = round(after.times(rate).div(rate.plus(100)), d.currency);
          net = after.minus(tax);
        } else {
          tax = round(after.times(rate).div(100), d.currency);
        }
      }
      return { ...l, position: i + 1, discountD: discount, net, tax, total: net.plus(tax) };
    });
    const discountTotal = computed.reduce((a, l) => a.plus(l.discountD), ZERO);
    if (discountTotal.gt(0) && !d.discountReason)
      throw Problems.validation([{ path: "discountReason", message: "Give a reason for the discount" }]);
    const subtotal = computed.reduce((a, l) => a.plus(l.net), ZERO);
    const taxTotal = computed.reduce((a, l) => a.plus(l.tax), ZERO);
    const total = subtotal.plus(taxTotal);
    if (!total.gt(0))
      throw new ProblemError(
        422,
        "NOTHING_TO_INVOICE",
        "This invoice would be for nothing",
        "The total after discounts is zero, so there is nothing to invoice.",
      );
    const today = await branchToday(tx, d.branchId);
    const id = randomUUID();
    const number = await nextNumber(tx, d.branchId, "invoice", today);
    const acc = await systemAccounts(tx);
    const byAccount = new Map<string, DecimalValue>();
    for (const l of computed) byAccount.set(l.accountId, (byAccount.get(l.accountId) ?? ZERO).plus(l.net));
    const journalId = await post(tx, access, {
      branchId: d.branchId,
      date: today,
      currency: d.currency,
      sourceType: "invoice",
      sourceId: id,
      memo: `Invoice ${number}`,
      lines: [
        { accountId: acc.receivable, debit: total },
        ...[...byAccount].map(([accountId, v]) => ({ accountId, credit: v })),
        { accountId: acc.vat_payable, credit: taxTotal },
      ],
    });
    await tx.invoice.create({
      data: {
        id,
        branchId: d.branchId,
        number,
        studentId: d.studentId,
        membershipId: d.membershipId,
        issueDate: toDate(today),
        dueDate: toDate(plusDays(today, settings.invoiceDueDays)),
        currency: d.currency,
        subtotal: subtotal.toFixed(),
        discountTotal: discountTotal.toFixed(),
        taxTotal: taxTotal.toFixed(),
        total: total.toFixed(),
        isTaxInvoice: vat,
        taxRegistrationNo: vat ? settings.taxRegistrationNo : null,
        discountReason: discountTotal.gt(0) ? d.discountReason! : null,
        note: d.note ?? null,
        journalEntryId: journalId,
        createdBy: access.userId,
      },
    });
    await tx.invoiceLine.createMany({
      data: computed.map((l) => ({
        invoiceId: id,
        branchId: d.branchId,
        position: l.position,
        kind: l.kind,
        description: l.description,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        discount: l.discountD.toFixed(),
        netAmount: l.net.toFixed(),
        taxRate: rate.toFixed(),
        taxAmount: l.tax.toFixed(),
        total: l.total.toFixed(),
        accountId: l.accountId,
      })),
    });
    return this.invoiceDto(tx, id);
  }

  async getInvoice(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id } });
      if (!inv || !access.can("finance.read", inv.branchId)) throw Problems.notFound("Invoice");
      return this.invoiceDto(tx, id);
    });
  }

  async voidInvoice(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id } });
      if (!inv || !(access.can("finance.read", inv.branchId) || access.can("invoice.write", inv.branchId)))
        throw Problems.notFound("Invoice");
      access.requireAt("invoice.write", inv.branchId);
      await this.lockStudent(tx, inv.studentId);
      await lockVersion(tx, "invoices", id, version, "Invoice");
      if (inv.status === "void") throw Problems.conflict("ALREADY_VOID", "This invoice is already void");
      if ((await tx.paymentAllocation.count({ where: { invoiceId: id } })) > 0)
        throw Problems.conflict(
          "INVOICE_HAS_PAYMENTS",
          "This invoice has payments",
          "A paid invoice cannot be voided. Refund the payment instead.",
        );
      const before = await this.invoiceDto(tx, id);
      const today = await branchToday(tx, inv.branchId);
      const voidJournal = await reverse(
        tx,
        access,
        inv.journalEntryId!,
        today,
        "invoice_void",
        `Void ${inv.number}`,
      );
      await tx.invoice.update({
        where: { id },
        data: {
          status: "void",
          voidReason: reason,
          voidedAt: new Date(),
          voidedBy: access.userId,
          voidJournalEntryId: voidJournal,
          version: { increment: 1 },
        },
      });
      const after = await this.invoiceDto(tx, id);
      await this.log(tx, access, meta, "invoice.voided", "invoice", id, before, after, inv.branchId, reason);
      return after;
    });
  }

  /** Use the student's unapplied payments (customer credit) on this invoice, oldest first. */
  async applyCredit(access: AccessContext, invoiceId: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
      if (!inv || !(access.can("finance.read", inv.branchId) || access.can("payment.write", inv.branchId)))
        throw Problems.notFound("Invoice");
      access.requireAt("payment.write", inv.branchId);
      await this.lockStudent(tx, inv.studentId);
      if (inv.status === "void") throw Problems.conflict("INVOICE_VOID", "This invoice is void");
      let balance = await this.balance(tx, inv);
      if (balance.lte(0)) throw Problems.conflict("INVOICE_PAID", "This invoice is already paid");
      const credits = await this.credits(tx, inv.studentId, inv.branchId, inv.currency);
      const use: { paymentId: string; amount: DecimalValue }[] = [];
      for (const c of credits) {
        if (balance.lte(0)) break;
        const a = c.credit.lt(balance) ? c.credit : balance;
        if (a.gt(0)) {
          use.push({ paymentId: c.id, amount: a });
          balance = balance.minus(a);
        }
      }
      if (!use.length) throw Problems.conflict("NO_CREDIT", "This student has no credit to use");
      const total = use.reduce((s, u) => s.plus(u.amount), ZERO);
      const today = await branchToday(tx, inv.branchId);
      const acc = await systemAccounts(tx);
      const journalId = await post(tx, access, {
        branchId: inv.branchId,
        date: today,
        currency: inv.currency,
        sourceType: "credit_applied",
        sourceId: inv.id,
        memo: `Credit used on ${inv.number}`,
        lines: [
          { accountId: acc.customer_credit, debit: total },
          { accountId: acc.receivable, credit: total },
        ],
      });
      await tx.paymentAllocation.createMany({
        data: use.map((u) => ({
          paymentId: u.paymentId,
          invoiceId: inv.id,
          branchId: inv.branchId,
          amount: u.amount.toFixed(),
          allocatedOn: toDate(today),
          journalEntryId: journalId,
          createdBy: access.userId,
        })),
      });
      const after = await this.invoiceDto(tx, inv.id);
      await this.log(
        tx,
        access,
        meta,
        "invoice.credit_applied",
        "invoice",
        inv.id,
        null,
        {
          amount: money(total, inv.currency),
        },
        inv.branchId,
      );
      return after;
    });
  }

  // ---- payments -------------------------------------------------------------------------------------

  async recordPayment(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof PaymentBody>,
    idempotencyKey: string,
    meta: RequestMeta,
  ): Promise<{ created: boolean; payment: Awaited<ReturnType<BillingService["paymentDto"]>> }> {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.student(tx, access, studentId, "payment.write");
      const branchId = s.registeredBranchId;
      await this.lockStudent(tx, studentId);
      // A repeated request (same key) returns the first result instead of charging twice (BR-FIN-06).
      const seen = await tx.payment.findUnique({ where: { idempotencyKey } });
      if (seen) {
        if (seen.studentId !== studentId || !D(seen.amount).equals(D(body.amount)))
          throw Problems.conflict(
            "IDEMPOTENCY_CONFLICT",
            "This request key was already used for another payment",
          );
        return { created: false, payment: await this.paymentDto(tx, seen.id) };
      }
      const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId } });
      const currency = branch.currency;
      if (!checkPlaces(body.amount, currency))
        throw Problems.validation([
          { path: "amount", message: `At most ${minorUnits(currency)} decimal places` },
        ]);
      const today = await branchToday(tx, branchId);
      const receivedOn = body.receivedOn ?? today;
      if (receivedOn > today)
        throw Problems.validation([{ path: "receivedOn", message: "Must not be in the future" }]);

      const open = await tx.invoice.findMany({
        where: { studentId, branchId, currency, status: "issued" },
        include: { allocations: { select: { amount: true } } },
        orderBy: [{ dueDate: "asc" }, { issueDate: "asc" }, { number: "asc" }],
      });
      const balanceOf = (inv: (typeof open)[number]) =>
        D(inv.total).minus(inv.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO));
      // Only invoices issued on or before the payment date can be paid by it, so the books never show
      // money received against an invoice that did not exist yet. The rest becomes credit.
      const receivedDate = toDate(receivedOn);
      let order = open.filter((i) => balanceOf(i).gt(0) && i.issueDate <= receivedDate);
      if (body.invoiceIds?.length) {
        const ids = [...new Set(body.invoiceIds)];
        if (ids.length !== body.invoiceIds.length)
          throw Problems.validation([{ path: "invoiceIds", message: "Each invoice may appear only once" }]);
        const chosen = ids.map((id) => order.find((i) => i.id === id));
        if (chosen.some((c) => !c))
          throw Problems.validation([
            {
              path: "invoiceIds",
              message: "Choose unpaid invoices of this student issued on or before the payment date",
            },
          ]);
        order = chosen as typeof order;
      }
      let left = D(body.amount);
      const allocations: { invoiceId: string; amount: DecimalValue }[] = [];
      for (const inv of order) {
        if (left.lte(0)) break;
        const b = balanceOf(inv);
        const a = b.lt(left) ? b : left;
        allocations.push({ invoiceId: inv.id, amount: a });
        left = left.minus(a);
      }
      const applied = D(body.amount).minus(left);
      const id = randomUUID();
      const receiptNo = await nextNumber(tx, branchId, "receipt", receivedOn);
      const acc = await systemAccounts(tx);
      const journalId = await post(tx, access, {
        branchId,
        date: receivedOn,
        currency,
        sourceType: "payment",
        sourceId: id,
        memo: `Receipt ${receiptNo}`,
        lines: [
          { accountId: acc[body.method as PaymentMethod], debit: D(body.amount) },
          { accountId: acc.receivable, credit: applied },
          { accountId: acc.customer_credit, credit: left },
        ],
      });
      await tx.payment.create({
        data: {
          id,
          branchId,
          receiptNo,
          studentId,
          receivedOn: toDate(receivedOn),
          amount: body.amount,
          currency,
          method: body.method,
          reference: body.reference ?? null,
          note: body.note ?? null,
          idempotencyKey,
          journalEntryId: journalId,
          createdBy: access.userId,
        },
      });
      if (allocations.length)
        await tx.paymentAllocation.createMany({
          data: allocations.map((a) => ({
            paymentId: id,
            invoiceId: a.invoiceId,
            branchId,
            amount: a.amount.toFixed(),
            allocatedOn: toDate(receivedOn),
            journalEntryId: journalId,
            createdBy: access.userId,
          })),
        });
      const dto = await this.paymentDto(tx, id);
      await this.log(tx, access, meta, "payment.recorded", "payment", id, null, dto, branchId);
      return { created: true, payment: dto };
    });
  }

  async getPayment(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      const p = await tx.payment.findUnique({ where: { id } });
      if (!p || !access.can("finance.read", p.branchId)) throw Problems.notFound("Payment");
      return this.paymentDto(tx, id);
    });
  }

  // ---- refunds --------------------------------------------------------------------------------------

  async requestRefund(
    access: AccessContext,
    paymentId: string,
    body: z.infer<typeof RefundBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const p = await tx.payment.findUnique({ where: { id: paymentId } });
      if (!p || !(access.can("finance.read", p.branchId) || access.can("refund.request", p.branchId)))
        throw Problems.notFound("Payment");
      access.requireAt("refund.request", p.branchId);
      await this.lockStudent(tx, p.studentId);
      if (!checkPlaces(body.amount, p.currency))
        throw Problems.validation([
          { path: "amount", message: `At most ${minorUnits(p.currency)} decimal places` },
        ]);
      const taken = await tx.refund.findMany({
        where: { paymentId, status: { not: "rejected" } },
        select: { amount: true },
      });
      const refundable = D(p.amount).minus(taken.reduce((a, r) => a.plus(D(r.amount)), ZERO));
      if (D(body.amount).gt(refundable))
        throw Problems.business(
          "REFUND_TOO_LARGE",
          `At most ${money(refundable, p.currency)} ${p.currency} can be refunded from this payment`,
        );
      const today = await branchToday(tx, p.branchId);
      const r = await tx.refund.create({
        data: {
          branchId: p.branchId,
          refundNo: await nextNumber(tx, p.branchId, "refund", today),
          paymentId,
          studentId: p.studentId,
          amount: body.amount,
          currency: p.currency,
          method: body.method,
          reason: body.reason,
          requestedBy: access.userId,
        },
      });
      const dto = await this.refundDto(tx, r);
      await this.log(
        tx,
        access,
        meta,
        "refund.requested",
        "refund",
        r.id,
        null,
        dto,
        p.branchId,
        body.reason,
      );
      return dto;
    });
  }

  /** Approve (pays out and posts) or reject a refund. The requester can never decide their own (BR-FIN-07). */
  async decideRefund(
    access: AccessContext,
    id: string,
    body: z.infer<typeof DecideRefundBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const r0 = await tx.refund.findUnique({ where: { id } });
      if (!r0 || !(access.can("finance.read", r0.branchId) || access.can("refund.approve", r0.branchId)))
        throw Problems.notFound("Refund");
      access.requireAt("refund.approve", r0.branchId);
      await this.lockStudent(tx, r0.studentId);
      const r = await tx.refund.findUniqueOrThrow({ where: { id } });
      if (r.status !== "requested")
        throw Problems.conflict("ALREADY_DECIDED", "This refund is already decided");
      if (r.requestedBy === access.userId)
        throw new ProblemError(403, "SAME_PERSON", "Someone else must approve a refund you requested");
      const before = await this.refundDto(tx, r);
      if (!body.approve) {
        const after = await tx.refund.update({
          where: { id },
          data: {
            status: "rejected",
            decidedBy: access.userId,
            decidedAt: new Date(),
            decisionNote: body.note ?? null,
            version: { increment: 1 },
          },
        });
        const dto = await this.refundDto(tx, after);
        await this.log(
          tx,
          access,
          meta,
          "refund.rejected",
          "refund",
          id,
          before,
          dto,
          r.branchId,
          body.note ?? null,
        );
        return dto;
      }
      const p = await tx.payment.findUniqueOrThrow({ where: { id: r.paymentId } });
      // Take it from the payment's unused credit first; the rest reduces income (Refunds account).
      const credit =
        (await this.credits(tx, p.studentId, p.branchId, p.currency, id)).find((c) => c.id === p.id)
          ?.credit ?? ZERO;
      const amount = D(r.amount);
      const fromCredit = credit.gt(0) ? (credit.lt(amount) ? credit : amount) : ZERO;
      const fromPaid = amount.minus(fromCredit);
      // Money given back for invoices that carried VAT also gives back that VAT: split the paid part
      // by the VAT share of the invoices this payment paid (weighted by the amounts allocated).
      const allocs = await tx.paymentAllocation.findMany({
        where: { paymentId: p.id },
        select: { amount: true, invoice: { select: { total: true, taxTotal: true } } },
      });
      const allocated = allocs.reduce((a, x) => a.plus(D(x.amount)), ZERO);
      const taxed = allocs.reduce(
        (a, x) =>
          D(x.invoice.total).gt(0)
            ? a.plus(D(x.amount).times(D(x.invoice.taxTotal)).div(D(x.invoice.total)))
            : a,
        ZERO,
      );
      const vatBack = allocated.gt(0) ? round(fromPaid.times(taxed).div(allocated), r.currency) : ZERO;
      const today = await branchToday(tx, r.branchId);
      const acc = await systemAccounts(tx);
      const journalId = await post(tx, access, {
        branchId: r.branchId,
        date: today,
        currency: r.currency,
        sourceType: "refund",
        sourceId: r.id,
        memo: `Refund ${r.refundNo}`,
        lines: [
          { accountId: acc.customer_credit, debit: fromCredit },
          { accountId: acc.refunds, debit: fromPaid.minus(vatBack) },
          { accountId: acc.vat_payable, debit: vatBack },
          { accountId: acc[r.method as PaymentMethod], credit: amount },
        ],
      });
      const after = await tx.refund.update({
        where: { id },
        data: {
          status: "approved",
          fromCredit: fromCredit.toFixed(),
          fromPaid: fromPaid.toFixed(),
          decidedBy: access.userId,
          decidedAt: new Date(),
          decisionNote: body.note ?? null,
          paidOn: toDate(today),
          journalEntryId: journalId,
          version: { increment: 1 },
        },
      });
      const dto = await this.refundDto(tx, after);
      await this.log(
        tx,
        access,
        meta,
        "refund.approved",
        "refund",
        id,
        before,
        dto,
        r.branchId,
        body.note ?? null,
      );
      return dto;
    });
  }

  async listRefunds(access: AccessContext, q: z.infer<typeof ListQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.refund.findMany({
        where: {
          ...(branchWhere(scope) as Prisma.RefundWhereInput),
          ...(q.status ? { status: q.status } : {}),
        },
        orderBy: { requestedAt: "desc" },
        take: 200,
      });
      return { data: await Promise.all(rows.map((r) => this.refundDto(tx, r))) };
    });
  }

  // ---- expenses -------------------------------------------------------------------------------------

  async recordExpense(access: AccessContext, body: z.infer<typeof ExpenseBody>, meta: RequestMeta) {
    if (!access.can("expense.write", body.branchId))
      throw access.can("finance.read", body.branchId) ? Problems.forbidden() : Problems.notFound("Branch");
    return this.prisma.scoped(access, async (tx) => {
      const branch = await tx.branch.findUnique({ where: { id: body.branchId } });
      if (!branch) throw Problems.notFound("Branch");
      if (!checkPlaces(body.amount, branch.currency))
        throw Problems.validation([
          { path: "amount", message: `At most ${minorUnits(branch.currency)} decimal places` },
        ]);
      const today = await branchToday(tx, branch.id);
      if (body.spentOn > today)
        throw Problems.validation([{ path: "spentOn", message: "Must not be in the future" }]);
      const a = await tx.account.findUnique({ where: { id: body.accountId } });
      if (!a || a.type !== "expense" || !a.isActive)
        throw Problems.validation([{ path: "accountId", message: "Choose an active expense account" }]);
      const id = randomUUID();
      const expenseNo = await nextNumber(tx, branch.id, "expense", body.spentOn);
      const acc = await systemAccounts(tx);
      const journalId = await post(tx, access, {
        branchId: branch.id,
        date: body.spentOn,
        currency: branch.currency,
        sourceType: "expense",
        sourceId: id,
        memo: `Expense ${expenseNo}: ${body.description}`,
        lines: [
          { accountId: a.id, debit: D(body.amount) },
          { accountId: acc[body.method as PaymentMethod], credit: D(body.amount) },
        ],
      });
      const e = await tx.expense.create({
        data: {
          id,
          branchId: branch.id,
          expenseNo,
          spentOn: toDate(body.spentOn),
          accountId: a.id,
          amount: body.amount,
          currency: branch.currency,
          method: body.method,
          supplier: body.supplier ?? null,
          description: body.description,
          journalEntryId: journalId,
          createdBy: access.userId,
        },
        include: { account: { select: { code: true, name: true } } },
      });
      const dto = expenseDto(e);
      await this.log(tx, access, meta, "expense.recorded", "expense", id, null, dto, branch.id);
      return dto;
    });
  }

  async voidExpense(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const e = await tx.expense.findUnique({ where: { id } });
      if (!e || !(access.can("finance.read", e.branchId) || access.can("expense.write", e.branchId)))
        throw Problems.notFound("Expense");
      access.requireAt("expense.write", e.branchId);
      await lockVersion(tx, "expenses", id, version, "Expense");
      if (e.status === "void") throw Problems.conflict("ALREADY_VOID", "This expense is already void");
      const today = await branchToday(tx, e.branchId);
      const voidJournal = await reverse(
        tx,
        access,
        e.journalEntryId!,
        today,
        "expense_void",
        `Void ${e.expenseNo}`,
      );
      const after = await tx.expense.update({
        where: { id },
        data: {
          status: "void",
          voidReason: reason,
          voidedAt: new Date(),
          voidedBy: access.userId,
          voidJournalEntryId: voidJournal,
          version: { increment: 1 },
        },
        include: { account: { select: { code: true, name: true } } },
      });
      const dto = expenseDto(after);
      await this.log(tx, access, meta, "expense.voided", "expense", id, null, dto, e.branchId, reason);
      return dto;
    });
  }

  async listExpenses(access: AccessContext, q: z.infer<typeof ListQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.expense.findMany({
        where: {
          ...(branchWhere(scope) as Prisma.ExpenseWhereInput),
          ...dateRange("spentOn", q),
          ...(q.status ? { status: q.status } : {}),
        },
        include: { account: { select: { code: true, name: true } } },
        orderBy: [{ spentOn: "desc" }, { expenseNo: "desc" }],
        take: 200,
      });
      return { data: rows.map(expenseDto) };
    });
  }

  // ---- lists and the student's account --------------------------------------------------------------

  async listInvoices(access: AccessContext, q: z.infer<typeof ListQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      // A state filter (open, overdue, paid…) depends on what has been paid, so pick the matching
      // invoices in SQL before the row limit; otherwise older unpaid invoices would drop off the list.
      let ids: string[] | null = null;
      if (q.status && q.status !== "void") {
        const paidOnly = q.status === "paid";
        const found = await tx.$queryRaw<{ id: string }[]>`
          SELECT i.id FROM invoices i
          LEFT JOIN (SELECT invoice_id, sum(amount) AS paid FROM payment_allocations GROUP BY invoice_id) p
            ON p.invoice_id = i.id
          WHERE i.status = 'issued' AND ${branchSql(scope, "i.branch_id")}
            AND (${q.from ?? null}::date IS NULL OR i.issue_date >= ${q.from ?? null}::date)
            AND (${q.to ?? null}::date IS NULL OR i.issue_date <= ${q.to ?? null}::date)
            AND ${paidOnly ? Prisma.sql`i.total - coalesce(p.paid, 0) <= 0` : Prisma.sql`i.total - coalesce(p.paid, 0) > 0`}
          ORDER BY ${paidOnly ? Prisma.sql`i.issue_date DESC` : Prisma.sql`i.due_date ASC`}, i.number
          LIMIT 500`;
        ids = found.map((r) => r.id);
      }
      const rows = await tx.invoice.findMany({
        where: {
          ...(branchWhere(scope) as Prisma.InvoiceWhereInput),
          ...dateRange("issueDate", q),
          ...(q.status === "void" ? { status: "void" } : q.status ? { status: "issued" } : {}),
          ...(ids ? { id: { in: ids } } : {}),
        },
        include: {
          allocations: { select: { amount: true } },
          student: { select: { firstName: true, lastName: true, studentNo: true } },
        },
        orderBy: [{ issueDate: "desc" }, { number: "desc" }],
        take: ids ? 500 : 200,
      });
      const today = new Map<string, string>();
      for (const b of new Set(rows.map((r) => r.branchId))) today.set(b, await branchToday(tx, b));
      const data = rows.map((inv) => {
        const paid = inv.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO);
        const balance = inv.status === "void" ? ZERO : D(inv.total).minus(paid);
        return {
          ...invoiceHead(inv),
          studentName: `${inv.student.firstName} ${inv.student.lastName}`,
          studentNo: inv.student.studentNo,
          paid: money(paid, inv.currency)!,
          balance: money(balance, inv.currency)!,
          state: invoiceState(inv, balance, paid, today.get(inv.branchId)!),
        };
      });
      const wanted = q.status && q.status !== "void" ? q.status : null;
      return {
        data: wanted
          ? data.filter((d) =>
              wanted === "open" ? ["unpaid", "part_paid", "overdue"].includes(d.state) : d.state === wanted,
            )
          : data,
      };
    });
  }

  async listPayments(access: AccessContext, q: z.infer<typeof ListQuery>) {
    const scope = access.resolveBranchFilter("finance.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.payment.findMany({
        where: { ...(branchWhere(scope) as Prisma.PaymentWhereInput), ...dateRange("receivedOn", q) },
        include: { student: { select: { firstName: true, lastName: true, studentNo: true } } },
        orderBy: [{ receivedOn: "desc" }, { receiptNo: "desc" }],
        take: 200,
      });
      return {
        data: rows.map((p) => ({
          ...paymentHead(p),
          studentName: `${p.student.firstName} ${p.student.lastName}`,
          studentNo: p.student.studentNo,
        })),
      };
    });
  }

  async studentAccount(access: AccessContext, studentId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await this.student(tx, access, studentId, "finance.read");
      const today = await branchToday(tx, s.registeredBranchId);
      const invoices = await tx.invoice.findMany({
        where: { studentId },
        include: { allocations: { select: { amount: true } } },
        orderBy: [{ issueDate: "desc" }, { number: "desc" }],
      });
      const payments = await tx.payment.findMany({
        where: { studentId },
        orderBy: [{ receivedOn: "desc" }, { receiptNo: "desc" }],
      });
      const refunds = await tx.refund.findMany({ where: { studentId }, orderBy: { requestedAt: "desc" } });
      const credits = await this.credits(tx, studentId, s.registeredBranchId, null);
      const byCurrency = new Map<string, { owed: DecimalValue; credit: DecimalValue }>();
      const add = (c: string, k: "owed" | "credit", v: DecimalValue) => {
        const e = byCurrency.get(c) ?? { owed: ZERO, credit: ZERO };
        e[k] = e[k].plus(v);
        byCurrency.set(c, e);
      };
      const invoiceRows = invoices.map((inv) => {
        const paid = inv.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO);
        const balance = inv.status === "void" ? ZERO : D(inv.total).minus(paid);
        if (balance.gt(0)) add(inv.currency, "owed", balance);
        return {
          ...invoiceHead(inv),
          paid: money(paid, inv.currency)!,
          balance: money(balance, inv.currency)!,
          state: invoiceState(inv, balance, paid, today),
        };
      });
      for (const c of credits) add(c.currency, "credit", c.credit);
      const creditOf = new Map(credits.map((c) => [c.id, c.credit]));
      const paymentRows = await Promise.all(
        payments.map(async (p) => {
          const dto = await this.paymentDto(tx, p.id);
          return { ...dto, credit: money(creditOf.get(p.id) ?? ZERO, p.currency)! };
        }),
      );
      return {
        totals: [...byCurrency].map(([currency, t]) => ({
          currency,
          owed: money(t.owed, currency)!,
          credit: money(t.credit, currency)!,
        })),
        invoices: invoiceRows,
        payments: paymentRows,
        refunds: await Promise.all(refunds.map((r) => this.refundDto(tx, r))),
      };
    });
  }

  // ---- helpers --------------------------------------------------------------------------------------

  private async student(tx: Tx, access: AccessContext, studentId: string, permission: Permission) {
    const s = await tx.student.findUnique({
      where: { id: studentId },
      select: { id: true, registeredBranchId: true },
    });
    if (
      !s ||
      !(
        access.can("finance.read", s.registeredBranchId) ||
        access.can("student.read", s.registeredBranchId) ||
        access.can(permission, s.registeredBranchId)
      )
    )
      throw Problems.notFound("Student");
    access.requireAt(permission, s.registeredBranchId);
    return s;
  }

  private async lockStudent(tx: Tx, studentId: string) {
    await tx.$queryRaw`SELECT id FROM students WHERE id = ${studentId}::uuid FOR UPDATE`;
  }

  private async balance(tx: Tx, inv: Invoice) {
    const a = await tx.paymentAllocation.aggregate({ where: { invoiceId: inv.id }, _sum: { amount: true } });
    return D(inv.total).minus(D(a._sum.amount ?? 0));
  }

  /**
   * Unused money per payment: amount − applied to invoices − refunds taken from credit (approved) −
   * refunds still waiting (reserved). `exceptRefund` leaves one waiting refund out of the reservation.
   */
  private async credits(
    tx: Tx,
    studentId: string,
    branchId: string,
    currency: string | null,
    exceptRefund?: string,
  ) {
    const payments = await tx.payment.findMany({
      where: { studentId, branchId, ...(currency ? { currency } : {}) },
      include: { allocations: { select: { amount: true } }, refunds: true },
      orderBy: [{ receivedOn: "asc" }, { receiptNo: "asc" }],
    });
    return payments.map((p) => {
      const applied = p.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO);
      const refunded = p.refunds.reduce((a, r) => {
        if (r.status === "approved") return a.plus(D(r.fromCredit ?? 0));
        if (r.status === "requested" && r.id !== exceptRefund) return a.plus(D(r.amount));
        return a;
      }, ZERO);
      const credit = D(p.amount).minus(applied).minus(refunded);
      return { id: p.id, currency: p.currency, credit: credit.gt(0) ? credit : ZERO };
    });
  }

  private async invoiceDto(tx: Tx, id: string) {
    const inv = await tx.invoice.findUniqueOrThrow({
      where: { id },
      include: {
        lines: { orderBy: { position: "asc" } },
        allocations: {
          include: { payment: { select: { receiptNo: true, method: true } } },
          orderBy: { createdAt: "asc" },
        },
        student: { select: { firstName: true, lastName: true, studentNo: true } },
        branch: { select: { name: true, code: true } },
      },
    });
    const today = await branchToday(tx, inv.branchId);
    const paid = inv.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO);
    const balance = inv.status === "void" ? ZERO : D(inv.total).minus(paid);
    return {
      ...invoiceHead(inv),
      branchName: inv.branch.name,
      studentName: `${inv.student.firstName} ${inv.student.lastName}`,
      studentNo: inv.student.studentNo,
      note: inv.note,
      discountReason: inv.discountReason,
      taxRegistrationNo: inv.taxRegistrationNo,
      voidReason: inv.voidReason,
      paid: money(paid, inv.currency)!,
      balance: money(balance, inv.currency)!,
      state: invoiceState(inv, balance, paid, today),
      lines: inv.lines.map((l) => lineDto(l, inv.currency)),
      payments: inv.allocations.map((a) => ({
        paymentId: a.paymentId,
        receiptNo: a.payment.receiptNo,
        method: a.payment.method,
        amount: money(a.amount, inv.currency)!,
        on: dateOnly(a.allocatedOn)!,
      })),
    };
  }

  private async paymentDto(tx: Tx, id: string) {
    const p = await tx.payment.findUniqueOrThrow({
      where: { id },
      include: {
        allocations: { include: { invoice: { select: { number: true } } }, orderBy: { createdAt: "asc" } },
        refunds: true,
      },
    });
    const applied = p.allocations.reduce((a, x) => a.plus(D(x.amount)), ZERO);
    const refunded = p.refunds
      .filter((r) => r.status === "approved")
      .reduce((a, r) => a.plus(D(r.amount)), ZERO);
    const pending = p.refunds
      .filter((r) => r.status === "requested")
      .reduce((a, r) => a.plus(D(r.amount)), ZERO);
    return {
      ...paymentHead(p),
      applied: money(applied, p.currency)!,
      refunded: money(refunded, p.currency)!,
      refundable: money(D(p.amount).minus(refunded).minus(pending), p.currency)!,
      allocations: p.allocations.map((a: PaymentAllocation & { invoice: { number: string } }) => ({
        invoiceId: a.invoiceId,
        invoiceNumber: a.invoice.number,
        amount: money(a.amount, p.currency)!,
      })),
    };
  }

  private async refundDto(tx: Tx, r: Refund) {
    const [p, users] = await Promise.all([
      tx.payment.findUniqueOrThrow({ where: { id: r.paymentId }, select: { receiptNo: true } }),
      tx.user.findMany({
        where: { id: { in: [r.requestedBy, ...(r.decidedBy ? [r.decidedBy] : [])] } },
        select: { id: true, fullName: true },
      }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    return {
      id: r.id,
      branchId: r.branchId,
      refundNo: r.refundNo,
      paymentId: r.paymentId,
      receiptNo: p.receiptNo,
      studentId: r.studentId,
      amount: money(r.amount, r.currency)!,
      currency: r.currency,
      method: r.method,
      reason: r.reason,
      status: r.status,
      requestedBy: r.requestedBy,
      requestedByName: name.get(r.requestedBy) ?? null,
      requestedAt: r.requestedAt.toISOString(),
      decidedByName: r.decidedBy ? (name.get(r.decidedBy) ?? null) : null,
      decidedAt: r.decidedAt?.toISOString() ?? null,
      decisionNote: r.decisionNote,
      paidOn: dateOnly(r.paidOn),
      version: r.version,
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

function dateRange(field: string, q: { from?: string; to?: string }) {
  if (!q.from && !q.to) return {};
  return {
    [field]: { ...(q.from ? { gte: toDate(q.from) } : {}), ...(q.to ? { lte: toDate(q.to) } : {}) },
  };
}

const invoiceHead = (inv: Invoice) => ({
  id: inv.id,
  branchId: inv.branchId,
  number: inv.number,
  studentId: inv.studentId,
  membershipId: inv.membershipId,
  issueDate: dateOnly(inv.issueDate)!,
  dueDate: dateOnly(inv.dueDate)!,
  currency: inv.currency,
  subtotal: money(inv.subtotal, inv.currency)!,
  discountTotal: money(inv.discountTotal, inv.currency)!,
  taxTotal: money(inv.taxTotal, inv.currency)!,
  total: money(inv.total, inv.currency)!,
  isTaxInvoice: inv.isTaxInvoice,
  status: inv.status,
  version: inv.version,
});

const lineDto = (l: InvoiceLine, currency: string) => ({
  position: l.position,
  kind: l.kind,
  description: l.description,
  quantity: l.quantity,
  unitPrice: money(l.unitPrice, currency)!,
  discount: money(l.discount, currency)!,
  netAmount: money(l.netAmount, currency)!,
  taxRate: D(l.taxRate).toFixed(2),
  taxAmount: money(l.taxAmount, currency)!,
  total: money(l.total, currency)!,
});

const paymentHead = (p: Payment) => ({
  id: p.id,
  branchId: p.branchId,
  receiptNo: p.receiptNo,
  studentId: p.studentId,
  receivedOn: dateOnly(p.receivedOn)!,
  amount: money(p.amount, p.currency)!,
  currency: p.currency,
  method: p.method,
  reference: p.reference,
  note: p.note,
  createdAt: p.createdAt.toISOString(),
});

const expenseDto = (
  e: Prisma.ExpenseGetPayload<{ include: { account: { select: { code: true; name: true } } } }>,
) => ({
  id: e.id,
  branchId: e.branchId,
  expenseNo: e.expenseNo,
  spentOn: dateOnly(e.spentOn)!,
  accountId: e.accountId,
  accountName: `${e.account.code} ${e.account.name}`,
  amount: money(e.amount, e.currency)!,
  currency: e.currency,
  method: e.method,
  supplier: e.supplier,
  description: e.description,
  status: e.status,
  voidReason: e.voidReason,
  version: e.version,
});

export { iso };
