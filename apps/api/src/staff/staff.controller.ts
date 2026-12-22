import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { BranchIdsQuery, Limit, Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import {
  AssignmentBody,
  CreateEmployeeBody,
  EndAssignmentBody,
  StaffService,
  UpdateAssignmentBody,
  UpdateEmployeeBody,
} from "./staff.service.js";
import { ApiDoc } from "../openapi/doc.js";

const ListEmployeesQuery = z.object({
  branchId: BranchIdsQuery,
  status: z.enum(["active", "inactive"]).optional(),
  limit: Limit,
  cursor: Uuid.optional(),
});

const BranchStaffQuery = z.object({ includeEnded: z.enum(["true", "false"]).default("false") });

@Controller()
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @RequirePermission("employee.read")
  @ApiDoc({ summary: "List employees visible to you", query: ListEmployeesQuery })
  @Get("employees")
  list(@Access() access: AccessContext, @Query() query: unknown) {
    return this.staff.listEmployees(access, parse(ListEmployeesQuery, query));
  }

  @RequirePermission("employee.read")
  @ApiDoc({ summary: "Get an employee with assignments" })
  @Get("employees/:id")
  async get(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const e = await this.staff.getEmployee(access, parse(Uuid, id));
    res.setHeader("ETag", etag(e.version));
    return e;
  }

  @RequirePermission("employee.write")
  @ApiDoc({
    summary: "Create an employee with a first branch assignment",
    body: CreateEmployeeBody,
    status: 201,
  })
  @Post("employees")
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const e = await this.staff.createEmployee(access, parse(CreateEmployeeBody, body), meta);
    res.status(201).setHeader("ETag", etag(e.version)).setHeader("Location", `/api/v1/employees/${e.id}`);
    return e;
  }

  @RequirePermission("employee.write")
  @ApiDoc({ summary: "Update an employee", body: UpdateEmployeeBody, ifMatch: true })
  @Patch("employees/:id")
  async update(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const employeeId = parse(Uuid, id);
    const data = parse(UpdateEmployeeBody, body);
    const e = await this.staff.updateEmployee(access, employeeId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(e.version));
    return e;
  }

  @RequirePermission("branch.staff.assign")
  @ApiDoc({ summary: "Assign an employee to a branch", body: AssignmentBody, status: 201 })
  @Post("employees/:id/assignments")
  async assign(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const employeeId = parse(Uuid, id);
    const a = await this.staff.addAssignment(access, employeeId, parse(AssignmentBody, body), meta);
    res.status(201).setHeader("ETag", etag(a.version));
    return a;
  }

  @RequirePermission("branch.staff.assign")
  @ApiDoc({ summary: "Update a branch assignment", body: UpdateAssignmentBody, ifMatch: true })
  @Patch("employee-assignments/:id")
  async updateAssignment(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const assignmentId = parse(Uuid, id);
    const data = parse(UpdateAssignmentBody, body);
    const a = await this.staff.updateAssignment(access, assignmentId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(a.version));
    return a;
  }

  @RequirePermission("branch.staff.assign")
  @ApiDoc({ summary: "End a branch assignment (kept as history)", body: EndAssignmentBody, ifMatch: true })
  @Post("employee-assignments/:id/end")
  @HttpCode(200)
  async endAssignment(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const assignmentId = parse(Uuid, id);
    const data = parse(EndAssignmentBody, body);
    const a = await this.staff.endAssignment(access, assignmentId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(a.version));
    return a;
  }

  @RequirePermission("employee.read")
  @ApiDoc({ summary: "Staff assigned to a branch", query: BranchStaffQuery })
  @Get("branches/:id/staff")
  async branchStaff(@Access() access: AccessContext, @Param("id") id: string, @Query() query: unknown) {
    const branchId = parse(Uuid, id);
    const q = parse(BranchStaffQuery, query);
    return { data: await this.staff.branchStaff(access, branchId, q.includeEnded === "true") };
  }
}
