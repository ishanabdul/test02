import { Body, Controller, Get, Headers, HttpCode, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Access, Meta } from "../common/request.decorators.js";
import { BranchIdsQuery, Uuid } from "../common/schemas.js";
import { etag, parse, parseIfMatch } from "../common/validation.js";
import { ApiDoc } from "../openapi/doc.js";
import {
  AwardRankBody,
  CreateActivityBody,
  CreateAgeGroupBody,
  CreateLevelBody,
  CreateProgrammeBody,
  ListCatalogueQuery,
  ListProgrammesQuery,
  UpdateActivityBody,
  UpdateAgeGroupBody,
  UpdateLevelBody,
  UpdateProgrammeBody,
  VoidRankBody,
} from "./catalogue.schemas.js";
import { CatalogueService } from "./catalogue.service.js";

const ProgrammesQuery = ListProgrammesQuery.extend({ branchId: BranchIdsQuery });

type Versioned = { version: number };
const withEtag = <T extends Versioned>(res: Response, v: T, status?: number) => {
  if (status) res.status(status);
  res.setHeader("ETag", etag(v.version));
  return v;
};

@Controller()
export class CatalogueController {
  constructor(private readonly catalogue: CatalogueService) {}

  @RequirePermission("programme.read")
  @ApiDoc({
    summary: "Activities with their levels (organisation-wide catalogue)",
    query: ListCatalogueQuery,
  })
  @Get("activities")
  activities(@Access() access: AccessContext, @Query() query: unknown) {
    return this.catalogue.listActivities(access, parse(ListCatalogueQuery, query));
  }

  @RequirePermission("programme.write")
  @ApiDoc({
    summary: "Add an activity (organisation-wide programme.write)",
    body: CreateActivityBody,
    status: 201,
  })
  @Post("activities")
  async createActivity(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.catalogue.createActivity(access, parse(CreateActivityBody, body), meta),
      201,
    );
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Rename or (de)activate an activity", body: UpdateActivityBody, ifMatch: true })
  @Patch("activities/:id")
  async updateActivity(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const activityId = parse(Uuid, id);
    const data = parse(UpdateActivityBody, body);
    return withEtag(
      res,
      await this.catalogue.updateActivity(access, activityId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Add a level (e.g. a belt) to an activity", body: CreateLevelBody, status: 201 })
  @Post("activities/:id/levels")
  async createLevel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const activityId = parse(Uuid, id);
    return withEtag(
      res,
      await this.catalogue.createLevel(access, activityId, parse(CreateLevelBody, body), meta),
      201,
    );
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Rename, reorder or (de)activate a level", body: UpdateLevelBody, ifMatch: true })
  @Patch("levels/:id")
  async updateLevel(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const levelId = parse(Uuid, id);
    const data = parse(UpdateLevelBody, body);
    return withEtag(
      res,
      await this.catalogue.updateLevel(access, levelId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("programme.read")
  @ApiDoc({ summary: "Age groups", query: ListCatalogueQuery })
  @Get("age-groups")
  ageGroups(@Access() access: AccessContext, @Query() query: unknown) {
    return this.catalogue.listAgeGroups(access, parse(ListCatalogueQuery, query));
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Add an age group", body: CreateAgeGroupBody, status: 201 })
  @Post("age-groups")
  async createAgeGroup(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.catalogue.createAgeGroup(access, parse(CreateAgeGroupBody, body), meta),
      201,
    );
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Change an age group", body: UpdateAgeGroupBody, ifMatch: true })
  @Patch("age-groups/:id")
  async updateAgeGroup(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const ageGroupId = parse(Uuid, id);
    const data = parse(UpdateAgeGroupBody, body);
    return withEtag(
      res,
      await this.catalogue.updateAgeGroup(access, ageGroupId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("programme.read")
  @ApiDoc({ summary: "Programmes offered at branches in your scope", query: ProgrammesQuery })
  @Get("programmes")
  programmes(@Access() access: AccessContext, @Query() query: unknown) {
    const q = parse(ProgrammesQuery, query);
    return this.catalogue.listProgrammes(access, q, q.branchId);
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Add a programme at a branch", body: CreateProgrammeBody, status: 201 })
  @Post("programmes")
  async createProgramme(
    @Access() access: AccessContext,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    return withEtag(
      res,
      await this.catalogue.createProgramme(access, parse(CreateProgrammeBody, body), meta),
      201,
    );
  }

  @RequirePermission("programme.write")
  @ApiDoc({ summary: "Change or (de)activate a programme", body: UpdateProgrammeBody, ifMatch: true })
  @Patch("programmes/:id")
  async updateProgramme(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Headers("if-match") ifMatch: string | undefined,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const programmeId = parse(Uuid, id);
    const data = parse(UpdateProgrammeBody, body);
    return withEtag(
      res,
      await this.catalogue.updateProgramme(access, programmeId, parseIfMatch(ifMatch), data, meta),
    );
  }

  @RequirePermission("student.read")
  @ApiDoc({ summary: "A student's current rank per activity and full rank history" })
  @Get("students/:id/ranks")
  ranks(@Access() access: AccessContext, @Param("id") id: string) {
    return this.catalogue.listRanks(access, parse(Uuid, id));
  }

  @RequirePermission("rank.award")
  @ApiDoc({ summary: "Record a rank (belt) award", body: AwardRankBody, status: 201 })
  @Post("students/:id/ranks")
  async awardRank(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
    @Res({ passthrough: true }) res: Response,
  ) {
    const studentId = parse(Uuid, id);
    res.status(201);
    return this.catalogue.awardRank(access, studentId, parse(AwardRankBody, body), meta);
  }

  @RequirePermission("rank.award")
  @ApiDoc({ summary: "Void a rank award recorded in error (kept in history)", body: VoidRankBody })
  @Post("student-ranks/:id/void")
  @HttpCode(200)
  voidRank(
    @Access() access: AccessContext,
    @Param("id") id: string,
    @Body() body: unknown,
    @Meta() meta: RequestMeta,
  ) {
    const rankId = parse(Uuid, id);
    return this.catalogue.voidRank(access, rankId, parse(VoidRankBody, body).reason, meta);
  }
}
