import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  CancelBody,
  CreatePlanBody,
  ListMembershipsQuery,
  ListPlansQuery,
  PauseBody,
  RenewBody,
  ResumeBody,
  SellBody,
  UpdatePlanBody,
} from "./memberships.schemas.js";
import { MembershipsService } from "./memberships.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller()
export class MembershipsController {
  constructor(private readonly memberships: MembershipsService) {}

  // ---- plans ---------------------------------------------------------------------------------------

  @RequirePermission("fee.read")
  @ApiDoc({
    summary: "Membership plans: organisation-wide and at branches in your scope",
    query: ListPlansQuery,
  })
  @Get("membership-plans")
  plans(@Access() access: AccessContext, @Query() query: unknown) {
    return this.memberships.listPlans(access, parse(ListPlansQuery, query));
  }

  @RequirePermission("fee.manage")
  @ApiDoc({
    summary: "Add a membership plan (no branch: organisation-wide fee.manage)",
    body: CreatePlanBody,
    status: 201,
  })
  @Post("membership-plans")
  async createPlan(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.memberships.createPlan(access, parse(CreatePlanBody, body), meta), 201);
  }

  @RequirePermission("fee.manage")
  @ApiDoc({
    summary: "Change or (de)activate a plan; memberships already sold keep their price",
    body: UpdatePlanBody,
    ifMatch: true,
  })
  @Patch("membership-plans/:id")
  async updatePlan(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const planId = parse(Uuid, id);
    const data = parse(UpdatePlanBody, body);
    return withEtag(
      res,
      await this.memberships.updatePlan(access, planId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({ summary: "Active plans that can be sold on this enrolment" })
  @Get("enrolments/:id/membership-plans")
  plansFor(@Access() access: AccessContext, @Param("id") id: string) {
    return this.memberships.plansFor(access, parse(Uuid, id));
  }

  // ---- memberships -------------------------------------------------------------------------------

  @RequirePermission("enrolment.read")
  @ApiDoc({ summary: "A student's memberships with their history" })
  @Get("students/:id/memberships")
  forStudent(@Access() access: AccessContext, @Param("id") id: string) {
    return this.memberships.listForStudent(access, parse(Uuid, id));
  }

  @RequirePermission("enrolment.read")
  @ApiDoc({ summary: "Memberships at branches in your scope, by end date", query: ListMembershipsQuery })
  @Get("memberships")
  list(@Access() access: AccessContext, @Query() query: unknown) {
    return this.memberships.list(access, parse(ListMembershipsQuery, query));
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Sell a membership on an enrolment (price fixed at the plan's current price)",
    body: SellBody,
    status: 201,
  })
  @Post("enrolments/:id/memberships")
  async sell(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const enrolmentId = parse(Uuid, id);
    const { planId, startDate } = parse(SellBody, body);
    return withEtag(res, await this.memberships.sell(access, enrolmentId, planId, startDate, meta), 201);
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({ summary: "Pause a membership from a date", body: PauseBody, ifMatch: true })
  @Post("memberships/:id/pause")
  @HttpCode(200)
  async pause(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const membershipId = parse(Uuid, id);
    const data = parse(PauseBody, body);
    return withEtag(
      res,
      await this.memberships.pause(access, membershipId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Resume a paused membership; the paused days are added to its end",
    body: ResumeBody,
    ifMatch: true,
  })
  @Post("memberships/:id/resume")
  @HttpCode(200)
  async resume(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const membershipId = parse(Uuid, id);
    const { on } = parse(ResumeBody, body);
    return withEtag(
      res,
      await this.memberships.resume(access, membershipId, parseIfMatch(ifMatch), on, meta),
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Cancel a membership from a last day (history kept; no refund here)",
    body: CancelBody,
    ifMatch: true,
  })
  @Post("memberships/:id/cancel")
  @HttpCode(200)
  async cancel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const membershipId = parse(Uuid, id);
    const data = parse(CancelBody, body);
    return withEtag(
      res,
      await this.memberships.cancel(access, membershipId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Renew: a new membership from the day after this one ends",
    body: RenewBody,
    ifMatch: true,
    status: 201,
  })
  @Post("memberships/:id/renew")
  async renew(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const membershipId = parse(Uuid, id);
    const { planId } = parse(RenewBody, body);
    return withEtag(
      res,
      await this.memberships.renew(access, membershipId, parseIfMatch(ifMatch), planId, meta),
      201,
    );
  }
}
