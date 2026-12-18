import { Body, Controller, Get, Headers, HttpCode, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  CancelBody,
  CompensationBody,
  CreateRunBody,
  DecideBody,
  EndCompensationBody,
  LeaveBody,
  LeaveQuery,
  LineBody,
  PayBody,
  ReturnBody,
} from "./payroll.schemas.js";
import { PayrollService } from "./payroll.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};

/** Staff pay rates, leave and payroll runs (PAY-001..006, HR-004). */
@Controller()
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  // ---- pay rates ------------------------------------------------------------------------------------

  @RequireAnyPermission("payroll.read", "hr.sensitive.read")
  @ApiDoc({ summary: "An employee's pay rates (organisation-wide payroll or HR access)" })
  @Get("employees/:id/compensations")
  compensations(@Access() access: AccessContext, @Param("id") id: string) {
    return this.payroll.listCompensations(access, parse(Uuid, id));
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({
    summary: "Add a pay rate (replaces the current one of the same kind)",
    body: CompensationBody,
    status: 201,
  })
  @HttpCode(200)
  @Post("employees/:id/compensations")
  async addCompensation(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.addCompensation(access, parse(Uuid, id), parse(CompensationBody, body), meta),
      201,
    );
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({ summary: "End a pay rate on a date", body: EndCompensationBody, ifMatch: true })
  @HttpCode(200)
  @Post("compensations/:id/end")
  async endCompensation(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(EndCompensationBody, body);
    return withEtag(
      res,
      await this.payroll.endCompensation(access, parse(Uuid, id), parseIfMatch(ifMatch), b.endsOn, meta),
    );
  }

  // ---- leave ----------------------------------------------------------------------------------------

  @RequirePermission("employee.read")
  @ApiDoc({ summary: "Leave requests at the caller's branches", query: LeaveQuery })
  @Get("leave")
  leave(@Access() access: AccessContext, @Query() q: unknown) {
    return this.payroll.listLeave(access, parse(LeaveQuery, q));
  }

  @RequirePermission("employee.write")
  @ApiDoc({ summary: "Request leave for an employee", body: LeaveBody, status: 201 })
  @Post("employees/:id/leave")
  async requestLeave(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.requestLeave(access, parse(Uuid, id), parse(LeaveBody, body), meta),
      201,
    );
  }

  @RequirePermission("employee.write")
  @ApiDoc({ summary: "Approve or reject leave (not your own request)", body: DecideBody, ifMatch: true })
  @HttpCode(200)
  @Post("leave/:id/decide")
  async decideLeave(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.decideLeave(
        access,
        parse(Uuid, id),
        parseIfMatch(ifMatch),
        parse(DecideBody, body),
        meta,
      ),
    );
  }

  @RequirePermission("employee.write")
  @ApiDoc({ summary: "Cancel requested or approved leave", body: CancelBody, ifMatch: true })
  @HttpCode(200)
  @Post("leave/:id/cancel")
  async cancelLeave(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(CancelBody, body);
    return withEtag(
      res,
      await this.payroll.cancelLeave(access, parse(Uuid, id), parseIfMatch(ifMatch), b.reason, meta),
    );
  }

  // ---- payroll runs ---------------------------------------------------------------------------------

  @RequirePermission("payroll.read")
  @ApiDoc({ summary: "Payroll runs (organisation-wide)" })
  @Get("payroll-runs")
  runs(@Access() access: AccessContext) {
    return this.payroll.listRuns(access);
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({
    summary: "Start a payroll for a month and currency, calculated from pay rates",
    body: CreateRunBody,
    status: 201,
  })
  @HttpCode(200)
  @Post("payroll-runs")
  async createRun(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.payroll.createRun(access, parse(CreateRunBody, body), meta), 201);
  }

  @RequirePermission("payroll.read")
  @ApiDoc({ summary: "A payroll run with each person's lines" })
  @Get("payroll-runs/:id")
  async run(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.payroll.getRun(access, parse(Uuid, id)));
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({ summary: "Recalculate a draft payroll (keeps lines added by hand)", ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/recalculate")
  async recalculate(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.recalculate(access, parse(Uuid, id), parseIfMatch(ifMatch), meta),
    );
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({
    summary: "Add hours, an allowance, a deduction or an adjustment to a draft",
    body: LineBody,
    ifMatch: true,
  })
  @HttpCode(200)
  @Post("payroll-runs/:id/lines")
  async addLine(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.addLine(access, parse(Uuid, id), parseIfMatch(ifMatch), parse(LineBody, body), meta),
    );
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({ summary: "Remove a line added by hand from a draft" })
  @HttpCode(200)
  @Post("payroll-lines/:id/remove")
  async removeLine(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.payroll.removeLine(access, parse(Uuid, id), meta));
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({ summary: "Send a draft payroll for approval", ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/submit")
  async submit(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.transition(access, parse(Uuid, id), parseIfMatch(ifMatch), "submit", null, meta),
    );
  }

  @RequirePermission("payroll.prepare")
  @ApiDoc({ summary: "Cancel a draft payroll", ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/cancel")
  async cancel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.transition(access, parse(Uuid, id), parseIfMatch(ifMatch), "cancel", null, meta),
    );
  }

  @RequirePermission("payroll.approve")
  @ApiDoc({ summary: "Approve a payroll (not by the person who sent it)", ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/approve")
  async approve(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.transition(access, parse(Uuid, id), parseIfMatch(ifMatch), "approve", null, meta),
    );
  }

  @RequirePermission("payroll.approve")
  @ApiDoc({ summary: "Send a payroll back to draft with a reason", body: ReturnBody, ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/return")
  async return(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = parse(ReturnBody, body);
    return withEtag(
      res,
      await this.payroll.transition(access, parse(Uuid, id), parseIfMatch(ifMatch), "return", b.reason, meta),
    );
  }

  @RequirePermission("payroll.finalise")
  @ApiDoc({ summary: "Finalise an approved payroll and post salaries to the books", ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/finalise")
  async finalise(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.transition(access, parse(Uuid, id), parseIfMatch(ifMatch), "finalise", null, meta),
    );
  }

  @RequirePermission("payroll.finalise")
  @ApiDoc({ summary: "Record that a finalised payroll was paid", body: PayBody, ifMatch: true })
  @HttpCode(200)
  @Post("payroll-runs/:id/pay")
  async pay(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.payroll.markPaid(access, parse(Uuid, id), parseIfMatch(ifMatch), parse(PayBody, body), meta),
    );
  }

  @RequirePermission("payroll.read")
  @ApiDoc({ summary: "One person's payslip in a payroll run" })
  @Get("payroll-runs/:id/payslips/:employeeId")
  payslip(@Access() access: AccessContext, @Param("id") id: string, @Param("employeeId") employeeId: string) {
    return this.payroll.payslip(access, parse(Uuid, id), parse(Uuid, employeeId));
  }
}
