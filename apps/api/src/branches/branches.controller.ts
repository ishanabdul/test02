import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { BranchIdsQuery, Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import {
  BranchesService,
  CreateBranchBody,
  DeactivateBody,
  ListBranchesQuery,
  UpdateBranchBody,
} from "./branches.service.js";

const ListQuery = ListBranchesQuery.extend({ branchId: BranchIdsQuery });

@Controller("branches")
export class BranchesController {
  constructor(private readonly branches: BranchesService) {}

  @RequirePermission("branch.read")
  @Get()
  async list(@Access() access: AccessContext, @Query() query: unknown) {
    const q = parse(ListQuery, query);
    return { data: await this.branches.list(access, q, q.branchId) };
  }

  @RequirePermission("branch.read")
  @Get(":id")
  async get(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = await this.branches.get(access, parse(Uuid, id));
    res.setHeader("ETag", etag(b.version));
    return b;
  }

  @RequirePermission("branch.create")
  @Post()
  async create(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const b = await this.branches.create(access, parse(CreateBranchBody, body), meta);
    res.status(201).setHeader("ETag", etag(b.version)).setHeader("Location", `/api/v1/branches/${b.id}`);
    return b;
  }

  @RequirePermission("branch.update")
  @Patch(":id")
  async update(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const branchId = parse(Uuid, id);
    const data = parse(UpdateBranchBody, body);
    const b = await this.branches.update(access, branchId, parseIfMatch(ifMatch), data, meta);
    res.setHeader("ETag", etag(b.version));
    return b;
  }

  @RequirePermission("branch.activate")
  @Post(":id/deactivate")
  @HttpCode(200)
  async deactivate(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const branchId = parse(Uuid, id);
    const { reason } = parse(DeactivateBody, body);
    const b = await this.branches.setActive(access, branchId, parseIfMatch(ifMatch), false, reason, meta);
    res.setHeader("ETag", etag(b.version));
    return b;
  }

  @RequirePermission("branch.activate")
  @Post(":id/activate")
  @HttpCode(200)
  async activate(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const branchId = parse(Uuid, id);
    parse(z.strictObject({}).optional(), body ?? undefined);
    const b = await this.branches.setActive(access, branchId, parseIfMatch(ifMatch), true, null, meta);
    res.setHeader("ETag", etag(b.version));
    return b;
  }
}
