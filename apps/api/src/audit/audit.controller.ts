import { Controller, Get, Query } from "@nestjs/common";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { RequirePermission } from "../access/decorators.js";
import { Access } from "../common/request.decorators.js";
import { BranchIdsQuery, Limit } from "../common/schemas.js";
import { parse } from "../common/validation.js";
import { PrismaService } from "../database/prisma.service.js";
import type { Prisma } from "../generated/prisma/client.js";
import { ApiDoc } from "../openapi/doc.js";

const AuditQuery = z.object({
  branchId: BranchIdsQuery,
  entity: z.string().max(64).optional(),
  entityId: z.string().max(64).optional(),
  action: z.string().max(64).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  limit: Limit,
  cursor: z
    .string()
    .regex(/^\d{1,18}$/)
    .optional(),
});

@Controller("audit-log")
export class AuditController {
  constructor(private readonly prisma: PrismaService) {}

  /** Newest first. Organisation-level entries (no branch) need organisation-wide audit.read. */
  @RequirePermission("audit.read")
  @ApiDoc({ summary: "Audit log, newest first, within your branch scope", query: AuditQuery })
  @Get()
  async list(@Access() access: AccessContext, @Query() query: unknown) {
    const q = parse(AuditQuery, query);
    const scope = access.resolveBranchFilter("audit.read", q.branchId);
    const branchFilter: Prisma.AuditLogWhereInput =
      scope === "all"
        ? q.branchId?.length
          ? { branchId: { in: q.branchId } }
          : {}
        : { branchId: { in: [...scope] } };
    const where: Prisma.AuditLogWhereInput = {
      ...branchFilter,
      ...(q.entity ? { entity: q.entity } : {}),
      ...(q.entityId ? { entityId: q.entityId } : {}),
      ...(q.action ? { action: q.action } : {}),
      ...(q.from || q.to
        ? { at: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lt: new Date(q.to) } : {}) } }
        : {}),
      ...(q.cursor ? { id: { lt: BigInt(q.cursor) } } : {}),
    };
    const rows = await this.prisma.scoped(access, (tx) =>
      tx.auditLog.findMany({ where, orderBy: { id: "desc" }, take: q.limit + 1 }),
    );
    const page = rows.slice(0, q.limit);
    // Actor names for display. Users are never deleted, so every id resolves.
    const actorIds = [...new Set(page.map((r) => r.actorUserId).filter((x): x is string => x !== null))];
    const actors = actorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, fullName: true, email: true },
        })
      : [];
    const byId = new Map(actors.map((a) => [a.id, a]));
    return {
      data: page.map((r) => ({
        ...r,
        id: r.id.toString(),
        at: r.at.toISOString(),
        actor: r.actorUserId ? (byId.get(r.actorUserId) ?? null) : null,
      })),
      nextCursor: rows.length > q.limit ? (page.at(-1)?.id.toString() ?? null) : null,
    };
  }
}
