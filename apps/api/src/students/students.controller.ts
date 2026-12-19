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
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { BranchIdsQuery, Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  ConsentBody,
  CreateStudentBody,
  EmergencyContactBody,
  LinkGuardianBody,
  ListGuardiansQuery,
  ListStudentsQuery,
  MedicalBody,
  StatusChangeBody,
  UpdateEmergencyContactBody,
  UpdateGuardianBody,
  UpdateLinkBody,
  UpdateStudentBody,
} from "./students.schemas.js";
import { StudentsService } from "./students.service.js";

const ListQuery = ListStudentsQuery.extend({ branchId: BranchIdsQuery });

/** Medical If-Match: "0" when no medical record exists yet. */
function parseMedicalIfMatch(header: string | undefined): number {
  if (header && /^(?:W\/)?"0"$/.test(header.trim())) return 0;
  return parseIfMatch(header);
}

@Controller()
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @RequirePermission("student.read")
  @ApiDoc({ summary: "List students registered at branches in your scope", query: ListQuery })
  @Get("students")
  async list(@Access() access: AccessContext, @Query() query: unknown) {
    const q = parse(ListQuery, query);
    return this.students.list(access, q, q.branchId);
  }

  @RequirePermission("student.read")
  @ApiDoc({ summary: "Get a student with guardians, emergency contacts and status history" })
  @Get("students/:id")
  async get(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.students.get(access, parse(Uuid, id));
    res.setHeader("ETag", etag(s.version));
    return s;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Register a student (409 POSSIBLE_DUPLICATE lists matches; resend with confirmNotDuplicate)",
    body: CreateStudentBody,
    status: 201,
  })
  @Post("students")
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const s = await this.students.create(access, parse(CreateStudentBody, body), meta);
    res.status(201).setHeader("ETag", etag(s.version)).setHeader("Location", `/api/v1/students/${s.id}`);
    return s;
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "Update student details", body: UpdateStudentBody, ifMatch: true })
  @Patch("students/:id")
  async update(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const data = parse(UpdateStudentBody, body);
    const s = await this.students.update(access, studentId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(s.version));
    return s;
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "Withdraw a student (keeps all history)", body: StatusChangeBody, ifMatch: true })
  @Post("students/:id/withdraw")
  @HttpCode(200)
  async withdraw(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const { reason } = parse(StatusChangeBody, body);
    const s = await this.students.setStatus(
      access,
      studentId,
      parseIfMatch(ifMatch),
      "withdrawn",
      reason,
      meta,
    );
    res.setHeader("ETag", etag(s.version));
    return s;
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "Reactivate a withdrawn student", body: StatusChangeBody, ifMatch: true })
  @Post("students/:id/reactivate")
  @HttpCode(200)
  async reactivate(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const { reason } = parse(StatusChangeBody, body);
    const s = await this.students.setStatus(access, studentId, parseIfMatch(ifMatch), "active", reason, meta);
    res.setHeader("ETag", etag(s.version));
    return s;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Record guardian consent for keeping the student's data",
    body: ConsentBody,
    ifMatch: true,
  })
  @Post("students/:id/consent")
  @HttpCode(200)
  async consent(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const data = parse(ConsentBody, body);
    const s = await this.students.recordConsent(access, studentId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(s.version));
    return s;
  }

  @RequirePermission("student.medical.read")
  @ApiDoc({ summary: "Medical and safety information (restricted permission)" })
  @Get("students/:id/medical")
  async medical(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const m = await this.students.getMedical(access, parse(Uuid, id));
    res.setHeader("ETag", etag(m.version)).setHeader("Cache-Control", "no-store");
    return m;
  }

  @RequirePermission("student.medical.read")
  @ApiDoc({
    summary: 'Save medical and safety information (If-Match "0" when none exists; also needs student.write)',
    body: MedicalBody,
    ifMatch: true,
  })
  @Put("students/:id/medical")
  async putMedical(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const data = parse(MedicalBody, body);
    const m = await this.students.putMedical(access, studentId, parseMedicalIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(m.version)).setHeader("Cache-Control", "no-store");
    return m;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Link a guardian to a student (existing guardianId, or a new guardian)",
    body: LinkGuardianBody,
    status: 201,
  })
  @Post("students/:id/guardians")
  async linkGuardian(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const link = await this.students.linkGuardian(access, studentId, parse(LinkGuardianBody, body), meta);
    res.status(201).setHeader("ETag", etag(link.version));
    return link;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Change a guardian link (relationship, primary/billing/emergency/pickup)",
    body: UpdateLinkBody,
    ifMatch: true,
  })
  @Patch("guardian-links/:id")
  async updateLink(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const linkId = parse(Uuid, id);
    const data = parse(UpdateLinkBody, body);
    const l = await this.students.updateLink(access, linkId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(l.version));
    return l;
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "End a guardian link (kept as history)", body: StatusChangeBody, ifMatch: true })
  @Post("guardian-links/:id/end")
  @HttpCode(200)
  async endLink(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const linkId = parse(Uuid, id);
    const { reason } = parse(StatusChangeBody, body);
    const l = await this.students.endLink(access, linkId, parseIfMatch(ifMatch), reason, meta);
    res.setHeader("ETag", etag(l.version));
    return l;
  }

  @RequirePermission("student.read")
  @ApiDoc({
    summary: "Find guardians by phone or name (to link siblings to the same guardian)",
    query: ListGuardiansQuery,
  })
  @Get("guardians")
  async guardians(@Access() access: AccessContext, @Query() query: unknown) {
    return this.students.listGuardians(access, parse(ListGuardiansQuery, query));
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "Update a guardian's contact details", body: UpdateGuardianBody, ifMatch: true })
  @Patch("guardians/:id")
  async updateGuardian(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const guardianId = parse(Uuid, id);
    const data = parse(UpdateGuardianBody, body);
    const g = await this.students.updateGuardian(access, guardianId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(g.version));
    return g;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Add an emergency contact who is not a guardian",
    body: EmergencyContactBody,
    status: 201,
  })
  @Post("students/:id/emergency-contacts")
  async addContact(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    const c = await this.students.addContact(access, studentId, parse(EmergencyContactBody, body), meta);
    res.status(201).setHeader("ETag", etag(c.version));
    return c;
  }

  @RequirePermission("student.write")
  @ApiDoc({ summary: "Update an emergency contact", body: UpdateEmergencyContactBody, ifMatch: true })
  @Patch("emergency-contacts/:id")
  async updateContact(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const contactId = parse(Uuid, id);
    const data = parse(UpdateEmergencyContactBody, body);
    const c = await this.students.updateContact(access, contactId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(c.version));
    return c;
  }

  @RequirePermission("student.write")
  @ApiDoc({
    summary: "Remove an emergency contact (kept as inactive history)",
    body: StatusChangeBody,
    ifMatch: true,
  })
  @Post("emergency-contacts/:id/remove")
  @HttpCode(200)
  async removeContact(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const contactId = parse(Uuid, id);
    const { reason } = parse(StatusChangeBody, body);
    const c = await this.students.updateContact(
      access,
      contactId,
      parseIfMatch(ifMatch),
      { isActive: false },
      meta,
      reason,
    );
    res.setHeader("ETag", etag(c.version));
    return c;
  }
}
