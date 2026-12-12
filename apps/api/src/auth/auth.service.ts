import { Injectable } from "@nestjs/common";
import { SECURITY_POLICY } from "../config/security-policy.js";
import { AuditService } from "../audit/audit.service.js";
import { Problems } from "../common/problem.js";
import { PrismaService } from "../database/prisma.service.js";
import { checkPasswordPolicy, dummyPasswordHash, hashPassword, verifyPassword } from "./password.js";
import { SessionService, type IssuedSession } from "./session.service.js";

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  requestId: string;
}

export interface LoginResult extends IssuedSession {
  user: { id: string; email: string; fullName: string; mustChangePassword: boolean };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  async login(emailInput: string, password: string, meta: RequestMeta): Promise<LoginResult> {
    const email = emailInput.trim().toLowerCase();
    const user = await this.prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        email: true,
        fullName: true,
        passwordHash: true,
        status: true,
        lockedUntil: true,
        mustChangePassword: true,
      },
    });

    if (!user) {
      await verifyPassword(await dummyPasswordHash(), password); // equalise timing
      throw Problems.invalidCredentials();
    }
    // Locked and disabled accounts get the same generic answer as a wrong password.
    if (user.status !== "active" || (user.lockedUntil && user.lockedUntil > new Date())) {
      await verifyPassword(await dummyPasswordHash(), password);
      await this.auditAuth(
        user.id,
        "auth.login.rejected",
        meta,
        user.status !== "active" ? "disabled" : "locked",
      );
      throw Problems.invalidCredentials();
    }

    if (!(await verifyPassword(user.passwordHash, password))) {
      await this.registerFailure(user.id, meta);
      throw Problems.invalidCredentials();
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
      });
      const issued = await this.sessions.issue(tx, user.id, meta);
      await this.audit.record(tx, {
        actorUserId: user.id,
        action: "auth.login.succeeded",
        entity: "user",
        entityId: user.id,
        ip: meta.ip,
        requestId: meta.requestId,
        after: { sessionId: issued.sessionId },
      });
      return {
        ...issued,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          mustChangePassword: user.mustChangePassword,
        },
      };
    });
  }

  private async registerFailure(userId: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: userId },
        data: { failedLoginCount: { increment: 1 } },
        select: { failedLoginCount: true },
      });
      let locked = false;
      if (u.failedLoginCount >= SECURITY_POLICY.maxFailedLogins) {
        locked = true;
        await tx.user.update({
          where: { id: userId },
          data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() + SECURITY_POLICY.lockoutMs) },
        });
      }
      await this.audit.record(tx, {
        actorUserId: null,
        action: locked ? "auth.account.locked" : "auth.login.failed",
        entity: "user",
        entityId: userId,
        ip: meta.ip,
        requestId: meta.requestId,
      });
    });
  }

  private async auditAuth(userId: string, action: string, meta: RequestMeta, reason: string): Promise<void> {
    await this.audit.record(this.prisma, {
      actorUserId: null,
      action,
      entity: "user",
      entityId: userId,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }

  async logout(sessionId: string, userId: string, meta: RequestMeta): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.sessions.revoke(sessionId, "logout", tx);
      await this.audit.record(tx, {
        actorUserId: userId,
        action: "auth.logout",
        entity: "user",
        entityId: userId,
        ip: meta.ip,
        requestId: meta.requestId,
      });
    });
  }

  /** Change own password. Revokes every session (including this one) and issues a fresh one. */
  async changePassword(
    userId: string,
    currentPassword: string,
    newPassword: string,
    meta: RequestMeta,
  ): Promise<IssuedSession> {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { email: true, passwordHash: true },
    });
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      await this.registerFailure(userId, meta);
      throw Problems.validation([{ path: "currentPassword", message: "Current password is incorrect" }]);
    }
    const policy = checkPasswordPolicy(newPassword, user.email);
    if (!policy.ok)
      throw Problems.validation([{ path: "newPassword", message: policy.reason ?? "Weak password" }]);
    if (await verifyPassword(user.passwordHash, newPassword))
      throw Problems.validation([
        { path: "newPassword", message: "Choose a password different from the current one" },
      ]);

    const passwordHash = await hashPassword(newPassword);
    return this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash,
          mustChangePassword: false,
          failedLoginCount: 0,
          lockedUntil: null,
          updatedBy: userId,
          version: { increment: 1 },
        },
      });
      await this.sessions.revokeAllForUser(tx, userId, "password_changed");
      const issued = await this.sessions.issue(tx, userId, meta);
      await this.audit.record(tx, {
        actorUserId: userId,
        action: "auth.password.changed",
        entity: "user",
        entityId: userId,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return issued;
    });
  }
}
