import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, loginAs, makeBranches, makeEmployee, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

interface OverviewBody {
  branches: { active: number; inactive: number };
  currentStaff: number | null;
  activeBranches: {
    id: string;
    staff: { count: number; managers: { employeeId: string; fullName: string }[] } | null;
  }[];
}

async function assign(branchId: string, employeeId: string, isManager = false, ended = false) {
  return h.owner.employeeBranchAssignment.create({
    data: {
      employeeId,
      branchId,
      position: isManager ? "Manager" : "Coach",
      isManager,
      startDate: new Date("2026-01-01"),
      ...(ended ? { endDate: new Date("2026-02-01"), endReason: "left" } : {}),
    },
  });
}

describe("GET /overview (one request for the home page)", () => {
  it("organisation-wide: counts every branch and every current assignment, whatever the count", async () => {
    const bs = await makeBranches(h);
    const [mgr, coach, leaver] = [await makeEmployee(h), await makeEmployee(h), await makeEmployee(h)];
    await assign(bs[0]!.id, mgr.id, true);
    await assign(bs[0]!.id, coach.id);
    await assign(bs[1]!.id, coach.id); // same person, two branches
    await assign(bs[1]!.id, leaver.id, false, true); // ended: not counted
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const body = (await owner.get("/overview").expect(200)).body as OverviewBody;

    const total = await h.owner.branch.count();
    const active = await h.owner.branch.count({ where: { isActive: true } });
    expect(body.branches).toEqual({ active, inactive: total - active });
    expect(body.activeBranches).toHaveLength(active);
    const first = body.activeBranches.find((b) => b.id === bs[0]!.id)!;
    expect(first.staff).toEqual({ count: 2, managers: [{ employeeId: mgr.id, fullName: mgr.fullName }] });
    const second = body.activeBranches.find((b) => b.id === bs[1]!.id)!;
    expect(second.staff).toEqual({ count: 1, managers: [] });
    const current = await h.owner.employeeBranchAssignment.findMany({
      where: { endDate: null, branch: { isActive: true } },
      select: { employeeId: true },
      distinct: ["employeeId"],
    });
    expect(body.currentStaff).toBe(current.length);
  });

  it("branch-scoped: sees only own branches; staff of other branches never counted", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const e1 = await makeEmployee(h);
    const e2 = await makeEmployee(h);
    await assign(mine!.id, e1.id, true);
    await assign(other!.id, e2.id, true);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: mine!.id }]);
    const body = (await mgr.get("/overview").expect(200)).body as OverviewBody;
    expect(body.branches).toEqual({ active: 1, inactive: 0 });
    expect(body.activeBranches.map((b) => b.id)).toEqual([mine!.id]);
    expect(body.currentStaff).toBe(1);
    expect(JSON.stringify(body)).not.toContain(e2.fullName);
  });

  it("staff is null where the caller has branch.read but not employee.read", async () => {
    const [b] = await makeBranches(h, 1);
    await assign(b!.id, (await makeEmployee(h)).id);
    const ra = await h.owner.role.create({
      data: { key: `branch_viewer_${Date.now()}`, name: "Branch viewer", permissions: ["branch.read"] },
    });
    const viewer = await loginAs(h, []);
    await h.owner.roleAssignment.create({ data: { userId: viewer.userId, roleId: ra.id, branchId: b!.id } });
    const body = (await viewer.get("/overview").expect(200)).body as OverviewBody;
    expect(body.activeBranches).toEqual([expect.objectContaining({ id: b!.id, staff: null })]);
    expect(body.currentStaff).toBeNull();
  });

  it("an inactive branch is counted as inactive and not listed (history kept)", async () => {
    const [b] = await makeBranches(h, 1);
    await assign(b!.id, (await makeEmployee(h)).id);
    await h.owner.branch.update({
      where: { id: b!.id },
      data: { isActive: false, deactivatedAt: new Date(), deactivationReason: "test closure" },
    });
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const body = (await mgr.get("/overview").expect(200)).body as OverviewBody;
    expect(body.branches).toEqual({ active: 0, inactive: 1 });
    expect(body.activeBranches).toEqual([]);
    expect(await h.owner.employeeBranchAssignment.count({ where: { branchId: b!.id } })).toBe(1);
  });
});
