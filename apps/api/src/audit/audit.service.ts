import { Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import type { Tx } from "../database/prisma.service.js";

export interface AuditEntry {
  actorUserId: string | null;
  branchId?: string | null;
  action: string;
  entity: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  ip?: string | null;
  requestId?: string | null;
}

/** Keys never written to the audit log, wherever they appear. */
const REDACT = new Set(["passwordHash", "password", "tokenHash", "csrfTokenHash", "token"]);

function clean(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  return JSON.parse(
    JSON.stringify(value, (k, v: unknown) =>
      REDACT.has(k) ? undefined : typeof v === "bigint" ? v.toString() : v,
    ),
  ) as Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  /**
   * Write inside the same transaction as the change it describes, so both commit or neither.
   * createMany issues INSERT without RETURNING: the row-level-security SELECT policy would
   * otherwise hide organisation-level rows from branch-scoped writers and fail the insert.
   */
  async record(tx: Tx, e: AuditEntry): Promise<void> {
    await tx.auditLog.createMany({
      data: {
        actorUserId: e.actorUserId,
        branchId: e.branchId ?? null,
        action: e.action,
        entity: e.entity,
        entityId: e.entityId ?? null,
        before: clean(e.before),
        after: clean(e.after),
        reason: e.reason ?? null,
        ip: e.ip ?? null,
        requestId: e.requestId ?? null,
      },
    });
  }
}
