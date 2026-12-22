import { describe, expect, it } from "vitest";
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_TEMPLATES,
  ORG_ONLY_PERMISSIONS,
  PRIVILEGED_PERMISSIONS,
  assertPermissions,
} from "../src/permissions.js";

const role = (key: string) => {
  const r = DEFAULT_ROLE_TEMPLATES.find((t) => t.key === key);
  if (!r) throw new Error(`missing role ${key}`);
  return new Set(r.permissions);
};

describe("permission catalogue (SEC-001)", () => {
  it("defines the nine roles from master prompt §8", () => {
    expect(DEFAULT_ROLE_TEMPLATES.map((r) => r.key).sort()).toEqual([
      "accountant",
      "auditor",
      "branch_manager",
      "coach",
      "general_manager",
      "hr_payroll",
      "inventory_admin",
      "owner",
      "receptionist",
    ]);
  });
  it("rejects unknown permissions", () => {
    expect(() => assertPermissions(["branch.read", "branch.delete"])).toThrow(/branch.delete/);
  });
  it("org-only and privileged sets reference real permissions", () => {
    for (const p of [...ORG_ONLY_PERMISSIONS, ...PRIVILEGED_PERMISSIONS])
      expect(ALL_PERMISSIONS).toContain(p);
  });
  it("owner holds every permission", () => {
    expect(role("owner").size).toBe(ALL_PERMISSIONS.length);
  });
  it("auditor is read-only (SEC-006)", () => {
    for (const p of role("auditor")) expect(p.endsWith(".read") || p === "report.compare").toBe(true);
  });
  it("accountant has no HR-sensitive or security access (SEC-005)", () => {
    const a = role("accountant");
    for (const p of ["hr.sensitive.read", "employee.write", "security.users.manage", "security.roles.manage"])
      expect(a.has(p as never)).toBe(false);
  });
  it("coach only has assigned-scope class/student access (SEC-004)", () => {
    const c = role("coach");
    expect(c.has("class.read")).toBe(false);
    expect(c.has("student.read")).toBe(false);
    expect(c.has("class.read_assigned")).toBe(true);
  });
  it("branch manager cannot create branches or administer security (BR-SEC-02)", () => {
    const b = role("branch_manager");
    for (const p of ["branch.create", "branch.activate", "security.roles.manage"])
      expect(b.has(p as never)).toBe(false);
  });
});
