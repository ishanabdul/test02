import { describe, expect, it } from "vitest";
import { AccessContext } from "../../src/access/access-context.js";
import { ProblemError } from "../../src/common/problem.js";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

describe("AccessContext", () => {
  it("organisation-wide grant applies to every branch, including ones it has never seen", () => {
    const ctx = new AccessContext("u", [{ branchId: null, permissions: ["branch.read"] }]);
    expect(ctx.can("branch.read", A)).toBe(true);
    expect(ctx.can("branch.read", "any-future-branch")).toBe(true);
    expect(ctx.branchesFor("branch.read")).toBe("all");
    expect(ctx.rlsScope).toBe("all");
  });

  it("branch grant applies only to that branch", () => {
    const ctx = new AccessContext("u", [{ branchId: A, permissions: ["branch.read", "branch.update"] }]);
    expect(ctx.can("branch.update", A)).toBe(true);
    expect(ctx.can("branch.update", B)).toBe(false);
    expect([...(ctx.branchesFor("branch.read") as Set<string>)]).toEqual([A]);
  });

  it("organisation-only permissions are ignored at branch scope", () => {
    const ctx = new AccessContext("u", [
      { branchId: A, permissions: ["branch.create", "security.users.manage", "branch.read"] },
    ]);
    expect(ctx.hasAnywhere("branch.create")).toBe(false);
    expect(ctx.hasAnywhere("security.users.manage")).toBe(false);
    expect(ctx.can("branch.read", A)).toBe(true);
  });

  it("unknown permission strings grant nothing", () => {
    const ctx = new AccessContext("u", [{ branchId: null, permissions: ["everything.*", "branch.read"] }]);
    expect(ctx.permissionList().map((p) => p.permission)).toEqual(["branch.read"]);
  });

  it("combines several branch assignments and lets an org-wide grant win", () => {
    const ctx = new AccessContext("u", [
      { branchId: A, permissions: ["student.read"] },
      { branchId: B, permissions: ["student.read", "attendance.write"] },
    ]);
    expect([...(ctx.branchesFor("student.read") as Set<string>)].sort()).toEqual([A, B].sort());
    expect([...(ctx.branchesFor("attendance.write") as Set<string>)]).toEqual([B]);
    expect([...(ctx.rlsScope as Set<string>)].sort()).toEqual([A, B].sort());

    const wider = new AccessContext("u", [
      { branchId: A, permissions: ["student.read"] },
      { branchId: null, permissions: ["student.read"] },
      { branchId: B, permissions: ["student.read"] },
    ]);
    expect(wider.branchesFor("student.read")).toBe("all");
  });

  it("rejects list filters naming branches outside scope with 403", () => {
    const ctx = new AccessContext("u", [{ branchId: A, permissions: ["branch.read"] }]);
    expect([...(ctx.resolveBranchFilter("branch.read", [A]) as Set<string>)]).toEqual([A]);
    try {
      ctx.resolveBranchFilter("branch.read", [A, C]);
      expect.unreachable();
    } catch (e) {
      expect((e as ProblemError).status).toBe(403);
    }
    expect([...(ctx.resolveBranchFilter("branch.read", undefined) as Set<string>)]).toEqual([A]);
  });

  it("no assignments → no access anywhere", () => {
    const ctx = new AccessContext("u", []);
    expect(ctx.hasAnywhere("branch.read")).toBe(false);
    expect((ctx.rlsScope as Set<string>).size).toBe(0);
    expect(ctx.isPrivileged).toBe(false);
  });

  it("flags privileged users (shorter idle timeout)", () => {
    expect(new AccessContext("u", [{ branchId: null, permissions: ["payroll.finalise"] }]).isPrivileged).toBe(
      true,
    );
    expect(new AccessContext("u", [{ branchId: A, permissions: ["refund.approve"] }]).isPrivileged).toBe(
      true,
    );
    expect(new AccessContext("u", [{ branchId: A, permissions: ["branch.read"] }]).isPrivileged).toBe(false);
  });
});
