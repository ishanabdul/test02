/** Response shapes of the Phase 3 API (apps/api). */
import type { Permission } from "@redbelt/shared";

export interface Me {
  user: { id: string; email: string; fullName: string; mustChangePassword: boolean };
  csrfToken: string;
  branchScope: "all" | string[];
  permissions: { permission: Permission; branches: "all" | string[] }[];
}

export interface Branch {
  id: string;
  code: string;
  name: string;
  addressLine: string | null;
  city: string | null;
  region: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  currency: string;
  openedOn: string | null;
  isActive: boolean;
  deactivatedAt: string | null;
  deactivationReason: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Assignment {
  id: string;
  employeeId: string;
  branchId: string;
  position: string;
  isManager: boolean;
  startDate: string | null;
  endDate: string | null;
  endReason: string | null;
  isCurrent: boolean;
  version: number;
}

export interface StaffRow extends Assignment {
  employee: { id: string; employeeNo: string; fullName: string; status: string };
}

export interface Employee {
  id: string;
  employeeNo: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: "active" | "inactive";
  joinedOn: string | null;
  leftOn: string | null;
  version: number;
  assignments: Assignment[];
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  status: "active" | "disabled";
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  employeeId: string | null;
  version: number;
  createdAt: string;
}

export interface RoleAssignment {
  id: string;
  userId: string;
  roleId: string;
  roleKey: string;
  roleName: string;
  branchId: string | null;
  scope: "organisation" | "branch";
  createdAt: string;
  revokedAt: string | null;
  revokeReason: string | null;
  isActive: boolean;
}

export interface Role {
  id: string;
  key: string;
  name: string;
  description: string;
  permissions: string[];
  isSystem: boolean;
  isActive: boolean;
  version: number;
}

export interface AuditEntry {
  id: string;
  at: string;
  actorUserId: string | null;
  actor: { id: string; fullName: string; email: string } | null;
  branchId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
}

export interface Page<T> {
  data: T[];
  nextCursor: string | null;
}

export interface Overview {
  branches: { active: number; inactive: number };
  /** null = caller cannot read staff at any active branch. */
  currentStaff: number | null;
  activeBranches: {
    id: string;
    code: string;
    name: string;
    city: string | null;
    staff: { count: number; managers: { employeeId: string; fullName: string }[] } | null;
  }[];
}
