import { Injectable } from "@nestjs/common";
import { SECURITY_POLICY } from "../config/security-policy.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { csrfTokenFor, newToken, safeEqual, sha256 } from "./tokens.js";

export interface IssuedSession {
  sessionId: string;
  token: string;
  csrfToken: string;
}

export interface ResolvedSession {
  id: string;
  userId: string;
  mustChangePassword: boolean;
  lastSeenAt: Date;
}

@Injectable()
export class SessionService {
  constructor(private readonly prisma: PrismaService) {}

  async issue(
    tx: Tx,
    userId: string,
    meta: { ip: string | null; userAgent: string | null },
  ): Promise<IssuedSession> {
    const token = newToken();
    const now = new Date();
    const s = await tx.session.create({
      data: {
        userId,
        tokenHash: sha256(token),
        createdAt: now,
        lastSeenAt: now,
        absoluteExpiresAt: new Date(now.getTime() + SECURITY_POLICY.sessionAbsoluteMs),
        ip: meta.ip,
        userAgent: meta.userAgent?.slice(0, 512) ?? null,
      },
      select: { id: true },
    });
    return { sessionId: s.id, token, csrfToken: csrfTokenFor(token) };
  }

  /**
   * Find a live session for a raw cookie token. Idle timeout depends on whether the user is
   * privileged, which the caller knows only after building the access context, so the idle
   * check is done by `isIdleExpired`.
   */
  async resolve(token: string): Promise<ResolvedSession | null> {
    if (!token || token.length > 128) return null;
    const row = await this.prisma.session.findUnique({
      where: { tokenHash: sha256(token) },
      select: {
        id: true,
        userId: true,
        lastSeenAt: true,
        absoluteExpiresAt: true,
        revokedAt: true,
        user: { select: { status: true, mustChangePassword: true } },
      },
    });
    if (!row || row.revokedAt || row.absoluteExpiresAt <= new Date() || row.user.status !== "active")
      return null;
    return {
      id: row.id,
      userId: row.userId,
      mustChangePassword: row.user.mustChangePassword,
      lastSeenAt: row.lastSeenAt,
    };
  }

  isIdleExpired(s: ResolvedSession, privileged: boolean, now = Date.now()): boolean {
    const idle = privileged ? SECURITY_POLICY.sessionIdlePrivilegedMs : SECURITY_POLICY.sessionIdleMs;
    return now - s.lastSeenAt.getTime() > idle;
  }

  async touch(s: ResolvedSession, now = Date.now()): Promise<void> {
    if (now - s.lastSeenAt.getTime() < SECURITY_POLICY.sessionTouchIntervalMs) return;
    await this.prisma.session.updateMany({
      where: { id: s.id, revokedAt: null },
      data: { lastSeenAt: new Date(now) },
    });
  }

  csrfMatches(sessionToken: string, header: string | undefined): boolean {
    if (!header || header.length > 128) return false;
    return safeEqual(sha256(header), sha256(csrfTokenFor(sessionToken)));
  }

  async revoke(id: string, reason: string, tx: Tx = this.prisma): Promise<void> {
    await tx.session.updateMany({
      where: { id, revokedAt: null },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
  }

  async revokeAllForUser(tx: Tx, userId: string, reason: string, exceptSessionId?: string): Promise<number> {
    const r = await tx.session.updateMany({
      where: { userId, revokedAt: null, ...(exceptSessionId ? { id: { not: exceptSessionId } } : {}) },
      data: { revokedAt: new Date(), revokedReason: reason },
    });
    return r.count;
  }
}
