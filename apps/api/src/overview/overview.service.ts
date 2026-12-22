import { Injectable } from "@nestjs/common";
import { type AccessContext, branchWhere } from "../access/access-context.js";
import { PrismaService } from "../database/prisma.service.js";

export interface OverviewBranch {
  id: string;
  code: string;
  name: string;
  city: string | null;
  /** null = the caller may not read staff at this branch. */
  staff: { count: number; managers: { employeeId: string; fullName: string }[] } | null;
}

export interface Overview {
  branches: { active: number; inactive: number };
  /** Distinct people on current assignments at the active branches whose staff the caller can read. */
  currentStaff: number | null;
  activeBranches: OverviewBranch[];
}

/**
 * Home-page summary in one request (replaces one staff request per branch). Every count is limited
 * to the caller's branch scope: branches by branch.read, staff by employee.read.
 */
@Injectable()
export class OverviewService {
  constructor(private readonly prisma: PrismaService) {}

  async get(access: AccessContext): Promise<Overview> {
    const branchScope = access.branchesFor("branch.read");
    const staffScope = access.branchesFor("employee.read");
    return this.prisma.scoped(access, async (tx) => {
      const branches = await tx.branch.findMany({
        where: branchWhere(branchScope, "id"),
        select: { id: true, code: true, name: true, city: true, isActive: true },
        orderBy: { name: "asc" },
      });
      const active = branches.filter((b) => b.isActive);
      const readable = active.filter((b) => access.can("employee.read", b.id)).map((b) => b.id);
      const assignments = readable.length
        ? await tx.employeeBranchAssignment.findMany({
            where: { branchId: { in: readable }, endDate: null, ...branchWhere(staffScope) },
            select: { branchId: true, isManager: true, employee: { select: { id: true, fullName: true } } },
            orderBy: { startDate: "asc" },
          })
        : [];
      const byBranch = new Map<string, typeof assignments>();
      for (const a of assignments) {
        const list = byBranch.get(a.branchId) ?? [];
        list.push(a);
        byBranch.set(a.branchId, list);
      }
      const readableSet = new Set(readable);
      return {
        branches: { active: active.length, inactive: branches.length - active.length },
        currentStaff: readable.length ? new Set(assignments.map((a) => a.employee.id)).size : null,
        activeBranches: active.map((b) => {
          const rows = byBranch.get(b.id) ?? [];
          return {
            id: b.id,
            code: b.code,
            name: b.name,
            city: b.city,
            staff: readableSet.has(b.id)
              ? {
                  count: rows.length,
                  managers: rows
                    .filter((r) => r.isManager)
                    .map((r) => ({ employeeId: r.employee.id, fullName: r.employee.fullName })),
                }
              : null,
          };
        }),
      };
    });
  }
}
