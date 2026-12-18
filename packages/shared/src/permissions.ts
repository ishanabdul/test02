/**
 * Permission catalogue — the only place permission strings are defined.
 *
 * Business code checks PERMISSIONS, never role names or branch identities. Roles are data in the
 * `roles` table; DEFAULT_ROLE_TEMPLATES below are seed data that administrators may edit at runtime.
 *
 * Scope model (docs/SECURITY.md §3):
 *  - a role assignment with branchId = null is organisation-wide and covers every branch, including
 *    branches created later;
 *  - a role assignment with a branchId covers that branch only;
 *  - ORG_ONLY_PERMISSIONS are ignored when granted through a branch-scoped assignment.
 */

export const PERMISSIONS = {
  // Branch administration (BRN)
  "branch.read": "View branch details",
  "branch.create": "Create branches",
  "branch.update": "Edit branch details",
  "branch.activate": "Activate or deactivate branches",
  "branch.staff.assign": "Assign employees, coaches and branch managers to a branch",
  // People
  "employee.read": "View employee records",
  "employee.write": "Create and edit employee records",
  "hr.sensitive.read": "View sensitive HR data (documents, bank details)",
  "student.read": "View full student records",
  "student.read_assigned": "View limited records of students in own classes",
  "student.write": "Create and edit students and guardians",
  "student.medical.read": "View medical and safety information",
  "enrolment.read": "View enrolments",
  "enrolment.write": "Create and change enrolments",
  // Academy
  "programme.read": "View activities and programmes",
  "programme.write": "Configure programmes (organisation-wide: also activities, levels, age groups)",
  "rank.award": "Record and void rank (belt) awards",
  "class.read": "View all classes and timetables",
  "class.read_assigned": "View only classes the user coaches",
  "class.write": "Configure classes, schedules and sessions",
  "attendance.read": "View attendance",
  "attendance.write": "Record attendance for any class",
  "attendance.write_assigned": "Record attendance for own classes",
  "attendance.correct": "Correct attendance after the edit window",
  "crm.read": "View enquiries and leads",
  "crm.write": "Manage enquiries, trials and follow-ups",
  "message.send": "Send messages to guardians (WhatsApp, email)",
  // Finance
  "fee.read": "View membership plans and fee structures",
  "fee.manage": "Configure membership plans and fee structures",
  "finance.read": "View invoices, payments, expenses and ledgers",
  "invoice.write": "Issue invoices and credit notes",
  "payment.write": "Record payments",
  "refund.request": "Request refunds",
  "refund.approve": "Approve refunds",
  "expense.write": "Record expenses and supplier bills",
  "finance.coa.manage": "Manage the chart of accounts",
  "finance.period.close": "Close accounting periods",
  "finance.period.reopen": "Reopen closed accounting periods",
  // Payroll
  "payroll.read": "View payroll runs and payslips",
  "payroll.prepare": "Prepare payroll runs",
  "payroll.approve": "Approve payroll runs",
  "payroll.finalise": "Finalise payroll runs",
  // Facilities & inventory
  "facility.read": "View facilities and bookings",
  "facility.write": "Manage facilities and pricing",
  "booking.write": "Create and cancel bookings",
  "inventory.read": "View stock",
  "inventory.write": "Record stock movements and transfers",
  "inventory.catalogue.manage": "Manage the item catalogue and suppliers",
  // Reporting, imports, administration
  "report.read": "View reports",
  "report.compare": "Compare and consolidate branches",
  "report.export": "Export reports and data",
  "import.run": "Upload and validate import batches",
  "import.approve": "Approve and commit import batches",
  "security.users.manage": "Manage user accounts",
  "security.roles.manage": "Manage roles and role assignments",
  "audit.read": "View the audit log",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

/** Only effective through an organisation-wide assignment. */
export const ORG_ONLY_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "branch.create",
  "branch.activate",
  "security.users.manage",
  "security.roles.manage",
  "finance.coa.manage",
  "finance.period.close",
  "finance.period.reopen",
  "inventory.catalogue.manage",
]);

/** Permissions that make a user "privileged" (shorter idle timeout; MFA once OD-018 is decided). */
export const PRIVILEGED_PERMISSIONS: ReadonlySet<Permission> = new Set<Permission>([
  "security.users.manage",
  "security.roles.manage",
  "finance.coa.manage",
  "finance.period.close",
  "finance.period.reopen",
  "refund.approve",
  "payroll.approve",
  "payroll.finalise",
  "hr.sensitive.read",
]);

export function isPermission(value: string): value is Permission {
  return Object.prototype.hasOwnProperty.call(PERMISSIONS, value);
}

export function assertPermissions(values: readonly string[]): Permission[] {
  const unknown = values.filter((v) => !isPermission(v));
  if (unknown.length) throw new Error(`Unknown permission(s): ${unknown.join(", ")}`);
  return [...new Set(values)].sort() as Permission[];
}

const READ_ONLY = ALL_PERMISSIONS.filter(
  (p) =>
    p.endsWith(".read") &&
    !p.endsWith("_assigned") &&
    p !== "hr.sensitive.read" &&
    p !== "student.medical.read",
);

const without = (...excluded: Permission[]) => ALL_PERMISSIONS.filter((p) => !excluded.includes(p));

export interface RoleTemplate {
  key: string;
  name: string;
  scopeHint: "organisation" | "branch";
  description: string;
  permissions: Permission[];
}

/**
 * Seed templates for the nine roles in master prompt §8. Editable data, not logic.
 * Finance/payroll grants here do not decide any open finance rule (OPEN-DECISIONS OD-008…OD-013).
 */
export const DEFAULT_ROLE_TEMPLATES: RoleTemplate[] = [
  {
    key: "owner",
    name: "Owner / Director",
    scopeHint: "organisation",
    description: "Organisation-wide access including security administration.",
    permissions: [...ALL_PERMISSIONS],
  },
  {
    key: "general_manager",
    name: "General Manager",
    scopeHint: "organisation",
    description: "Operations and approvals across assigned scope; no security administration by default.",
    permissions: without("security.users.manage", "security.roles.manage", "hr.sensitive.read"),
  },
  {
    key: "branch_manager",
    name: "Branch Manager",
    scopeHint: "branch",
    description: "Runs assigned branches.",
    permissions: [
      "branch.read",
      "branch.update",
      "branch.staff.assign",
      "employee.read",
      "student.read",
      "student.write",
      "student.medical.read",
      "enrolment.read",
      "enrolment.write",
      "programme.read",
      "programme.write",
      "rank.award",
      "class.read",
      "class.write",
      "attendance.read",
      "attendance.write",
      "attendance.correct",
      "crm.read",
      "crm.write",
      "message.send",
      "fee.read",
      "finance.read",
      "invoice.write",
      "payment.write",
      "refund.request",
      "expense.write",
      "facility.read",
      "facility.write",
      "booking.write",
      "inventory.read",
      "inventory.write",
      "report.read",
      "report.export",
      "audit.read",
    ],
  },
  {
    key: "receptionist",
    name: "Receptionist",
    scopeHint: "branch",
    description: "Front-desk operations at assigned branches.",
    permissions: [
      "branch.read",
      "student.read",
      "student.write",
      "enrolment.read",
      "enrolment.write",
      "programme.read",
      "class.read",
      "attendance.read",
      "attendance.write",
      "crm.read",
      "crm.write",
      "message.send",
      "fee.read",
      "finance.read",
      "invoice.write",
      "payment.write",
      "refund.request",
      "facility.read",
      "booking.write",
      "inventory.read",
      "inventory.write",
    ],
  },
  {
    key: "coach",
    name: "Coach / Instructor",
    scopeHint: "branch",
    description: "Assigned classes and permitted student information only.",
    permissions: [
      "branch.read",
      "programme.read",
      "class.read_assigned",
      "student.read_assigned",
      "attendance.write_assigned",
      "facility.read",
    ],
  },
  {
    key: "accountant",
    name: "Accountant",
    scopeHint: "organisation",
    description: "Financial operations; no HR-sensitive or security access.",
    permissions: [
      "branch.read",
      "student.read",
      "enrolment.read",
      "programme.read",
      "fee.read",
      "fee.manage",
      "finance.read",
      "invoice.write",
      "payment.write",
      "refund.request",
      "refund.approve",
      "expense.write",
      "finance.coa.manage",
      "finance.period.close",
      "payroll.read",
      "inventory.read",
      "report.read",
      "report.compare",
      "report.export",
    ],
  },
  {
    key: "hr_payroll",
    name: "HR / Payroll",
    scopeHint: "organisation",
    description: "Employees, leave and payroll.",
    permissions: [
      "branch.read",
      "employee.read",
      "employee.write",
      "hr.sensitive.read",
      "branch.staff.assign",
      "payroll.read",
      "payroll.prepare",
      "payroll.approve",
      "payroll.finalise",
      "class.read",
      "report.read",
    ],
  },
  {
    key: "inventory_admin",
    name: "Inventory Administrator",
    scopeHint: "organisation",
    description: "Items, suppliers, purchases, stock movements and transfers.",
    permissions: [
      "branch.read",
      "inventory.read",
      "inventory.write",
      "inventory.catalogue.manage",
      "report.read",
    ],
  },
  {
    key: "auditor",
    name: "Auditor (read-only)",
    scopeHint: "branch",
    description: "Read-only access within the assigned scope, including the audit log.",
    permissions: [...READ_ONLY, "report.compare"],
  },
].map((r) => ({ ...r, permissions: assertPermissions(r.permissions as string[]) })) as RoleTemplate[];
