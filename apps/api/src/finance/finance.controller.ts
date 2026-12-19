import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Problems } from "../common/problem.js";
import { Access, Meta } from "../common/request.decorators.js";
import { BranchIdsQuery, Reason, Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import { BillingService } from "./billing.service.js";
import {
  AsOfQuery,
  CreateAccountBody,
  DecideRefundBody,
  ExpenseBody,
  InvoiceItemsBody,
  InvoiceMembershipBody,
  ListQuery,
  PaymentBody,
  RefundBody,
  ReportQuery,
  UpdateAccountBody,
  UpdateSettingsBody,
  VoidBody,
} from "./finance.schemas.js";
import { FinanceService } from "./finance.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};
const IdempotencyKey = z.string().trim().min(8).max(100);
const PeriodBody = z.strictObject({ reason: Reason.optional() });
const BranchQuery = z.object({ branchId: BranchIdsQuery });

@Controller()
export class FinanceController {
  constructor(
    private readonly billing: BillingService,
    private readonly finance: FinanceService,
  ) {}

  // ---- settings, accounts, periods ------------------------------------------------------------------

  @RequireAnyPermission("finance.read", "invoice.write", "fee.manage")
  @ApiDoc({ summary: "Finance settings (VAT, due days, discount limit)" })
  @Get("finance/settings")
  async settings(@Access() access: AccessContext, @Res({ passthrough: true }) res: Response) {
    return withEtag(res, await this.finance.getSettings(access));
  }

  @RequirePermission("finance.coa.manage")
  @ApiDoc({ summary: "Change finance settings (organisation-wide)", body: UpdateSettingsBody, ifMatch: true })
  @Patch("finance/settings")
  async updateSettings(
    @Access() access: AccessContext,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const data = parse(UpdateSettingsBody, body);
    return withEtag(res, await this.finance.updateSettings(access, parseIfMatch(ifMatch), data, meta));
  }

  @RequireAnyPermission("finance.read", "expense.write", "invoice.write")
  @ApiDoc({ summary: "Chart of accounts" })
  @Get("accounts")
  accounts(@Access() access: AccessContext) {
    return this.finance.listAccounts(access);
  }

  @RequirePermission("finance.coa.manage")
  @ApiDoc({ summary: "Add an account (organisation-wide)", body: CreateAccountBody, status: 201 })
  @Post("accounts")
  async createAccount(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.finance.createAccount(access, parse(CreateAccountBody, body), meta), 201);
  }

  @RequirePermission("finance.coa.manage")
  @ApiDoc({ summary: "Rename or (de)activate an account", body: UpdateAccountBody, ifMatch: true })
  @Patch("accounts/:id")
  async updateAccount(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const accountId = parse(Uuid, id);
    const data = parse(UpdateAccountBody, body);
    return withEtag(
      res,
      await this.finance.updateAccount(access, accountId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Accounting months and whether they are open or closed" })
  @Get("finance/periods")
  periods(@Access() access: AccessContext) {
    return this.finance.listPeriods(access);
  }

  @RequirePermission("finance.period.close")
  @ApiDoc({
    summary: "Close a finished month: nothing more can be posted into it",
    body: PeriodBody,
    ifMatch: true,
  })
  @Post("finance/periods/:id/close")
  @HttpCode(200)
  closePeriod(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const periodId = parse(Uuid, id);
    const { reason } = parse(PeriodBody, body ?? {});
    return this.finance.setPeriod(access, periodId, parseIfMatch(ifMatch), true, reason ?? null, meta);
  }

  @RequirePermission("finance.period.reopen")
  @ApiDoc({
    summary: "Reopen a closed month, with a reason",
    body: z.strictObject({ reason: Reason }),
    ifMatch: true,
  })
  @Post("finance/periods/:id/reopen")
  @HttpCode(200)
  reopenPeriod(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const periodId = parse(Uuid, id);
    const { reason } = parse(z.strictObject({ reason: Reason }), body);
    return this.finance.setPeriod(access, periodId, parseIfMatch(ifMatch), false, reason, meta);
  }

  // ---- invoices -------------------------------------------------------------------------------------

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Invoices at branches in scope (status: open, paid, overdue, void)", query: ListQuery })
  @Get("invoices")
  invoices(@Access() access: AccessContext, @Query() query: unknown) {
    return this.billing.listInvoices(access, parse(ListQuery, query));
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "One invoice with its lines and payments" })
  @Get("invoices/:id")
  async invoice(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.billing.getInvoice(access, parse(Uuid, id)));
  }

  @RequirePermission("invoice.write")
  @ApiDoc({
    summary: "Invoice a membership (price, plus registration fee on a first sale)",
    body: InvoiceMembershipBody,
    status: 201,
  })
  @Post("memberships/:id/invoice")
  async invoiceMembership(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const membershipId = parse(Uuid, id);
    const data = parse(InvoiceMembershipBody, body ?? {});
    return withEtag(res, await this.billing.invoiceMembership(access, membershipId, data, meta), 201);
  }

  @RequirePermission("invoice.write")
  @ApiDoc({
    summary: "Invoice other items to a student (grading, uniform, ...)",
    body: InvoiceItemsBody,
    status: 201,
  })
  @Post("students/:id/invoices")
  async invoiceItems(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const data = parse(InvoiceItemsBody, body);
    return withEtag(res, await this.billing.invoiceItems(access, studentId, data, meta), 201);
  }

  @RequirePermission("invoice.write")
  @ApiDoc({
    summary: "Void an unpaid invoice with a reason (posts a reversal)",
    body: VoidBody,
    ifMatch: true,
  })
  @Post("invoices/:id/void")
  @HttpCode(200)
  async voidInvoice(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const invoiceId = parse(Uuid, id);
    const { reason } = parse(VoidBody, body);
    return withEtag(
      res,
      await this.billing.voidInvoice(access, invoiceId, parseIfMatch(ifMatch), reason, meta),
    );
  }

  @RequirePermission("payment.write")
  @ApiDoc({ summary: "Use the student's credit (unapplied payments) on this invoice" })
  @Post("invoices/:id/apply-credit")
  @HttpCode(200)
  async applyCredit(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.billing.applyCredit(access, parse(Uuid, id), meta));
  }

  // ---- payments, refunds, expenses ------------------------------------------------------------------

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Payments (receipts) at branches in scope", query: ListQuery })
  @Get("payments")
  payments(@Access() access: AccessContext, @Query() query: unknown) {
    return this.billing.listPayments(access, parse(ListQuery, query));
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "One payment (receipt) with what it paid" })
  @Get("payments/:id")
  payment(@Access() access: AccessContext, @Param("id") id: string) {
    return this.billing.getPayment(access, parse(Uuid, id));
  }

  @RequirePermission("payment.write")
  @ApiDoc({
    summary:
      "Record a payment; needs an Idempotency-Key header. Pays the oldest due invoices first; the rest is credit",
    body: PaymentBody,
    status: 201,
  })
  @Post("students/:id/payments")
  async recordPayment(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("idempotency-key") key: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    if (!key || !IdempotencyKey.safeParse(key).success)
      throw Problems.validation([
        { path: "Idempotency-Key", message: "Send a unique Idempotency-Key header" },
      ]);
    const data = parse(PaymentBody, body);
    const r = await this.billing.recordPayment(access, studentId, data, key.trim(), meta);
    res.status(r.created ? 201 : 200);
    return r.payment;
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "A student's invoices, payments, refunds, money owed and credit" })
  @Get("students/:id/account")
  studentAccount(@Access() access: AccessContext, @Param("id") id: string) {
    return this.billing.studentAccount(access, parse(Uuid, id));
  }

  @RequirePermission("refund.request")
  @ApiDoc({
    summary: "Request a refund from a payment; another person approves it",
    body: RefundBody,
    status: 201,
  })
  @Post("payments/:id/refunds")
  async requestRefund(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const paymentId = parse(Uuid, id);
    const data = parse(RefundBody, body);
    return withEtag(res, await this.billing.requestRefund(access, paymentId, data, meta), 201);
  }

  @RequirePermission("finance.read")
  @ApiDoc({
    summary: "Refunds at branches in scope (status: requested, approved, rejected)",
    query: ListQuery,
  })
  @Get("refunds")
  refunds(@Access() access: AccessContext, @Query() query: unknown) {
    return this.billing.listRefunds(access, parse(ListQuery, query));
  }

  @RequirePermission("refund.approve")
  @ApiDoc({ summary: "Approve (pay out) or reject a refund; never your own request", body: DecideRefundBody })
  @Post("refunds/:id/decide")
  @HttpCode(200)
  decideRefund(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const refundId = parse(Uuid, id);
    return this.billing.decideRefund(access, refundId, parse(DecideRefundBody, body), meta);
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Expenses at branches in scope", query: ListQuery })
  @Get("expenses")
  expenses(@Access() access: AccessContext, @Query() query: unknown) {
    return this.billing.listExpenses(access, parse(ListQuery, query));
  }

  @RequirePermission("expense.write")
  @ApiDoc({ summary: "Record an expense paid by a branch", body: ExpenseBody, status: 201 })
  @Post("expenses")
  async recordExpense(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.billing.recordExpense(access, parse(ExpenseBody, body), meta), 201);
  }

  @RequirePermission("expense.write")
  @ApiDoc({ summary: "Void an expense with a reason (posts a reversal)", body: VoidBody, ifMatch: true })
  @Post("expenses/:id/void")
  @HttpCode(200)
  async voidExpense(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const expenseId = parse(Uuid, id);
    const { reason } = parse(VoidBody, body);
    return withEtag(
      res,
      await this.billing.voidExpense(access, expenseId, parseIfMatch(ifMatch), reason, meta),
    );
  }

  // ---- reports --------------------------------------------------------------------------------------

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Income, expenses, money in and money owed for a date range", query: ReportQuery })
  @Get("finance/summary")
  summary(@Access() access: AccessContext, @Query() query: unknown) {
    return this.finance.summary(access, parse(ReportQuery, query));
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Trial balance on a date", query: AsOfQuery })
  @Get("finance/trial-balance")
  trialBalance(@Access() access: AccessContext, @Query() query: unknown) {
    return this.finance.trialBalance(access, parse(AsOfQuery, query));
  }

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Money owed: unpaid invoices by how late they are", query: BranchQuery })
  @Get("finance/receivables")
  receivables(@Access() access: AccessContext, @Query() query: unknown) {
    return this.finance.receivables(access, parse(BranchQuery, query));
  }
}
