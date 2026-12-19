import { Body, Controller, Get, HttpCode, Param, Post, Query, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { Public, RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { parse } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import { AccountingExportService, ExportQuery } from "./accounting-export.service.js";
import { MessageQuery, MessagesService, StudentMessageBody } from "./messages.service.js";
import { OnlinePaymentsService, SimulateBody } from "./online-payments.service.js";

@Controller()
export class IntegrationsController {
  constructor(
    private readonly messages: MessagesService,
    private readonly payments: OnlinePaymentsService,
    private readonly exports: AccountingExportService,
  ) {}

  // ---- messages -------------------------------------------------------------------------------------

  @RequireAnyPermission("message.send", "audit.read")
  @ApiDoc({
    summary: "Message log (latest 200), including skipped and simulated messages",
    query: MessageQuery,
  })
  @Get("messages")
  list(@Access() access: AccessContext, @Query() q: unknown) {
    return this.messages.list(access, parse(MessageQuery, q));
  }

  @RequirePermission("message.send")
  @ApiDoc({
    summary: "Send a fee reminder or membership-ending note to a student's guardians",
    body: StudentMessageBody,
  })
  @HttpCode(200)
  @Post("students/:id/messages")
  send(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    return this.messages.sendAboutStudent(
      access,
      parse(Uuid, id),
      parse(StudentMessageBody, body).template,
      meta,
    );
  }

  @RequirePermission("message.send")
  @ApiDoc({ summary: "Tell the guardians of a cancelled session's class (once)" })
  @HttpCode(200)
  @Post("sessions/:id/notify-cancellation")
  notifyCancellation(@Access() access: AccessContext, @Param("id") id: string, @Meta() meta: RequestMeta) {
    return this.messages.notifyCancellation(access, parse(Uuid, id), meta);
  }

  // ---- online payments --------------------------------------------------------------------------------

  @RequirePermission("finance.read")
  @ApiDoc({ summary: "Online payment links for an invoice" })
  @Get("invoices/:id/payment-links")
  links(@Access() access: AccessContext, @Param("id") id: string) {
    return this.payments.listForInvoice(access, parse(Uuid, id));
  }

  @RequirePermission("payment.write")
  @ApiDoc({
    summary: "Create (or reuse) an online payment link for what is still owed on an invoice",
    status: 201,
  })
  @Post("invoices/:id/payment-links")
  createLink(@Access() access: AccessContext, @Param("id") id: string, @Meta() meta: RequestMeta) {
    return this.payments.createLink(access, parse(Uuid, id), meta);
  }

  @RequireAnyPermission("finance.read", "payment.write")
  @ApiDoc({ summary: "One online payment link" })
  @Get("payment-links/:id")
  link(@Access() access: AccessContext, @Param("id") id: string) {
    return this.payments.get(access, parse(Uuid, id));
  }

  @RequirePermission("payment.write")
  @ApiDoc({ summary: "TEST GATEWAY ONLY: simulate the payer paying or failing", body: SimulateBody })
  @HttpCode(200)
  @Post("payment-links/:id/simulate")
  simulate(@Access() access: AccessContext, @Param("id") id: string, @Body() body: unknown) {
    return this.payments.simulate(access, parse(Uuid, id), parse(SimulateBody, body).outcome);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiDoc({ summary: "Payment provider webhook (signature checked; replays ignored)" })
  @HttpCode(200)
  @Post("webhooks/payments/:provider")
  webhook(@Param("provider") provider: string, @Req() req: Request & { rawBody?: Buffer }) {
    const h = (k: string) => {
      const v = req.headers[k];
      return Array.isArray(v) ? v[0] : v;
    };
    return this.payments.handleWebhook(provider, req.rawBody, {
      "x-sandbox-timestamp": h("x-sandbox-timestamp"),
      "x-sandbox-signature": h("x-sandbox-signature"),
    });
  }

  // ---- accounting export -----------------------------------------------------------------------------

  @RequirePermission("report.export")
  @ApiDoc({ summary: "Posted journal lines as CSV for an outside accounting system", query: ExportQuery })
  @Get("finance/journals/export")
  async exportJournals(
    @Access() access: AccessContext,
    @Query() q: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const query = parse(ExportQuery, q);
    const csv = await this.exports.journals(access, query, meta);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="journals-${query.from}-to-${query.to}.csv"`);
    return csv;
  }
}
