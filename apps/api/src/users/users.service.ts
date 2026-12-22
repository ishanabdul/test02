import { Injectable } from "@nestjs/common";
import { ALL_PERMISSIONS, assertPermissions, isPermission } from "@redbelt/shared";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { hashPassword } from "../auth/password.js";
import { SessionService } from "../auth/session.service.js";
import { temporaryPassword } from "../auth/tokens.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { Problems } from "../common/problem.js";
import { Reason, Uuid } from "../common/schemas.js";
import { PrismaService } from "../database/prisma.service.js";

export const CreateUserBody = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((v) => v.toLowerCase()),
  fullName: z.string().trim().min(2).max(160),
  employeeId: Uuid.nullish().transform((v) => v ?? null),
});

export const AssignRoleBody = z.strictObject({
  roleId: Uuid,
  /** null = organisation-wide (covers every current and future branch). */
  branchId: Uuid.nullable(),
});

export const ReasonBody = z.strictObject({ reason: Reason });

const PermissionList = z
  .array(z.string())
  .max(ALL_PERMISSIONS.length)
  .superRefine((list, ctx) => {
    const unknown = list.filter((p) => !isPermission(p));
    if (unknown.length)
      ctx.addIssue({ code: "custom", message: `Unknown permission(s): ${unknown.join(", ")}` });
  })
  .transform((list) => assertPermissions(list));

export const CreateRoleBody = z.strictObject({
  key: z.string().regex(/^[a-z][a-z0-9_]{1,62}$/, "lowercase letters, digits, underscores"),
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).default(""),
  permissions: PermissionList,
});

export const UpdateRoleBody = z
  .strictObject({
    name: z.string().trim().min(2).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    permissions: PermissionList.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

const userSelect = {
  id: true,
  email: true,
  fullName: true,
  status: true,
  mustChangePassword: true,
  lockedUntil: true,
  lastLoginAt: true,
  employeeId: true,
  version: true,
  createdAt: true,
} as const;

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly sessions: SessionService,
  ) {}

  // ---------------------------------------------------------------- users
  async list(access: AccessContext) {
    access.requireOrgWide("security.users.manage");
    return this.prisma.scoped(access, async (tx) => {
      const users = await tx.user.findMany({ select: userSelect, orderBy: { email: "asc" } });
      return users;
    });
  }

  async get(access: AccessContext, id: string) {
    access.requireOrgWide("security.users.manage");
    return this.prisma.scoped(access, async (tx) => {
      const user = await tx.user.findUnique({ where: { id }, select: userSelect });
      if (!user) throw Problems.notFound("User");
      const assignments = await tx.roleAssignment.findMany({
        where: { userId: id },
        include: { role: { select: { key: true, name: true } } },
        orderBy: { createdAt: "desc" },
      });
      return { ...user, roleAssignments: assignments.map(raDto) };
    });
  }

  /** Returns the temporary password exactly once; it is never stored or logged in plain text. */
  async create(access: AccessContext, body: z.infer<typeof CreateUserBody>, meta: RequestMeta) {
    access.requireOrgWide("security.users.manage");
    const temp = temporaryPassword();
    const passwordHash = await hashPassword(temp);
    return this.prisma.scoped(access, async (tx) => {
      if (await tx.user.findUnique({ where: { email: body.email }, select: { id: true } }))
        throw Problems.conflict("EMAIL_TAKEN", "A user with this email already exists");
      if (body.employeeId) {
        const emp = await tx.employee.findUnique({
          where: { id: body.employeeId },
          select: { id: true, user: { select: { id: true } } },
        });
        if (!emp) throw Problems.validation([{ path: "employeeId", message: "Employee not found" }]);
        if (emp.user)
          throw Problems.conflict("EMPLOYEE_HAS_USER", "This employee already has a user account");
      }
      const user = await tx.user.create({
        data: {
          ...body,
          passwordHash,
          mustChangePassword: true,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
        select: userSelect,
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: "user.created",
        entity: "user",
        entityId: user.id,
        after: user,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return { user, temporaryPassword: temp };
    });
  }

  async setStatus(
    access: AccessContext,
    id: string,
    status: "active" | "disabled",
    reason: string,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("security.users.manage");
    if (id === access.userId)
      throw Problems.business("SELF_CHANGE_FORBIDDEN", "You cannot disable or enable your own account");
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, select: userSelect });
      if (!before) throw Problems.notFound("User");
      if (before.status === status) throw Problems.conflict("NO_CHANGE", `User is already ${status}`);
      const after = await tx.user.update({
        where: { id },
        data: {
          status,
          ...(status === "active" ? { failedLoginCount: 0, lockedUntil: null } : {}),
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
        select: userSelect,
      });
      if (status === "disabled") await this.sessions.revokeAllForUser(tx, id, "user_disabled");
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: status === "disabled" ? "user.disabled" : "user.enabled",
        entity: "user",
        entityId: id,
        before,
        after,
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return after;
    });
  }

  async resetPassword(access: AccessContext, id: string, reason: string, meta: RequestMeta) {
    access.requireOrgWide("security.users.manage");
    if (id === access.userId)
      throw Problems.business("SELF_CHANGE_FORBIDDEN", "Use change-password for your own account");
    const temp = temporaryPassword();
    const passwordHash = await hashPassword(temp);
    return this.prisma.scoped(access, async (tx) => {
      const exists = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!exists) throw Problems.notFound("User");
      await tx.user.update({
        where: { id },
        data: {
          passwordHash,
          mustChangePassword: true,
          failedLoginCount: 0,
          lockedUntil: null,
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      const revoked = await this.sessions.revokeAllForUser(tx, id, "admin_password_reset");
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: "user.password.reset",
        entity: "user",
        entityId: id,
        reason,
        after: { sessionsRevoked: revoked },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return { temporaryPassword: temp };
    });
  }

  // ---------------------------------------------------------------- role assignments
  // Access is rebuilt from the database on every request, so grants and revocations take effect
  // on the user's next request without ending their session.
  async assignRole(
    access: AccessContext,
    userId: string,
    body: z.infer<typeof AssignRoleBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("security.users.manage");
    return this.prisma.scoped(access, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: userId }, select: { id: true, status: true } });
      if (!user) throw Problems.notFound("User");
      const role = await tx.role.findUnique({ where: { id: body.roleId } });
      if (!role || !role.isActive)
        throw Problems.validation([{ path: "roleId", message: "Role not found or inactive" }]);
      // No privilege escalation: you can only hand out permissions you hold organisation-wide.
      const missing = role.permissions.filter((p) => !isPermission(p) || !access.hasOrgWide(p));
      if (missing.length)
        throw Problems.forbidden("You cannot grant permissions you do not hold organisation-wide");
      if (body.branchId) await assertBranchActive(tx, body.branchId);
      const dup = await tx.roleAssignment.findFirst({
        where: { userId, roleId: role.id, branchId: body.branchId, revokedAt: null },
        select: { id: true },
      });
      if (dup) throw Problems.conflict("ASSIGNMENT_EXISTS", "User already has this role at this scope");
      const ra = await tx.roleAssignment.create({
        data: { userId, roleId: role.id, branchId: body.branchId, createdBy: access.userId },
        include: { role: { select: { key: true, name: true } } },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: body.branchId,
        action: "role.assigned",
        entity: "role_assignment",
        entityId: ra.id,
        after: raDto(ra),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return raDto(ra);
    });
  }

  async revokeRole(access: AccessContext, assignmentId: string, reason: string, meta: RequestMeta) {
    access.requireOrgWide("security.users.manage");
    return this.prisma.scoped(access, async (tx) => {
      const ra = await tx.roleAssignment.findUnique({
        where: { id: assignmentId },
        include: { role: { select: { key: true, name: true } } },
      });
      if (!ra) throw Problems.notFound("Role assignment");
      if (ra.userId === access.userId)
        throw Problems.business("SELF_CHANGE_FORBIDDEN", "You cannot revoke your own role assignments");
      if (ra.revokedAt) throw Problems.conflict("ALREADY_REVOKED", "Assignment already revoked");
      const after = await tx.roleAssignment.update({
        where: { id: assignmentId },
        data: { revokedAt: new Date(), revokedBy: access.userId, revokeReason: reason },
        include: { role: { select: { key: true, name: true } } },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: ra.branchId,
        action: "role.revoked",
        entity: "role_assignment",
        entityId: ra.id,
        before: raDto(ra),
        after: raDto(after),
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return raDto(after);
    });
  }

  // ---------------------------------------------------------------- roles
  async listRoles(access: AccessContext) {
    return this.prisma.scoped(access, (tx) =>
      tx.role.findMany({ orderBy: [{ isSystem: "desc" }, { name: "asc" }] }),
    );
  }

  async createRole(access: AccessContext, body: z.infer<typeof CreateRoleBody>, meta: RequestMeta) {
    access.requireOrgWide("security.roles.manage");
    return this.prisma.scoped(access, async (tx) => {
      if (await tx.role.findUnique({ where: { key: body.key }, select: { id: true } }))
        throw Problems.conflict("ROLE_KEY_TAKEN", "Role key already in use");
      const role = await tx.role.create({
        data: { ...body, isSystem: false, createdBy: access.userId, updatedBy: access.userId },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: "role.created",
        entity: "role",
        entityId: role.id,
        after: role,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return role;
    });
  }

  /** System roles are read-only in v1 (copy one to customise) so a mistake cannot lock everyone out. */
  async updateRole(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateRoleBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("security.roles.manage");
    return this.prisma.scoped(access, async (tx) => {
      const before = await tx.role.findUnique({ where: { id } });
      if (!before) throw Problems.notFound("Role");
      if (before.isSystem)
        throw Problems.business(
          "SYSTEM_ROLE_READONLY",
          "System roles cannot be edited; create a custom role instead",
        );
      if (before.version !== version) throw Problems.stale();
      const res = await tx.role.updateMany({
        where: { id, version },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      if (res.count !== 1) throw Problems.stale();
      const after = await tx.role.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: "role.updated",
        entity: "role",
        entityId: id,
        before,
        after,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return after;
    });
  }
}

function raDto(ra: {
  id: string;
  userId: string;
  roleId: string;
  branchId: string | null;
  createdAt: Date;
  revokedAt: Date | null;
  revokeReason: string | null;
  role: { key: string; name: string };
}) {
  return {
    id: ra.id,
    userId: ra.userId,
    roleId: ra.roleId,
    roleKey: ra.role.key,
    roleName: ra.role.name,
    branchId: ra.branchId,
    scope: ra.branchId === null ? "organisation" : "branch",
    createdAt: ra.createdAt.toISOString(),
    revokedAt: ra.revokedAt?.toISOString() ?? null,
    revokeReason: ra.revokeReason,
    isActive: ra.revokedAt === null,
  };
}
