import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Harness, loginAs, makeBranches, makeEmployee, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

describe("branches are data (BRN-001..009)", () => {
  it("an organisation-wide user sees every branch, however many exist", async () => {
    const created = await makeBranches(h);
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const res = await owner.get("/branches").expect(200);
    const ids = res.body.data.map((b: { id: string }) => b.id);
    for (const b of created) expect(ids).toContain(b.id);
    expect(ids).toHaveLength(await h.owner.branch.count());
  });

  it("a branch manager sees only their own branches; other branches are 404", async () => {
    const bs = await makeBranches(h);
    const mine = bs[0]!;
    const other = bs[bs.length - 1]!;
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: mine.id }]);
    const list = await mgr.get("/branches").expect(200);
    expect(list.body.data.map((b: { id: string }) => b.id)).toEqual([mine.id]);
    await mgr.get(`/branches/${mine.id}`).expect(200);
    expect((await mgr.get(`/branches/${other.id}`)).status).toBe(404);
    expect((await mgr.get(`/branches?branchId=${other.id}`)).status).toBe(403);
    expect((await mgr.patch(`/branches/${other.id}`, { name: "Hijack" }, { "If-Match": '"1"' })).status).toBe(
      404,
    );
  });

  it("a newly created branch is immediately covered by organisation-wide roles (no code change)", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const auditor = await loginAs(h, [{ role: "auditor", branchId: null }]);
    const code = `N${Date.now().toString(36).toUpperCase().slice(-6)}`;
    const created = await owner
      .post("/branches", { code, name: "Brand New Branch", city: "Ajman" })
      .expect(201);
    expect(created.headers.etag).toBe('W/"1"');
    expect(created.body).toMatchObject({ code, isActive: true, timezone: "Asia/Dubai", currency: "AED" });
    await auditor.get(`/branches/${created.body.id}`).expect(200);
    expect((await owner.post("/branches", { code, name: "Duplicate" })).status).toBe(409);
  });

  it("branch managers cannot create, activate or deactivate branches", async () => {
    const [b] = await makeBranches(h, 1);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    expect((await mgr.post("/branches", { code: "MGRX", name: "Mine now" })).status).toBe(403);
    expect(
      (await mgr.post(`/branches/${b!.id}/deactivate`, { reason: "closing" }, { "If-Match": '"1"' })).status,
    ).toBe(403);
  });

  it("updates need the current version (428 missing, 412 stale) and are audited", async () => {
    const [b] = await makeBranches(h, 1);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    expect((await mgr.patch(`/branches/${b!.id}`, { phone: "+971 6 000 0000" })).status).toBe(428);
    expect(
      (await mgr.patch(`/branches/${b!.id}`, { phone: "+971 6 000 0000" }, { "If-Match": '"9"' })).status,
    ).toBe(412);
    const ok = await mgr
      .patch(`/branches/${b!.id}`, { phone: "+971 6 000 0000" }, { "If-Match": 'W/"1"' })
      .expect(200);
    expect(ok.body.version).toBe(2);
    expect((await mgr.patch(`/branches/${b!.id}`, { code: "CHANGED" }, { "If-Match": '"2"' })).status).toBe(
      400,
    );
    const audit = await h.owner.auditLog.findFirstOrThrow({
      where: { entityId: b!.id, action: "branch.updated" },
    });
    expect(audit.actorUserId).toBe(mgr.userId);
    expect((audit.after as { phone: string }).phone).toBe("+971 6 000 0000");
  });

  it("deactivation needs a reason, keeps all history, blocks new assignments, and can be reversed", async () => {
    const [b] = await makeBranches(h, 1);
    const emp = await makeEmployee(h);
    await h.owner.employeeBranchAssignment.create({
      data: { employeeId: emp.id, branchId: b!.id, position: "Coach", startDate: new Date("2026-01-01") },
    });
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);

    expect((await owner.post(`/branches/${b!.id}/deactivate`, {}, { "If-Match": '"1"' })).status).toBe(400);
    const off = await owner
      .post(`/branches/${b!.id}/deactivate`, { reason: "Lease ended" }, { "If-Match": '"1"' })
      .expect(200);
    expect(off.body).toMatchObject({ isActive: false, deactivationReason: "Lease ended", version: 2 });
    expect(
      (await owner.post(`/branches/${b!.id}/deactivate`, { reason: "again" }, { "If-Match": '"2"' })).status,
    ).toBe(409);

    // History is still there and still readable.
    await owner.get(`/branches/${b!.id}`).expect(200);
    const staff = await owner.get(`/branches/${b!.id}/staff`).expect(200);
    expect(staff.body.data).toHaveLength(1);
    expect(
      (await owner.get("/branches?status=inactive")).body.data.map((x: { id: string }) => x.id),
    ).toContain(b!.id);

    // No new work at an inactive branch.
    const emp2 = await makeEmployee(h);
    const blocked = await owner.post(`/employees/${emp2.id}/assignments`, {
      branchId: b!.id,
      position: "Coach",
      startDate: "2026-12-01",
    });
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe("BRANCH_INACTIVE");

    await owner.post(`/branches/${b!.id}/activate`, {}, { "If-Match": '"2"' }).expect(200);
    await owner
      .post(`/employees/${emp2.id}/assignments`, {
        branchId: b!.id,
        position: "Coach",
        startDate: "2026-12-01",
      })
      .expect(201);
    const actions = (
      await h.owner.auditLog.findMany({ where: { entityId: b!.id }, orderBy: { id: "asc" } })
    ).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["branch.deactivated", "branch.activated"]));
  });

  it("validates input and returns problem+json", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    const bad = await owner.post("/branches", { code: "x", name: "", timezone: "Mars/Olympus", extra: 1 });
    expect(bad.status).toBe(400);
    expect(bad.headers["content-type"]).toMatch(/application\/problem\+json/);
    expect(bad.body.code).toBe("VALIDATION_FAILED");
    expect(bad.body.requestId).toBeTruthy();
    expect((await owner.get(`/branches/not-a-uuid`)).status).toBe(400);
    expect((await owner.get(`/branches/${randomUUID()}`)).status).toBe(404);
  });
});
