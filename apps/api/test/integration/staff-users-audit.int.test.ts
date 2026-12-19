import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Harness,
  login,
  loginAs,
  makeBranches,
  makeEmployee,
  makeUser,
  PASSWORD,
  startHarness,
} from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

describe("staff assignments (BRN-005, HR-001)", () => {
  it("one employee can work at several branches; each manager sees only their branch's assignment", async () => {
    const [b1, b2] = await makeBranches(h, 2);
    const hr = await loginAs(h, [{ role: "hr_payroll", branchId: null }]);
    const created = await hr
      .post("/employees", {
        employeeNo: `EMP${Date.now()}`,
        fullName: "Multi Branch Coach",
        initialAssignment: { branchId: b1!.id, position: "Coach", startDate: "2026-09-01" },
      })
      .expect(201);
    const empId = created.body.id as string;
    await hr
      .post(`/employees/${empId}/assignments`, {
        branchId: b2!.id,
        position: "Coach",
        startDate: "2026-10-01",
      })
      .expect(201);
    expect(
      (
        await hr.post(`/employees/${empId}/assignments`, {
          branchId: b2!.id,
          position: "Coach",
          startDate: "2026-10-01",
        })
      ).status,
    ).toBe(409);

    const m1 = await loginAs(h, [{ role: "branch_manager", branchId: b1!.id }]);
    const e = await m1.get(`/employees/${empId}`).expect(200);
    expect(e.body.assignments.map((a: { branchId: string }) => a.branchId)).toEqual([b1!.id]);
    expect((await m1.get(`/branches/${b2!.id}/staff`)).status).toBe(404);

    // Manager of b1 cannot end the b2 assignment (it is invisible → 404).
    const b2Assignment = await h.owner.employeeBranchAssignment.findFirstOrThrow({
      where: { employeeId: empId, branchId: b2!.id },
    });
    expect(
      (
        await m1.post(
          `/employee-assignments/${b2Assignment.id}/end`,
          { endDate: "2026-12-01", reason: "moved" },
          { "If-Match": '"1"' },
        )
      ).status,
    ).toBe(404);
  });

  it("ending an assignment keeps it as history; managers can designate a branch manager", async () => {
    const [b] = await makeBranches(h, 1);
    const emp = await makeEmployee(h);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const hr = await loginAs(h, [{ role: "hr_payroll", branchId: null }]);
    const a = await hr
      .post(`/employees/${emp.id}/assignments`, {
        branchId: b!.id,
        position: "Receptionist",
        startDate: "2026-11-01",
      })
      .expect(201);
    const promoted = await mgr
      .patch(`/employee-assignments/${a.body.id}`, { isManager: true }, { "If-Match": '"1"' })
      .expect(200);
    expect(promoted.body.isManager).toBe(true);
    expect(
      (
        await mgr.post(
          `/employee-assignments/${a.body.id}/end`,
          { endDate: "2026-10-01", reason: "x reason" },
          { "If-Match": '"2"' },
        )
      ).status,
    ).toBe(400);
    await mgr
      .post(
        `/employee-assignments/${a.body.id}/end`,
        { endDate: "2026-12-10", reason: "Resigned" },
        { "If-Match": '"2"' },
      )
      .expect(200);
    expect((await mgr.get(`/branches/${b!.id}/staff`)).body.data).toHaveLength(0);
    const all = await mgr.get(`/branches/${b!.id}/staff?includeEnded=true`).expect(200);
    expect(all.body.data[0]).toMatchObject({
      endDate: "2026-12-10",
      endReason: "Resigned",
      isCurrent: false,
    });
  });

  it("a manager cannot pull in an employee they cannot see; unknown branches are 404", async () => {
    const [b1, b2] = await makeBranches(h, 2);
    const emp = await makeEmployee(h);
    await h.owner.employeeBranchAssignment.create({
      data: { employeeId: emp.id, branchId: b2!.id, position: "Coach", startDate: new Date("2026-01-01") },
    });
    const m1 = await loginAs(h, [{ role: "branch_manager", branchId: b1!.id }]);
    const res = await m1.post(`/employees/${emp.id}/assignments`, {
      branchId: b1!.id,
      position: "Coach",
      startDate: "2026-12-01",
    });
    expect(res.status).toBe(404);
    expect(
      await h.owner.employeeBranchAssignment.count({ where: { employeeId: emp.id, branchId: b1!.id } }),
    ).toBe(0);
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    expect((await owner.get(`/branches/${randomUUID()}/staff`)).status).toBe(404);
  });

  it("an employee visible through a past assignment can be read but not edited (403, not 404)", async () => {
    const [b] = await makeBranches(h, 1);
    const emp = await makeEmployee(h);
    await h.owner.employeeBranchAssignment.create({
      data: {
        employeeId: emp.id,
        branchId: b!.id,
        position: "Coach",
        startDate: new Date("2025-01-01"),
        endDate: new Date("2025-12-31"),
        endReason: "Left",
      },
    });
    const role = await h.owner.role.create({
      data: {
        key: `branch_hr2_${Date.now()}`,
        name: "Branch HR 2",
        permissions: ["employee.read", "employee.write"],
      },
    });
    const u = await makeUser(h, []);
    await h.owner.roleAssignment.create({ data: { userId: u.id, roleId: role.id, branchId: b!.id } });
    const c = await login(h, u);
    await c.get(`/employees/${emp.id}`).expect(200);
    expect(
      (await c.patch(`/employees/${emp.id}`, { fullName: "Changed Name" }, { "If-Match": '"1"' })).status,
    ).toBe(403);
  });

  it("branch-scoped users cannot create employees outside their branches", async () => {
    const [b1, b2] = await makeBranches(h, 2);
    const role = await h.owner.role.create({
      data: {
        key: `branch_hr_${Date.now()}`,
        name: "Branch HR",
        permissions: ["employee.read", "employee.write", "branch.staff.assign", "branch.read"],
      },
    });
    const u = await makeUser(h, []);
    await h.owner.roleAssignment.create({ data: { userId: u.id, roleId: role.id, branchId: b1!.id } });
    const c = await login(h, u);
    const body = (branchId: string) => ({
      employeeNo: `X${Date.now()}${branchId.slice(0, 4)}`,
      fullName: "Someone New",
      initialAssignment: { branchId, position: "Coach", startDate: "2026-12-01" },
    });
    expect((await c.post("/employees", { employeeNo: "NOASSIGN1", fullName: "No Branch" })).status).toBe(400);
    expect((await c.post("/employees", body(b2!.id))).status).toBe(403);
    await c.post("/employees", body(b1!.id)).expect(201);
  });
});

describe("users and roles (SEC-005, SEC-006)", () => {
  it("creates a user with a one-time temporary password and a branch role", async () => {
    const [b] = await makeBranches(h, 1);
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const email = `new${Date.now()}@example.test`;
    const created = await owner.post("/users", { email, fullName: "New Receptionist" }).expect(201);
    expect(created.headers["cache-control"]).toBe("no-store");
    const temp = created.body.temporaryPassword as string;
    expect(temp).toHaveLength(20);
    const stored = await h.owner.user.findUniqueOrThrow({ where: { email } });
    expect(stored.passwordHash).not.toContain(temp);
    expect(JSON.stringify(created.body)).not.toContain("passwordHash");

    const roles = (await owner.get("/roles").expect(200)).body.data as { id: string; key: string }[];
    const receptionist = roles.find((r) => r.key === "receptionist")!;
    await owner
      .post(`/users/${stored.id}/role-assignments`, { roleId: receptionist.id, branchId: b!.id })
      .expect(201);
    expect(
      (await owner.post(`/users/${stored.id}/role-assignments`, { roleId: receptionist.id, branchId: b!.id }))
        .status,
    ).toBe(409);

    const c = await login(h, { id: stored.id, email }, temp);
    expect((await c.get("/branches")).body.code).toBe("PASSWORD_CHANGE_REQUIRED");
  });

  it("prevents privilege escalation and self-lockout", async () => {
    const limitedAdmin = await h.owner.role.create({
      data: {
        key: `user_admin_${Date.now()}`,
        name: "User admin",
        permissions: ["security.users.manage", "branch.read"],
      },
    });
    const u = await makeUser(h, []);
    await h.owner.roleAssignment.create({ data: { userId: u.id, roleId: limitedAdmin.id, branchId: null } });
    const admin = await login(h, u);
    const target = await makeUser(h, []);
    const ownerRole = await h.owner.role.findUniqueOrThrow({ where: { key: "owner" } });
    expect(
      (await admin.post(`/users/${target.id}/role-assignments`, { roleId: ownerRole.id, branchId: null }))
        .status,
    ).toBe(403);
    expect(
      (await admin.post(`/users/${u.id}/role-assignments`, { roleId: ownerRole.id, branchId: null })).status,
    ).toBe(403);

    const own = await h.owner.roleAssignment.findFirstOrThrow({ where: { userId: u.id } });
    expect((await admin.post(`/role-assignments/${own.id}/revoke`, { reason: "oops" })).status).toBe(422);
    expect((await admin.post(`/users/${u.id}/disable`, { reason: "oops" })).status).toBe(422);
  });

  it("security administration is organisation-only, even if a branch role lists it", async () => {
    const [b] = await makeBranches(h, 1);
    const ownerRole = await h.owner.role.findUniqueOrThrow({ where: { key: "owner" } });
    const u = await makeUser(h, []);
    await h.owner.roleAssignment.create({ data: { userId: u.id, roleId: ownerRole.id, branchId: b!.id } });
    const c = await login(h, u);
    expect((await c.get("/users")).status).toBe(403);
    expect((await c.post("/branches", { code: "BRORG1", name: "Should fail" })).status).toBe(403);
    await c.get(`/branches/${b!.id}`).expect(200);
  });

  it("revoking a role takes effect on the next request; assignments are kept as history", async () => {
    const [b] = await makeBranches(h, 1);
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const u = await makeUser(h, [{ role: "branch_manager", branchId: b!.id }]);
    const c = await login(h, u);
    await c.get(`/branches/${b!.id}`).expect(200);
    const ra = await h.owner.roleAssignment.findFirstOrThrow({ where: { userId: u.id } });
    await owner.post(`/role-assignments/${ra.id}/revoke`, { reason: "Changed role" }).expect(200);
    expect((await c.get(`/branches/${b!.id}`)).status).toBe(403);
    const after = await h.owner.roleAssignment.findUniqueOrThrow({ where: { id: ra.id } });
    expect(after.revokedAt).not.toBeNull();
  });

  it("system roles are read-only; custom roles validate permissions", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const sys = await h.owner.role.findUniqueOrThrow({ where: { key: "coach" } });
    expect(
      (await owner.patch(`/roles/${sys.id}`, { name: "Changed" }, { "If-Match": `"${sys.version}"` })).status,
    ).toBe(422);
    expect(
      (
        await owner.post("/roles", {
          key: `bad_${Date.now()}`,
          name: "Bad",
          permissions: ["branch.read", "launch.missiles"],
        })
      ).status,
    ).toBe(400);
    const ok = await owner
      .post("/roles", {
        key: `front_${Date.now()}`,
        name: "Front desk lite",
        permissions: ["student.read", "branch.read"],
      })
      .expect(201);
    expect(ok.body.permissions).toEqual(["branch.read", "student.read"]);
  });

  it("a custom role may start with no permissions", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const res = await owner.post("/roles", {
      key: `placeholder_${Date.now()}`,
      name: "Placeholder",
      permissions: [],
    });
    expect(res.status).toBe(201);
    expect(res.body.permissions).toEqual([]);
  });

  it("admin password reset revokes sessions and forces a change", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const u = await makeUser(h, []);
    const c = await login(h, u);
    const r = await owner.post(`/users/${u.id}/reset-password`, { reason: "Forgot password" }).expect(200);
    await c.get("/auth/me").expect(401);
    await h.http.post("/api/v1/auth/login").send({ email: u.email, password: PASSWORD }).expect(401);
    const c2 = await login(h, u, r.body.temporaryPassword);
    expect((await c2.get("/auth/me")).body.user.mustChangePassword).toBe(true);
  });
});

describe("audit log (SEC-008)", () => {
  it("branch-scoped auditors see only their branches' entries; org-level entries need org scope", async () => {
    const [b1, b2] = await makeBranches(h, 2);
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    for (const b of [b1!, b2!])
      await owner.patch(`/branches/${b.id}`, { city: "Sharjah" }, { "If-Match": '"1"' }).expect(200);
    await owner
      .post("/users", { email: `aud${Date.now()}@example.test`, fullName: "Org Level Event" })
      .expect(201);

    const auditor = await loginAs(h, [{ role: "auditor", branchId: b1!.id }]);
    const res = await auditor.get("/audit-log?limit=200").expect(200);
    const branches = new Set(res.body.data.map((e: { branchId: string | null }) => e.branchId));
    expect([...branches]).toEqual([b1!.id]);
    expect((await auditor.get(`/audit-log?branchId=${b2!.id}`)).status).toBe(403);

    const orgAuditor = await loginAs(h, [{ role: "auditor", branchId: null }]);
    const all = await orgAuditor.get("/audit-log?entity=user&limit=5").expect(200);
    expect(all.body.data.length).toBeGreaterThan(0);
    expect(JSON.stringify(all.body)).not.toMatch(/passwordHash|tokenHash/);
    const withActor = all.body.data.find((e: { actorUserId: string | null }) => e.actorUserId);
    expect(withActor.actor).toMatchObject({ id: withActor.actorUserId, fullName: expect.any(String) });
  });

  it("paginates newest first with a cursor", async () => {
    const orgAuditor = await loginAs(h, [{ role: "auditor", branchId: null }]);
    const p1 = await orgAuditor.get("/audit-log?limit=2").expect(200);
    expect(p1.body.data).toHaveLength(2);
    const p2 = await orgAuditor.get(`/audit-log?limit=2&cursor=${p1.body.nextCursor}`).expect(200);
    expect(BigInt(p2.body.data[0].id)).toBeLessThan(BigInt(p1.body.data[1].id));
  });
});
