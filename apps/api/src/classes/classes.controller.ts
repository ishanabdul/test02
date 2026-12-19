import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequireAnyPermission, RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  CancelSessionBody,
  CloseClassBody,
  CreateClassBody,
  CreateFacilityBody,
  CreateScheduleBody,
  CreateSessionBody,
  EndScheduleBody,
  GenerateSessionsBody,
  ListClassesQuery,
  ListFacilitiesQuery,
  ListSessionsQuery,
  RescheduleSessionBody,
  SetCoachesBody,
  UpdateClassBody,
  UpdateFacilityBody,
} from "./classes.schemas.js";
import { ClassesService } from "./classes.service.js";

const withEtag = <T extends { version: number }>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller()
export class ClassesController {
  constructor(private readonly classes: ClassesService) {}

  // ---- facilities ----

  @RequirePermission("facility.read")
  @ApiDoc({
    summary: "Facilities (rooms, mats, courts) at branches in your scope",
    query: ListFacilitiesQuery,
  })
  @Get("facilities")
  facilities(@Access() access: AccessContext, @Query() query: unknown) {
    return this.classes.listFacilities(access, parse(ListFacilitiesQuery, query));
  }

  @RequirePermission("facility.write")
  @ApiDoc({ summary: "Add a facility at a branch", body: CreateFacilityBody, status: 201 })
  @Post("facilities")
  async createFacility(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.classes.createFacility(access, parse(CreateFacilityBody, body), meta),
      201,
    );
  }

  @RequirePermission("facility.write")
  @ApiDoc({ summary: "Change or retire a facility", body: UpdateFacilityBody, ifMatch: true })
  @Patch("facilities/:id")
  async updateFacility(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const facilityId = parse(Uuid, id);
    const data = parse(UpdateFacilityBody, body);
    return withEtag(
      res,
      await this.classes.updateFacility(access, facilityId, parseIfMatch(ifMatch), data, meta),
    );
  }

  // ---- classes ----

  @RequireAnyPermission("class.read", "class.read_assigned")
  @ApiDoc({
    summary: "Classes (coaches with class.read_assigned see only their own)",
    query: ListClassesQuery,
  })
  @Get("classes")
  list(@Access() access: AccessContext, @Query() query: unknown) {
    return this.classes.listClasses(access, parse(ListClassesQuery, query));
  }

  @RequireAnyPermission("class.read", "class.read_assigned")
  @ApiDoc({ summary: "A class with its coaches and schedules" })
  @Get("classes/:id")
  async get(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.classes.getClass(access, parse(Uuid, id)));
  }

  @RequirePermission("class.write")
  @ApiDoc({ summary: "Create a class for a programme", body: CreateClassBody, status: 201 })
  @Post("classes")
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(res, await this.classes.createClass(access, parse(CreateClassBody, body), meta), 201);
  }

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Rename, change capacity or move a class to another facility",
    body: UpdateClassBody,
    ifMatch: true,
  })
  @Patch("classes/:id")
  async update(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const data = parse(UpdateClassBody, body);
    return withEtag(res, await this.classes.updateClass(access, classId, parseIfMatch(ifMatch), data, meta));
  }

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Close a class: ends schedules and cancels upcoming sessions",
    body: CloseClassBody,
    ifMatch: true,
  })
  @Post("classes/:id/close")
  @HttpCode(200)
  async close(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const { reason } = parse(CloseClassBody, body);
    return withEtag(res, await this.classes.closeClass(access, classId, parseIfMatch(ifMatch), reason, meta));
  }

  @RequirePermission("class.write")
  @ApiDoc({ summary: "Reopen a closed class", ifMatch: true })
  @Post("classes/:id/reopen")
  @HttpCode(200)
  async reopen(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    return withEtag(res, await this.classes.reopenClass(access, classId, parseIfMatch(ifMatch), meta));
  }

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Replace the class's coaches (applies to upcoming sessions)",
    body: SetCoachesBody,
    ifMatch: true,
  })
  @Put("classes/:id/coaches")
  async coaches(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const { coaches } = parse(SetCoachesBody, body);
    return withEtag(
      res,
      await this.classes.setCoaches(access, classId, parseIfMatch(ifMatch), coaches, meta),
    );
  }

  // ---- schedules and sessions ----

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Add a weekly time slot and generate its sessions",
    body: CreateScheduleBody,
    status: 201,
  })
  @Post("classes/:id/schedules")
  createSchedule(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const data = parse(CreateScheduleBody, body);
    res.status(201);
    return this.classes.createSchedule(access, classId, data, meta);
  }

  @RequirePermission("class.write")
  @ApiDoc({ summary: "End a weekly time slot; later sessions are cancelled", body: EndScheduleBody })
  @Post("class-schedules/:id/end")
  @HttpCode(200)
  endSchedule(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const scheduleId = parse(Uuid, id);
    const { lastDate, reason } = parse(EndScheduleBody, body);
    return this.classes.endSchedule(access, scheduleId, lastDate, reason, meta);
  }

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Generate sessions from the class's schedules up to a date",
    body: GenerateSessionsBody,
  })
  @Post("classes/:id/sessions/generate")
  @HttpCode(200)
  generate(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const classId = parse(Uuid, id);
    const { until } = parse(GenerateSessionsBody, body);
    return this.classes.generateSessions(access, classId, until, meta);
  }

  @RequirePermission("class.write")
  @ApiDoc({ summary: "Add a one-off session", body: CreateSessionBody, status: 201 })
  @Post("classes/:id/sessions")
  async createSession(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const classId = parse(Uuid, id);
    const data = parse(CreateSessionBody, body);
    return withEtag(res, await this.classes.createSession(access, classId, data, meta), 201);
  }

  @RequireAnyPermission("class.read", "class.read_assigned")
  @ApiDoc({ summary: "Timetable: sessions between two dates (at most 62 days)", query: ListSessionsQuery })
  @Get("sessions")
  sessions(@Access() access: AccessContext, @Query() query: unknown) {
    return this.classes.listSessions(access, parse(ListSessionsQuery, query));
  }

  @RequirePermission("class.write")
  @ApiDoc({ summary: "Cancel a session (kept, with the reason)", body: CancelSessionBody, ifMatch: true })
  @Post("sessions/:id/cancel")
  @HttpCode(200)
  async cancel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sessionId = parse(Uuid, id);
    const { reason } = parse(CancelSessionBody, body);
    return withEtag(
      res,
      await this.classes.cancelSession(access, sessionId, parseIfMatch(ifMatch), reason, meta),
    );
  }

  @RequirePermission("class.write")
  @ApiDoc({
    summary: "Move a session to another date or time",
    body: RescheduleSessionBody,
    ifMatch: true,
    status: 201,
  })
  @Post("sessions/:id/reschedule")
  async reschedule(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const sessionId = parse(Uuid, id);
    const data = parse(RescheduleSessionBody, body);
    return withEtag(
      res,
      await this.classes.rescheduleSession(access, sessionId, parseIfMatch(ifMatch), data, meta),
      201,
    );
  }
}
