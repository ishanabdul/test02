import { ORG_ONLY_PERMISSIONS, PRIVILEGED_PERMISSIONS, isPermission, type Permission } from "@redbelt/shared";
import { Problems } from "../common/problem.js";

export interface AssignmentGrant {
  /** null = organisation-wide (covers every branch, including ones opened later). */
  branchId: string | null;
  permissions: readonly string[];
}

export type BranchSet = "all" | ReadonlySet<string>;

/**
 * What the authenticated user may do, and where. Built from active role assignments only;
 * nothing here depends on how many branches exist or what they are called.
 */
export class AccessContext {
  private readonly grants = new Map<Permission, "all" | Set<string>>();
  /** Row-level-security scope: the union of all branches the user is assigned to. */
  readonly rlsScope: BranchSet;
  readonly isPrivileged: boolean;

  constructor(
    readonly userId: string,
    assignments: readonly AssignmentGrant[],
  ) {
    const rlsBranches = new Set<string>();
    let orgWide = false;
    for (const a of assignments) {
      if (a.branchId === null) orgWide = true;
      else rlsBranches.add(a.branchId);
      for (const raw of a.permissions) {
        if (!isPermission(raw)) continue; // unknown strings in a role grant nothing
        if (a.branchId === null) {
          this.grants.set(raw, "all");
        } else if (!ORG_ONLY_PERMISSIONS.has(raw)) {
          const cur = this.grants.get(raw);
          if (cur === "all") continue;
          if (cur) cur.add(a.branchId);
          else this.grants.set(raw, new Set([a.branchId]));
        }
      }
    }
    this.rlsScope = orgWide ? "all" : rlsBranches;
    this.isPrivileged = [...this.grants.keys()].some((p) => PRIVILEGED_PERMISSIONS.has(p));
  }

  /** Holds the permission somewhere (any branch or organisation-wide). */
  hasAnywhere(permission: Permission): boolean {
    const g = this.grants.get(permission);
    return g === "all" || (g !== undefined && g.size > 0);
  }

  /** Holds the permission organisation-wide. */
  hasOrgWide(permission: Permission): boolean {
    return this.grants.get(permission) === "all";
  }

  /** Holds the permission at the given branch. */
  can(permission: Permission, branchId: string): boolean {
    const g = this.grants.get(permission);
    return g === "all" || (g !== undefined && g.has(branchId));
  }

  /** Branches where the permission applies: "all" or a (possibly empty) set. */
  branchesFor(permission: Permission): BranchSet {
    const g = this.grants.get(permission);
    if (g === "all") return "all";
    return g ?? new Set<string>();
  }

  /**
   * Resolve a list filter (`?branchId=` values) against the permission.
   * Requested branches outside scope → 403 (docs/API-STANDARDS.md "Branch scope").
   */
  resolveBranchFilter(permission: Permission, requested: readonly string[] | undefined): BranchSet {
    const allowed = this.branchesFor(permission);
    if (!requested || requested.length === 0) return allowed;
    if (allowed !== "all") {
      const outside = requested.filter((b) => !allowed.has(b));
      if (outside.length) throw Problems.forbidden("One or more requested branches are outside your scope");
    }
    return new Set(requested);
  }

  requireAt(permission: Permission, branchId: string): void {
    if (!this.can(permission, branchId)) throw Problems.forbidden();
  }

  requireOrgWide(permission: Permission): void {
    if (!this.hasOrgWide(permission)) throw Problems.forbidden();
  }

  permissionList(): { permission: Permission; branches: "all" | string[] }[] {
    return [...this.grants.entries()]
      .map(([permission, g]) => ({ permission, branches: g === "all" ? ("all" as const) : [...g].sort() }))
      .sort((a, b) => a.permission.localeCompare(b.permission));
  }
}

/** Prisma `where` fragment for a branch set. */
export function branchWhere(set: BranchSet, field = "branchId"): Record<string, unknown> {
  return set === "all" ? {} : { [field]: { in: [...set] } };
}
