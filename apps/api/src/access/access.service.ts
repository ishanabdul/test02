import { Injectable } from "@nestjs/common";
import { PrismaService } from "../database/prisma.service.js";
import { AccessContext } from "./access-context.js";

@Injectable()
export class AccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Build the caller's access from active assignments of active roles. Evaluated per request. */
  async forUser(userId: string): Promise<AccessContext> {
    const rows = await this.prisma.asPrincipal(userId, (tx) =>
      tx.roleAssignment.findMany({
        where: { userId, revokedAt: null, role: { isActive: true } },
        select: { branchId: true, role: { select: { permissions: true } } },
      }),
    );
    return new AccessContext(
      userId,
      rows.map((r) => ({ branchId: r.branchId, permissions: r.role.permissions })),
    );
  }
}
