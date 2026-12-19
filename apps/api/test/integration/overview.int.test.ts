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

describe("GET /dashboard (RPT-001 v1)", () => {
  /** A branch with one active student, one current and one ending membership, and a session today. */
  async function branchWithActivity() {
    const [b] = await makeBranches(h, 1);
    const act = await h.owner.activity.create({ data: { name: `Dash ${Date.now()}${Math.random()}` } });
    const prog = await h.owner.programme.create({ data: { branchId: b!.id, activityId: act.id, name: "P" } });
    const cls = await h.owner.class.create({
      data: { branchId: b!.id, programmeId: prog.id, name: "C", capacity: 5 },
    });
    const st = await h.owner.student.create({
      data: { registeredBranchId: b!.id, firstName: "Dash", lastName: "Board" },
    });
    const en = await h.owner.enrolment.create({
      data: { branchId: b!.id, studentId: st.id, programmeId: prog.id, startDate: new Date("2026-01-01") },
    });
    const plan = await h.owner.membershipPlan.create({
      data: { branchId: b!.id, name: "M", durationMonths: 1, price: "1", currency: "AED" },
    });
    // Branch-local today for the default Asia/Dubai time zone.
    const today = new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 10);
    const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000);
    await h.owner.membership.create({
      data: {
        branchId: b!.id,
        studentId: st.id,
        enrolmentId: en.id,
        planId: plan.id,
        planName: "M",
        durationMonths: 1,
        price: "1",
        registrationFee: "0",
        currency: "AED",
        startDate: day(-20),
        endDate: day(5),
      },
    });
    const ses = await h.owner.classSession.create({
      data: {
        branchId: b!.id,
        classId: cls.id,
        localDate: day(0),
        startsAt: new Date(`${today}T23:00:00Z`),
        endsAt: new Date(`${today}T23:30:00Z`),
        status: "held",
      },
    });
    await h.owner.attendance.create({
      data: { branchId: b!.id, sessionId: ses.id, studentId: st.id, status: "late" },
    });
    return { branch: b!, student: st };
  }

  it("counts each block within the caller's branches only", async () => {
    const mine = await branchWithActivity();
    const other = await branchWithActivity();
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: mine.branch.id }]);
    const d = (await manager.get("/dashboard").expect(200)).body;
    expect(d.students).toEqual({ active: 1, newLast30Days: 1 });
    expect(d.today).toEqual({ sessions: 1, cancelled: 0, registersTaken: 1 });
    expect(d.attendance7Days).toEqual({ present: 0, late: 1, absent: 0, excused: 0 });
    expect(d.memberships.current).toBe(1);
    expect(d.memberships.endingSoon.map((m: { studentId: string }) => m.studentId)).toEqual([
      mine.student.id,
    ]);
    expect((await manager.get(`/dashboard?branchId=${other.branch.id}`)).status).toBe(403);

    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const both = (await owner.get(`/dashboard?branchId=${mine.branch.id},${other.branch.id}`).expect(200))
      .body;
    expect(both.students.active).toBe(2);
    expect(both.memberships.endingSoon).toHaveLength(2);
  });

  it("blocks the caller has no permission for are null", async () => {
    const b = await branchWithActivity();
    const coach = await loginAs(h, [{ role: "coach", branchId: b.branch.id }]);
    const d = (await coach.get("/dashboard").expect(200)).body;
    expect(d).toEqual({ students: null, today: null, attendance7Days: null, memberships: null, money: null });
  });
});
