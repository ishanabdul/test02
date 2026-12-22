import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { seedActivities } from "../../src/seed/seed.js";
import { type Client, type Harness, loginAs, makeBranches, startHarness } from "./harness.js";

let h: Harness;
let owner: Client;
beforeAll(async () => {
  h = await startHarness();
  owner = await loginAs(h, [{ role: "owner", branchId: null }]);
});
afterAll(async () => {
  await h.close();
});

const uniq = () => randomUUID().slice(0, 6);

async function activityWithLevels(names = ["White", "Yellow", "Orange"]) {
  const a = await owner.post("/activities", { name: `Art ${uniq()}` }).expect(201);
  const levels: { id: string; sortOrder: number }[] = [];
  for (const n of names)
    levels.push((await owner.post(`/activities/${a.body.id}/levels`, { name: n }).expect(201)).body);
  return { activity: a.body as { id: string; version: number; name: string }, levels };
}

async function student(branchId: string) {
  return h.owner.student.create({
    data: { registeredBranchId: branchId, firstName: `Rank${uniq()}`, lastName: "Tester" },
  });
}

describe("catalogue (ACT-001, ACT-002)", () => {
  it("seeds the initial activities only into an empty catalogue", async () => {
    // The shared test database already has activities from other tests, so seeding adds none.
    await h.owner.activity.create({ data: { name: `Existing ${uniq()}` } });
    expect(await seedActivities(h.owner)).toBe(0);
  });

  it("activities and levels: create, order, rename, deactivate; names unique", async () => {
    const { activity, levels } = await activityWithLevels();
    expect(levels.map((l) => l.sortOrder)).toEqual([0, 1, 2]);
    expect((await owner.post("/activities", { name: activity.name.toUpperCase() })).status).toBe(409);
    expect((await owner.post(`/activities/${activity.id}/levels`, { name: "white" })).status).toBe(409);
    const list = await owner.get("/activities").expect(200);
    const found = list.body.data.find((a: { id: string }) => a.id === activity.id);
    expect(found.levels.map((l: { name: string }) => l.name)).toEqual(["White", "Yellow", "Orange"]);
    // Stale version is refused.
    expect(
      (await owner.patch(`/activities/${activity.id}`, { isActive: false }, { "If-Match": '"9"' })).status,
    ).toBe(412);
    const off = await owner
      .patch(`/activities/${activity.id}`, { isActive: false }, { "If-Match": '"1"' })
      .expect(200);
    expect(off.headers.etag).toBe('W/"2"');
    const active = await owner.get("/activities").expect(200);
    expect(active.body.data.map((a: { id: string }) => a.id)).not.toContain(activity.id);
    const all = await owner.get("/activities?status=all").expect(200);
    expect(all.body.data.map((a: { id: string }) => a.id)).toContain(activity.id);
    const audit = await h.owner.auditLog.findFirst({
      where: { entityId: activity.id, action: "activity.updated" },
    });
    expect(audit).not.toBeNull();
  });

  it("catalogue changes need organisation-wide programme.write", async () => {
    const [b] = await makeBranches(h, 1);
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    expect((await manager.get("/activities")).status).toBe(200);
    expect((await manager.post("/activities", { name: `Art ${uniq()}` })).status).toBe(403);
    expect((await manager.post("/age-groups", { name: `Kids ${uniq()}` })).status).toBe(403);
    const gm = await loginAs(h, [{ role: "general_manager", branchId: null }]);
    expect((await gm.post("/activities", { name: `Art ${uniq()}` })).status).toBe(201);
  });

  it("age groups validate their range", async () => {
    expect((await owner.post("/age-groups", { name: `Bad ${uniq()}`, minAge: 10, maxAge: 5 })).status).toBe(
      400,
    );
    const g = await owner.post("/age-groups", { name: `Kids ${uniq()}`, minAge: 4, maxAge: 7 }).expect(201);
    expect((await owner.patch(`/age-groups/${g.body.id}`, { minAge: 9 }, { "If-Match": '"1"' })).status).toBe(
      400,
    );
    await owner.patch(`/age-groups/${g.body.id}`, { maxAge: 12 }, { "If-Match": '"1"' }).expect(200);
  });
});

describe("programmes (ACT-002)", () => {
  it("are branch-scoped: managers configure only their branch and never see others", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const { activity, levels } = await activityWithLevels();
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: mine!.id }]);
    const p = await manager
      .post("/programmes", {
        branchId: mine!.id,
        activityId: activity.id,
        levelId: levels[0]!.id,
        name: "Kids Karate",
      })
      .expect(201);
    expect(
      (
        await manager.post("/programmes", {
          branchId: mine!.id,
          activityId: activity.id,
          name: "kids karate",
        })
      ).status,
    ).toBe(409);
    const theirs = await owner
      .post("/programmes", { branchId: other!.id, activityId: activity.id, name: "Kids Karate" })
      .expect(201);
    expect(
      (await manager.post("/programmes", { branchId: other!.id, activityId: activity.id, name: "X Y" }))
        .status,
    ).toBe(404);
    expect(
      (await manager.patch(`/programmes/${theirs.body.id}`, { name: "Hijack" }, { "If-Match": '"1"' }))
        .status,
    ).toBe(404);
    const list = await manager.get("/programmes?status=all").expect(200);
    const listed = list.body.data.map((x: { id: string }) => x.id);
    expect(listed).toContain(p.body.id);
    expect(listed).not.toContain(theirs.body.id);
    expect((await manager.get(`/programmes?branchId=${other!.id}`)).status).toBe(403);
    // A receptionist may read but not configure.
    const rec = await loginAs(h, [{ role: "receptionist", branchId: mine!.id }]);
    expect((await rec.get("/programmes")).status).toBe(200);
    expect(
      (await rec.patch(`/programmes/${p.body.id}`, { name: "Nope" }, { "If-Match": '"1"' })).status,
    ).toBe(403);
  });

  it("rejects a level from another activity and an inactive activity", async () => {
    const [b] = await makeBranches(h, 1);
    const one = await activityWithLevels(["A1"]);
    const two = await activityWithLevels(["B1"]);
    expect(
      (
        await owner.post("/programmes", {
          branchId: b!.id,
          activityId: one.activity.id,
          levelId: two.levels[0]!.id,
          name: "Mixed",
        })
      ).status,
    ).toBe(400);
    await owner
      .patch(`/activities/${two.activity.id}`, { isActive: false }, { "If-Match": '"1"' })
      .expect(200);
    expect(
      (await owner.post("/programmes", { branchId: b!.id, activityId: two.activity.id, name: "Old" })).status,
    ).toBe(422);
  });

  it("cannot be added at a deactivated branch", async () => {
    const [b] = await makeBranches(h, 1);
    const { activity } = await activityWithLevels(["L1"]);
    await h.owner.branch.update({
      where: { id: b!.id },
      data: { isActive: false, deactivatedAt: new Date(), deactivationReason: "test" },
    });
    expect(
      (await owner.post("/programmes", { branchId: b!.id, activityId: activity.id, name: "Late" })).status,
    ).toBe(409);
  });
});

describe("ranks (ACT-003, OD-032)", () => {
  it("records awards, shows the current rank per activity, and voids without deleting", async () => {
    const [b] = await makeBranches(h, 1);
    const { activity, levels } = await activityWithLevels();
    const s = await student(b!.id);
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const first = await manager
      .post(`/students/${s.id}/ranks`, {
        activityId: activity.id,
        levelId: levels[0]!.id,
        awardedOn: "2026-01-10",
      })
      .expect(201);
    const second = await manager
      .post(`/students/${s.id}/ranks`, {
        activityId: activity.id,
        levelId: levels[1]!.id,
        awardedOn: "2026-06-10",
      })
      .expect(201);
    let ranks = await manager.get(`/students/${s.id}/ranks`).expect(200);
    expect(ranks.body.current).toHaveLength(1);
    expect(ranks.body.current[0].id).toBe(second.body.id);
    expect(ranks.body.history).toHaveLength(2);

    await manager
      .post(`/student-ranks/${second.body.id}/void`, { reason: "Recorded on the wrong student" })
      .expect(200);
    expect((await manager.post(`/student-ranks/${second.body.id}/void`, { reason: "again" })).status).toBe(
      409,
    );
    ranks = await manager.get(`/students/${s.id}/ranks`).expect(200);
    expect(ranks.body.current[0].id).toBe(first.body.id);
    expect(ranks.body.history).toHaveLength(2); // the voided award stays in history
    expect(ranks.body.history.find((r: { id: string }) => r.id === second.body.id).voidReason).toBe(
      "Recorded on the wrong student",
    );
    const audit = await h.owner.auditLog.findMany({
      where: { entityId: s.id, action: { startsWith: "student.rank." } },
    });
    expect(audit.map((a) => a.action).sort()).toEqual([
      "student.rank.awarded",
      "student.rank.awarded",
      "student.rank.voided",
    ]);
  });

  it("validates the level, the date and the student's status", async () => {
    const [b] = await makeBranches(h, 1);
    const one = await activityWithLevels(["A1"]);
    const two = await activityWithLevels(["B1"]);
    const s = await student(b!.id);
    const award = (body: object) => owner.post(`/students/${s.id}/ranks`, body);
    expect(
      (await award({ activityId: one.activity.id, levelId: two.levels[0]!.id, awardedOn: "2026-01-01" }))
        .status,
    ).toBe(400);
    expect(
      (await award({ activityId: one.activity.id, levelId: one.levels[0]!.id, awardedOn: "2999-01-01" }))
        .status,
    ).toBe(400);
    await h.owner.student.update({ where: { id: s.id }, data: { status: "withdrawn" } });
    expect(
      (await award({ activityId: one.activity.id, levelId: one.levels[0]!.id, awardedOn: "2026-01-01" }))
        .status,
    ).toBe(409);
  });

  it("coaches and receptionists cannot award; other branches see nothing", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const { activity, levels } = await activityWithLevels(["W1"]);
    const s = await student(mine!.id);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: mine!.id }]);
    const body = { activityId: activity.id, levelId: levels[0]!.id, awardedOn: "2026-02-01" };
    expect((await rec.post(`/students/${s.id}/ranks`, body)).status).toBe(403);
    expect((await rec.get(`/students/${s.id}/ranks`)).status).toBe(200);
    const elsewhere = await loginAs(h, [{ role: "branch_manager", branchId: other!.id }]);
    expect((await elsewhere.get(`/students/${s.id}/ranks`)).status).toBe(404);
    expect((await elsewhere.post(`/students/${s.id}/ranks`, body)).status).toBe(404);
    const r = await owner.post(`/students/${s.id}/ranks`, body).expect(201);
    expect((await elsewhere.post(`/student-ranks/${r.body.id}/void`, { reason: "nope" })).status).toBe(404);
  });

  it("the database refuses to change or delete a rank row except voiding", async () => {
    const [b] = await makeBranches(h, 1);
    const { activity, levels } = await activityWithLevels(["W1", "W2"]);
    const s = await student(b!.id);
    const r = await owner
      .post(`/students/${s.id}/ranks`, {
        activityId: activity.id,
        levelId: levels[0]!.id,
        awardedOn: "2026-02-01",
      })
      .expect(201);
    await expect(
      h.owner.studentRank.update({ where: { id: r.body.id }, data: { levelId: levels[1]!.id } }),
    ).rejects.toThrow();
    await expect(h.owner.studentRank.delete({ where: { id: r.body.id } })).rejects.toThrow();
  });
});
