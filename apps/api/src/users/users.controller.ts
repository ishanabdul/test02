import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import {
  AssignRoleBody,
  CreateRoleBody,
  CreateUserBody,
  ReasonBody,
  UpdateRoleBody,
  UsersService,
} from "./users.service.js";
import { ApiDoc } from "../openapi/doc.js";

// Cache-Control: no-store on responses that carry a temporary password.
const noStore = (res: Response) => res.setHeader("Cache-Control", "no-store");

@Controller()
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "List user accounts" })
  @Get("users")
  async list(@Access() access: AccessContext) {
    return { data: await this.users.list(access) };
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Get a user account with role assignments" })
  @Get("users/:id")
  get(@Access() access: AccessContext, @Param("id") id: string) {
    return this.users.get(access, parse(Uuid, id));
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({
    summary: "Create a user account (returns a one-time temporary password)",
    body: CreateUserBody,
    status: 201,
  })
  @Post("users")
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const r = await this.users.create(access, parse(CreateUserBody, body), meta);
    noStore(res.status(201));
    return r;
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Disable a user account", body: ReasonBody })
  @Post("users/:id/disable")
  @HttpCode(200)
  disable(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const userId = parse(Uuid, id);
    return this.users.setStatus(access, userId, "disabled", parse(ReasonBody, body).reason, meta);
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Re-enable a user account", body: ReasonBody })
  @Post("users/:id/enable")
  @HttpCode(200)
  enable(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const userId = parse(Uuid, id);
    return this.users.setStatus(access, userId, "active", parse(ReasonBody, body).reason, meta);
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Reset a password (returns a one-time temporary password)", body: ReasonBody })
  @Post("users/:id/reset-password")
  @HttpCode(200)
  async resetPassword(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userId = parse(Uuid, id);
    const r = await this.users.resetPassword(access, userId, parse(ReasonBody, body).reason, meta);
    noStore(res);
    return r;
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Grant a role at a branch or organisation-wide", body: AssignRoleBody, status: 201 })
  @Post("users/:id/role-assignments")
  async assignRole(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const userId = parse(Uuid, id);
    const r = await this.users.assignRole(access, userId, parse(AssignRoleBody, body), meta);
    res.status(201);
    return r;
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "Revoke a role assignment", body: ReasonBody })
  @Post("role-assignments/:id/revoke")
  @HttpCode(200)
  revokeRole(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const assignmentId = parse(Uuid, id);
    return this.users.revokeRole(access, assignmentId, parse(ReasonBody, body).reason, meta);
  }

  @RequirePermission("security.users.manage")
  @ApiDoc({ summary: "List roles and their permissions" })
  @Get("roles")
  async roles(@Access() access: AccessContext) {
    return { data: await this.users.listRoles(access) };
  }

  @RequirePermission("security.roles.manage")
  @ApiDoc({ summary: "Create a custom role", body: CreateRoleBody, status: 201 })
  @Post("roles")
  async createRole(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const role = await this.users.createRole(access, parse(CreateRoleBody, body), meta);
    res.status(201).setHeader("ETag", etag(role.version));
    return role;
  }

  @RequirePermission("security.roles.manage")
  @ApiDoc({ summary: "Update a custom role", body: UpdateRoleBody, ifMatch: true })
  @Patch("roles/:id")
  async updateRole(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const roleId = parse(Uuid, id);
    const data = parse(UpdateRoleBody, body);
    const role = await this.users.updateRole(access, roleId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(role.version));
    return role;
  }
}
