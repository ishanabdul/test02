import { Injectable } from "@nestjs/common";
import type { z } from "zod";
import { type AccessContext, branchWhere } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { Activity, AgeGroup, Level, Programme, StudentRank } from "../generated/prisma/client.js";
import type {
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
} from "./catalogue.schemas.js";

const levelDto = (l: Level) => ({
  id: l.id,
  activityId: l.activityId,
  name: l.name,
  sortOrder: l.sortOrder,
  isActive: l.isActive,
  version: l.version,
});

const activityDto = (a: Activity, levels: Level[] = []) => ({
  id: a.id,
  name: a.name,
  isActive: a.isActive,
  version: a.version,
  levels: levels.map(levelDto),
});

const ageGroupDto = (g: AgeGroup) => ({
  id: g.id,
  name: g.name,
  minAge: g.minAge,
  maxAge: g.maxAge,
  isActive: g.isActive,
  version: g.version,
});

const programmeDto = (p: Programme) => ({
  id: p.id,
  branchId: p.branchId,
  activityId: p.activityId,
  levelId: p.levelId,
  ageGroupId: p.ageGroupId,
  name: p.name,
  description: p.description,
  isActive: p.isActive,
  version: p.version,
});

const rankDto = (r: StudentRank & { level?: Level; activity?: Activity }) => ({
  id: r.id,
  studentId: r.studentId,
  activityId: r.activityId,
  activityName: r.activity?.name,
  levelId: r.levelId,
  levelName: r.level?.name,
  levelSortOrder: r.level?.sortOrder,
  awardedOn: dateOnly(r.awardedOn)!,
  branchId: r.branchId,
  notes: r.notes,
  recordedAt: r.recordedAt.toISOString(),
  voidedAt: r.voidedAt?.toISOString() ?? null,
  voidReason: r.voidReason,
});

/**
 * Academy catalogue (ACT-001..003). Activities, levels and age groups are organisation-wide data:
 * reading needs programme.read anywhere, changing needs programme.write organisation-wide.
 * Programmes belong to a branch: programme.write at that branch. Rank awards need rank.award at the
 * branch where the rank is awarded and visibility of the student (OD-005, OD-032).
 */
@Injectable()
export class CatalogueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ---- activities and levels ---------------------------------------------------------------------

  async listActivities(access: AccessContext, q: z.infer<typeof ListCatalogueQuery>) {
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.activity.findMany({
        where: q.status === "all" ? {} : { isActive: true },
        include: {
          levels: {
            where: q.status === "all" ? {} : { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
          },
        },
        orderBy: { name: "asc" },
      });
      return { data: rows.map((a) => activityDto(a, a.levels)) };
    });
  }

  async createActivity(access: AccessContext, body: z.infer<typeof CreateActivityBody>, meta: RequestMeta) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      await this.uniqueName(
        tx.activity.findFirst({ where: { name: { equals: body.name, mode: "insensitive" } } }),
      );
      const a = await tx.activity.create({
        data: { name: body.name, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(tx, access, meta, "activity.created", "activity", a.id, null, activityDto(a));
      return activityDto(a);
    });
  }

  async updateActivity(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateActivityBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      await lockVersion(tx, "activities", id, version, "Activity");
      const before = await tx.activity.findUniqueOrThrow({ where: { id } });
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase())
        await this.uniqueName(
          tx.activity.findFirst({
            where: { name: { equals: body.name, mode: "insensitive" }, id: { not: id } },
          }),
        );
      const after = await tx.activity.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "activity.updated",
        "activity",
        id,
        activityDto(before),
        activityDto(after),
      );
      return activityDto(after);
    });
  }

  async createLevel(
    access: AccessContext,
    activityId: string,
    body: z.infer<typeof CreateLevelBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      // Lock the activity so two new levels cannot take the same default position.
      const found = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM activities WHERE id = ${activityId}::uuid FOR UPDATE`;
      if (!found[0]) throw Problems.notFound("Activity");
      const siblings = await tx.level.findMany({
        where: { activityId },
        select: { name: true, sortOrder: true },
      });
      if (siblings.some((l) => l.name.toLowerCase() === body.name.toLowerCase()))
        throw Problems.conflict("NAME_TAKEN", "This activity already has a level with that name");
      const sortOrder =
        body.sortOrder ?? (siblings.length ? Math.max(...siblings.map((l) => l.sortOrder)) + 1 : 0);
      const l = await tx.level.create({
        data: { activityId, name: body.name, sortOrder, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(tx, access, meta, "level.created", "activity", activityId, null, levelDto(l));
      return levelDto(l);
    });
  }

  async updateLevel(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateLevelBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      await lockVersion(tx, "levels", id, version, "Level");
      const before = await tx.level.findUniqueOrThrow({ where: { id } });
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase()) {
        const clash = await tx.level.findFirst({
          where: {
            activityId: before.activityId,
            name: { equals: body.name, mode: "insensitive" },
            id: { not: id },
          },
        });
        if (clash) throw Problems.conflict("NAME_TAKEN", "This activity already has a level with that name");
      }
      const after = await tx.level.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "level.updated",
        "activity",
        before.activityId,
        levelDto(before),
        levelDto(after),
      );
      return levelDto(after);
    });
  }

  // ---- age groups --------------------------------------------------------------------------------

  async listAgeGroups(access: AccessContext, q: z.infer<typeof ListCatalogueQuery>) {
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.ageGroup.findMany({
        where: q.status === "all" ? {} : { isActive: true },
        orderBy: [{ minAge: { sort: "asc", nulls: "first" } }, { name: "asc" }],
      });
      return { data: rows.map(ageGroupDto) };
    });
  }

  async createAgeGroup(access: AccessContext, body: z.infer<typeof CreateAgeGroupBody>, meta: RequestMeta) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      await this.uniqueName(
        tx.ageGroup.findFirst({ where: { name: { equals: body.name, mode: "insensitive" } } }),
      );
      const g = await tx.ageGroup.create({
        data: { ...body, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(tx, access, meta, "age_group.created", "age_group", g.id, null, ageGroupDto(g));
      return ageGroupDto(g);
    });
  }

  async updateAgeGroup(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateAgeGroupBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("programme.write");
    return this.prisma.scoped(access, async (tx) => {
      await lockVersion(tx, "age_groups", id, version, "Age group");
      const before = await tx.ageGroup.findUniqueOrThrow({ where: { id } });
      const min = body.minAge !== undefined ? body.minAge : before.minAge;
      const max = body.maxAge !== undefined ? body.maxAge : before.maxAge;
      if (min !== null && max !== null && min > max)
        throw Problems.validation([{ path: "maxAge", message: "Minimum age must not be above maximum age" }]);
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase())
        await this.uniqueName(
          tx.ageGroup.findFirst({
            where: { name: { equals: body.name, mode: "insensitive" }, id: { not: id } },
          }),
        );
      const after = await tx.ageGroup.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "age_group.updated",
        "age_group",
        id,
        ageGroupDto(before),
        ageGroupDto(after),
      );
      return ageGroupDto(after);
    });
  }

  // ---- programmes --------------------------------------------------------------------------------

  async listProgrammes(access: AccessContext, q: z.infer<typeof ListProgrammesQuery>, requested?: string[]) {
    const scope = access.resolveBranchFilter("programme.read", requested);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.programme.findMany({
        where: {
          ...branchWhere(scope),
          ...(q.activityId ? { activityId: q.activityId } : {}),
          ...(q.status === "all" ? {} : { isActive: q.status === "active" }),
        },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      });
      return { data: rows.map(programmeDto) };
    });
  }

  async createProgramme(access: AccessContext, body: z.infer<typeof CreateProgrammeBody>, meta: RequestMeta) {
    if (!access.can("programme.write", body.branchId))
      throw access.can("programme.read", body.branchId) ? Problems.forbidden() : Problems.notFound("Branch");
    return this.prisma.scoped(access, async (tx) => {
      await assertBranchActive(tx, body.branchId);
      await this.checkRefs(tx, body.activityId, body.levelId, body.ageGroupId);
      const clash = await tx.programme.findFirst({
        where: { branchId: body.branchId, name: { equals: body.name, mode: "insensitive" } },
      });
      if (clash) throw Problems.conflict("NAME_TAKEN", "This branch already has a programme with that name");
      const p = await tx.programme.create({
        data: { ...body, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "programme.created",
        "programme",
        p.id,
        null,
        programmeDto(p),
        p.branchId,
      );
      return programmeDto(p);
    });
  }

  async updateProgramme(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateProgrammeBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.programme.findUnique({ where: { id } });
      if (!before || !access.can("programme.read", before.branchId)) throw Problems.notFound("Programme");
      access.requireAt("programme.write", before.branchId);
      await lockVersion(tx, "programmes", id, version, "Programme");
      const levelId = body.levelId !== undefined ? body.levelId : before.levelId;
      const ageGroupId = body.ageGroupId !== undefined ? body.ageGroupId : before.ageGroupId;
      if (body.levelId !== undefined || body.ageGroupId !== undefined || body.isActive)
        await this.checkRefs(
          tx,
          before.activityId,
          levelId ?? null,
          ageGroupId ?? null,
          body.isActive !== true,
        );
      if (body.isActive) await assertBranchActive(tx, before.branchId);
      if (body.name && body.name.toLowerCase() !== before.name.toLowerCase()) {
        const clash = await tx.programme.findFirst({
          where: {
            branchId: before.branchId,
            name: { equals: body.name, mode: "insensitive" },
            id: { not: id },
          },
        });
        if (clash)
          throw Problems.conflict("NAME_TAKEN", "This branch already has a programme with that name");
      }
      const after = await tx.programme.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.log(
        tx,
        access,
        meta,
        "programme.updated",
        "programme",
        id,
        programmeDto(before),
        programmeDto(after),
        after.branchId,
      );
      return programmeDto(after);
    });
  }

  // ---- ranks -------------------------------------------------------------------------------------

  async listRanks(access: AccessContext, studentId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({
        where: { id: studentId },
        select: { registeredBranchId: true },
      });
      if (!s || !access.can("student.read", s.registeredBranchId)) throw Problems.notFound("Student");
      const rows = await tx.studentRank.findMany({
        where: { studentId },
        include: { level: true, activity: true },
        orderBy: [{ awardedOn: "desc" }, { recordedAt: "desc" }],
      });
      // Current rank per activity: the latest award that has not been voided.
      const current = new Map<string, ReturnType<typeof rankDto>>();
      for (const r of rows)
        if (!r.voidedAt && !current.has(r.activityId)) current.set(r.activityId, rankDto(r));
      return { current: [...current.values()], history: rows.map(rankDto) };
    });
  }

  async awardRank(
    access: AccessContext,
    studentId: string,
    body: z.infer<typeof AwardRankBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({ where: { id: studentId } });
      if (
        !s ||
        !(access.can("student.read", s.registeredBranchId) || access.can("rank.award", s.registeredBranchId))
      )
        throw Problems.notFound("Student");
      const branchId = body.branchId ?? s.registeredBranchId;
      access.requireAt("rank.award", branchId);
      if (s.status !== "active")
        throw Problems.conflict("STUDENT_WITHDRAWN", "Reactivate the student before recording a rank");
      const level = await tx.level.findUnique({ where: { id: body.levelId }, include: { activity: true } });
      if (!level || level.activityId !== body.activityId)
        throw Problems.validation([{ path: "levelId", message: "Choose a level of the selected activity" }]);
      if (!level.isActive || !level.activity.isActive)
        throw Problems.business("CATALOGUE_INACTIVE", "This activity or level is no longer in use");
      const r = await tx.studentRank.create({
        data: {
          studentId,
          activityId: body.activityId,
          levelId: body.levelId,
          awardedOn: toDate(body.awardedOn),
          branchId,
          notes: body.notes,
          recordedBy: access.userId,
        },
        include: { level: true, activity: true },
      });
      await this.log(
        tx,
        access,
        meta,
        "student.rank.awarded",
        "student",
        studentId,
        null,
        rankDto(r),
        branchId,
      );
      return rankDto(r);
    });
  }

  async voidRank(access: AccessContext, id: string, reason: string, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM student_ranks WHERE id = ${id}::uuid FOR UPDATE`;
      const r = locked[0]
        ? await tx.studentRank.findUnique({ where: { id }, include: { student: true } })
        : null;
      if (
        !r ||
        !(access.can("student.read", r.student.registeredBranchId) || access.can("rank.award", r.branchId))
      )
        throw Problems.notFound("Rank award");
      access.requireAt("rank.award", r.branchId);
      if (r.voidedAt) throw Problems.conflict("RANK_ALREADY_VOIDED", "This rank award is already voided");
      const after = await tx.studentRank.update({
        where: { id },
        data: { voidedAt: new Date(), voidedBy: access.userId, voidReason: reason },
        include: { level: true, activity: true },
      });
      await this.log(
        tx,
        access,
        meta,
        "student.rank.voided",
        "student",
        r.studentId,
        null,
        rankDto(after),
        r.branchId,
        reason,
      );
      return rankDto(after);
    });
  }

  // ---- helpers -----------------------------------------------------------------------------------

  private async checkRefs(
    tx: Tx,
    activityId: string,
    levelId: string | null,
    ageGroupId: string | null,
    allowInactive = false,
  ) {
    const a = await tx.activity.findUnique({ where: { id: activityId } });
    if (!a) throw Problems.validation([{ path: "activityId", message: "Unknown activity" }]);
    if (!a.isActive && !allowInactive)
      throw Problems.business("CATALOGUE_INACTIVE", "This activity is no longer in use");
    if (levelId) {
      const l = await tx.level.findUnique({ where: { id: levelId } });
      if (!l || l.activityId !== activityId)
        throw Problems.validation([{ path: "levelId", message: "Choose a level of the selected activity" }]);
    }
    if (ageGroupId && !(await tx.ageGroup.findUnique({ where: { id: ageGroupId }, select: { id: true } })))
      throw Problems.validation([{ path: "ageGroupId", message: "Unknown age group" }]);
  }

  private async uniqueName(existing: Promise<unknown>) {
    if (await existing) throw Problems.conflict("NAME_TAKEN", "That name is already in use");
  }

  private log(
    tx: Tx,
    access: AccessContext,
    meta: RequestMeta,
    action: string,
    entity: string,
    entityId: string,
    before: unknown,
    after: unknown,
    branchId: string | null = null,
    reason: string | null = null,
  ) {
    return this.audit.record(tx, {
      actorUserId: access.userId,
      branchId,
      action,
      entity,
      entityId,
      before: before ?? undefined,
      after,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
