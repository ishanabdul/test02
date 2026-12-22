import { Body, Controller, Get, Headers, HttpCode, Param, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  AddMemberBody,
  CreateEnrolmentBody,
  EndEnrolmentBody,
  LeaveClassBody,
  PlaceBody,
  RemoveWaitlistBody,
  WaitlistBody,
} from "./enrolments.schemas.js";
import { EnrolmentsService } from "./enrolments.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller()
export class EnrolmentsController {
  constructor(private readonly enrolments: EnrolmentsService) {}

  @RequirePermission("enrolment.read")
  @ApiDoc({ summary: "A student's programme enrolments, classes and waiting lists" })
  @Get("students/:id/enrolments")
  list(@Access() access: AccessContext, @Param("id") id: string) {
    return this.enrolments.listForStudent(access, parse(Uuid, id));
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Enrol a student in a programme at their registered branch",
    body: CreateEnrolmentBody,
    status: 201,
  })
  @Post("students/:id/enrolments")
  async create(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    return withEtag(
      res,
      await this.enrolments.create(access, studentId, parse(CreateEnrolmentBody, body), meta),
      201,
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "End an enrolment (leaves its classes and waiting lists)",
    body: EndEnrolmentBody,
    ifMatch: true,
  })
  @Post("enrolments/:id/end")
  @HttpCode(200)
  async end(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const enrolmentId = parse(Uuid, id);
    const { endDate, reason } = parse(EndEnrolmentBody, body);
    return withEtag(
      res,
      await this.enrolments.end(access, enrolmentId, parseIfMatch(ifMatch), endDate, reason, meta),
    );
  }

  @RequireAnyPermission("class.read", "class.read_assigned", "enrolment.read")
  @ApiDoc({ summary: "Who is in a class, places left and the waiting list" })
  @Get("classes/:id/roster")
  roster(@Access() access: AccessContext, @Param("id") id: string) {
    return this.enrolments.roster(access, parse(Uuid, id));
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Add an enrolled student to a class (within its places)",
    body: AddMemberBody,
    status: 201,
  })
  @Post("classes/:id/members")
  async addMember(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    return withEtag(
      res,
      await this.enrolments.addMember(access, classId, parse(AddMemberBody, body), meta),
      201,
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({ summary: "A student leaves a class (history kept)", body: LeaveClassBody, ifMatch: true })
  @Post("class-members/:id/leave")
  @HttpCode(200)
  async leave(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const memberId = parse(Uuid, id);
    const { leftOn, reason } = parse(LeaveClassBody, body);
    return withEtag(
      res,
      await this.enrolments.leave(access, memberId, parseIfMatch(ifMatch), leftOn, reason, meta),
    );
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({
    summary: "Put an enrolled student on a full class's waiting list",
    body: WaitlistBody,
    status: 201,
  })
  @Post("classes/:id/waitlist")
  waitlist(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const data = parse(WaitlistBody, body);
    res.status(201);
    return this.enrolments.addToWaitlist(access, classId, data, meta);
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({ summary: "Give a waiting student a place in the class", body: PlaceBody, status: 201 })
  @Post("waitlist-entries/:id/place")
  async place(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const entryId = parse(Uuid, id);
    const { joinedOn } = parse(PlaceBody, body);
    return withEtag(res, await this.enrolments.place(access, entryId, joinedOn, meta), 201);
  }

  @RequirePermission("enrolment.write")
  @ApiDoc({ summary: "Take a student off a waiting list", body: RemoveWaitlistBody })
  @Post("waitlist-entries/:id/remove")
  @HttpCode(200)
  remove(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const entryId = parse(Uuid, id);
    const { reason } = parse(RemoveWaitlistBody, body);
    return this.enrolments.removeFromWaitlist(access, entryId, reason, meta);
  }
}
