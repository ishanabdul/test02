import { Body, Controller, Get, Headers, HttpCode, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  CorrectBody,
  MakeupBody,
  MarkBody,
  OfflinePackQuery,
  ResolveReviewBody,
  StudentAttendanceQuery,
  SyncBody,
  SyncReviewsQuery,
} from "./attendance.schemas.js";
import { AttendanceService } from "./attendance.service.js";

@Controller()
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @RequireAnyPermission("attendance.read", "attendance.write", "attendance.write_assigned", "class.read")
  @ApiDoc({ summary: "A session's register: students, marks and what the caller may do" })
  @Get("sessions/:id/register")
  register(@Access() access: AccessContext, @Param("id") id: string) {
    return this.attendance.register(access, parse(Uuid, id));
  }

  @RequireAnyPermission("attendance.write", "attendance.write_assigned")
  @ApiDoc({ summary: "Mark attendance for several students at once (OD-006 edit window)", body: MarkBody })
  @Put("sessions/:id/attendance")
  mark(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const sessionId = parse(Uuid, id);
    const { marks } = parse(MarkBody, body);
    return this.attendance.mark(access, sessionId, marks, meta);
  }

  @RequirePermission("attendance.write")
  @ApiDoc({
    summary: "Record a make-up: an enrolled student attending another class (OD-007)",
    body: MakeupBody,
    status: 201,
  })
  @Post("sessions/:id/makeups")
  makeup(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sessionId = parse(Uuid, id);
    const data = parse(MakeupBody, body);
    res.status(201);
    return this.attendance.makeup(access, sessionId, data, meta);
  }

  @RequirePermission("attendance.correct")
  @ApiDoc({ summary: "Correct a mark with a reason (history kept)", body: CorrectBody, ifMatch: true })
  @Post("attendance/:id/correct")
  @HttpCode(200)
  async correct(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const recordId = parse(Uuid, id);
    const { status, reason } = parse(CorrectBody, body);
    const r = await this.attendance.correct(access, recordId, parseIfMatch(ifMatch), status, reason, meta);
    res.setHeader("ETag", etag(r.version));
    return r;
  }

  @RequirePermission("attendance.read")
  @ApiDoc({ summary: "A student's attendance between two dates, with totals", query: StudentAttendanceQuery })
  @Get("students/:id/attendance")
  forStudent(@Access() access: AccessContext, @Param("id") id: string, @Query() query: unknown) {
    const studentId = parse(Uuid, id);
    const q = parse(StudentAttendanceQuery, query);
    return this.attendance.forStudent(access, studentId, q.from, q.to);
  }

  // ---- offline attendance (ATT-007) --------------------------------------------------------------

  @RequireAnyPermission("attendance.write", "attendance.write_assigned")
  @ApiDoc({
    summary: "Registers you may mark from today up to 7 days ahead, for use without a connection",
    query: OfflinePackQuery,
  })
  @Get("attendance/offline-pack")
  offlinePack(@Access() access: AccessContext, @Query() query: unknown) {
    return this.attendance.offlinePack(access, parse(OfflinePackQuery, query).days);
  }

  @RequireAnyPermission("attendance.write", "attendance.write_assigned")
  @ApiDoc({
    summary: "Send marks recorded on a device; safe to repeat (one result per clientUuid)",
    body: SyncBody,
  })
  @Post("attendance/sync")
  @HttpCode(200)
  sync(@Access() access: AccessContext, @Body() body: unknown, @Meta() meta: RequestMeta) {
    return this.attendance.sync(access, parse(SyncBody, body), meta);
  }

  @RequirePermission("attendance.correct")
  @ApiDoc({ summary: "Synced marks held for review", query: SyncReviewsQuery })
  @Get("attendance/sync-reviews")
  syncReviews(@Access() access: AccessContext, @Query() query: unknown) {
    return this.attendance.syncReviews(access, parse(SyncReviewsQuery, query).status);
  }

  @RequirePermission("attendance.correct")
  @ApiDoc({
    summary: "Apply (as a correction) or dismiss a held mark, with a reason",
    body: ResolveReviewBody,
  })
  @Post("attendance/sync-reviews/:id/resolve")
  @HttpCode(200)
  resolve(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const reviewId = parse(Uuid, id);
    const { action, reason, currentVersion } = parse(ResolveReviewBody, body);
    return this.attendance.resolveReview(access, reviewId, action, reason, currentVersion, meta);
  }
}
