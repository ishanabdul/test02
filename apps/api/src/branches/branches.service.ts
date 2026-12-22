import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { type AccessContext, branchWhere } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Problems } from "../common/problem.js";
import { IsoDate, Reason, Timezone, dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { Branch } from "../generated/prisma/client.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const BranchFields = {
  name: z.string().trim().min(2).max(120),
  addressLine: optionalText(200),
  city: optionalText(80),
  region: optionalText(80),
  phone: optionalText(32),
  email: z
    .email()
    .max(254)
    .nullish()
    .transform((v) => v?.toLowerCase() ?? null),
  timezone: Timezone,
  openedOn: IsoDate.nullish().transform((v) => v ?? null),
};

export const CreateBranchBody = z.strictObject({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,15}$/, "2–16 letters, digits or dashes"),
  ...BranchFields,
  timezone: Timezone.default("Asia/Dubai"),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .default("AED"),
});

// code and currency are fixed after creation: documents and amounts refer to them.
export const UpdateBranchBody = z
  .strictObject({
    name: BranchFields.name.optional(),
    addressLine: BranchFields.addressLine.optional(),
    city: BranchFields.city.optional(),
    region: BranchFields.region.optional(),
    phone: BranchFields.phone.optional(),
    email: BranchFields.email.optional(),
    timezone: Timezone.optional(),
    openedOn: BranchFields.openedOn.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const DeactivateBody = z.strictObject({ reason: Reason });

export const ListBranchesQuery = z.object({
  status: z.enum(["active", "inactive", "all"]).default("all"),
});

export type BranchDto = ReturnType<typeof toDto>;

export function toDto(b: Branch) {
  return {
    id: b.id,
    code: b.code,
    name: b.name,
    addressLine: b.addressLine,
    city: b.city,
    region: b.region,
    phone: b.phone,
    email: b.email,
    timezone: b.timezone,
    currency: b.currency,
    openedOn: dateOnly(b.openedOn),
    isActive: b.isActive,
    deactivatedAt: b.deactivatedAt?.toISOString() ?? null,
    deactivationReason: b.deactivationReason,
    version: b.version,
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
  };
}

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(access: AccessContext, query: z.infer<typeof ListBranchesQuery>, requested?: string[]) {
    const scope = access.resolveBranchFilter("branch.read", requested);
    const rows = await this.prisma.scoped(access, (tx) =>
      tx.branch.findMany({
        where: {
          ...branchWhere(scope, "id"),
          ...(query.status === "all" ? {} : { isActive: query.status === "active" }),
        },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
      }),
    );
    return rows.map(toDto);
  }

  async get(access: AccessContext, id: string) {
    if (!access.can("branch.read", id)) throw Problems.notFound("Branch");
    const b = await this.prisma.scoped(access, (tx) => tx.branch.findUnique({ where: { id } }));
    if (!b) throw Problems.notFound("Branch");
    return toDto(b);
  }

  async create(access: AccessContext, body: z.infer<typeof CreateBranchBody>, meta: RequestMeta) {
    access.requireOrgWide("branch.create");
    return this.prisma.scoped(access, async (tx) => {
      const existing = await tx.branch.findUnique({ where: { code: body.code }, select: { id: true } });
      if (existing) throw Problems.conflict("BRANCH_CODE_TAKEN", "Branch code already in use");
      const b = await tx.branch.create({
        data: {
          ...body,
          openedOn: body.openedOn ? toDate(body.openedOn) : null,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: b.id,
        action: "branch.created",
        entity: "branch",
        entityId: b.id,
        after: toDto(b),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return toDto(b);
    });
  }

  async update(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateBranchBody>,
    meta: RequestMeta,
  ) {
    if (!access.can("branch.read", id) && !access.can("branch.update", id)) throw Problems.notFound("Branch");
    access.requireAt("branch.update", id);
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.lockedForUpdate(tx, id, version);
      const data = {
        ...body,
        ...(body.openedOn !== undefined ? { openedOn: body.openedOn ? toDate(body.openedOn) : null } : {}),
      };
      const after = await tx.branch.update({
        where: { id },
        data: { ...data, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: id,
        action: "branch.updated",
        entity: "branch",
        entityId: id,
        before: toDto(before),
        after: toDto(after),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return toDto(after);
    });
  }

  /** Deactivation hides the branch from new work; it deletes nothing (BRN-004). */
  async setActive(
    access: AccessContext,
    id: string,
    version: number,
    active: boolean,
    reason: string | null,
    meta: RequestMeta,
  ) {
    if (!access.can("branch.read", id) && !access.hasOrgWide("branch.activate"))
      throw Problems.notFound("Branch");
    access.requireOrgWide("branch.activate");
    return this.prisma.scoped(access, async (tx) => {
      const before = await this.lockedForUpdate(tx, id, version);
      if (before.isActive === active)
        throw Problems.conflict(
          active ? "BRANCH_ALREADY_ACTIVE" : "BRANCH_ALREADY_INACTIVE",
          active ? "Branch is already active" : "Branch is already inactive",
        );
      const after = await tx.branch.update({
        where: { id },
        data: {
          ...(active
            ? { isActive: true, deactivatedAt: null, deactivatedBy: null, deactivationReason: null }
            : {
                isActive: false,
                deactivatedAt: new Date(),
                deactivatedBy: access.userId,
                deactivationReason: reason,
              }),
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: id,
        action: active ? "branch.activated" : "branch.deactivated",
        entity: "branch",
        entityId: id,
        before: toDto(before),
        after: toDto(after),
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return toDto(after);
    });
  }

  /** Row lock + optimistic version check (412 when stale). */
  private async lockedForUpdate(tx: Tx, id: string, version: number): Promise<Branch> {
    const locked = await tx.$queryRaw<
      { version: number }[]
    >`SELECT version FROM branches WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked[0]) throw Problems.notFound("Branch");
    if (locked[0].version !== version) throw Problems.stale();
    return tx.branch.findUniqueOrThrow({ where: { id } });
  }
}

/** Shared guard for anything that creates new work at a branch (BR-BRN-03, proposed). */
export async function assertBranchActive(tx: Tx, branchId: string): Promise<void> {
  const b = await tx.branch.findUnique({ where: { id: branchId }, select: { isActive: true, name: true } });
  if (!b) throw Problems.notFound("Branch");
  if (!b.isActive)
    throw Problems.conflict(
      "BRANCH_INACTIVE",
      "Branch is inactive",
      `${b.name} is inactive; new assignments cannot be made.`,
    );
}
