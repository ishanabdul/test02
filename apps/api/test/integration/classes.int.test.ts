import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Client,
  type Harness,
  login,
  loginAs,
  makeBranches,
  makeEmployee,
  makeUser,
  startHarness,
} from "./harness.js";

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
const iso = (d: Date) => d.toISOString().slice(0, 10);
/** A Monday at least a week from now (UTC date), so every generated session is in the future. */
function nextMonday(weeksAhead = 1) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7 * weeksAhead + ((8 - d.getUTCDay()) % 7 || 7));
  return iso(d);
}
const plusDays = (s: string, n: number) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return iso(d);
};

async function coachAt(...branchIds: string[]) {
  const e = await makeEmployee(h);
  for (const b of branchIds)
    await h.owner.employeeBranchAssignment.create({
      data: { employeeId: e.id, branchId: b, position: "Coach", startDate: new Date("2026-01-01") },
    });
  return e;
}

async function setup(branchId: string) {
  const act = await h.owner.activity.create({ data: { name: `Cls Art ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId, activityId: act.id, name: `Prog ${uniq()}` },
  });
  const facility = await owner
    .post("/facilities", { branchId, name: `Mat ${uniq()}`, kind: "mat" })
    .expect(201);
  return { programme, facility: facility.body as { id: string } };
}

async function newClass(
  branchId: string,
  extra: Record<string, unknown> = {},
  ctx?: { programme: { id: string }; facility: { id: string } },
) {
  const s = ctx ?? (await setup(branchId));
  const res = await owner
    .post("/classes", {
      branchId,
      programmeId: s.programme.id,
      name: `Class ${uniq()}`,
      facilityId: s.facility.id,
      capacity: 12,
      ...extra,
    })
    .expect(201);
  return { cls: res.body as { id: string; version: number; branchId: string }, ...s };
}

const weekly = (c: Client, classId: string, monday: string, start = "17:00", end = "18:00", weeks = 4) =>
  c.post(`/classes/${classId}/schedules`, {
    weekday: 1,
    startTime: start,
    endTime: end,
    validFrom: monday,
    generateUntil: plusDays(monday, 7 * (weeks - 1)),
  });

describe("classes and timetable (CLS-001, CLS-002, CLS-006)", () => {
  it("a weekly slot generates sessions at the branch's local time, with the class's coaches", async () => {
    const [b] = await makeBranches(h, 1);
    await h.owner.branch.update({ where: { id: b!.id }, data: { timezone: "Asia/Dubai" } });
    const coach = await coachAt(b!.id);
    const { cls } = await newClass(b!.id, { coaches: [{ employeeId: coach.id, role: "lead" }] });
    const monday = nextMonday();
    const sched = await weekly(owner, cls.id, monday).expect(201);
    expect(sched.body.generatedSessions).toBe(4);
    const list = await owner
      .get(`/sessions?from=${monday}&to=${plusDays(monday, 30)}&classId=${cls.id}`)
      .expect(200);
    expect(list.body.data).toHaveLength(4);
    const first = list.body.data[0];
    expect(first.date).toBe(monday);
    expect(first.startTime).toBe("17:00");
    expect(first.startsAt).toBe(`${monday}T13:00:00.000Z`); // Dubai is UTC+4
    expect(first.coaches).toEqual([{ employeeId: coach.id, fullName: coach.fullName, role: "lead" }]);
    // Generating again adds nothing; extending adds the next weeks only.
    const again = await owner
      .post(`/classes/${cls.id}/sessions/generate`, { until: plusDays(monday, 21) })
      .expect(200);
    expect(again.body.generatedSessions).toBe(0);
    const more = await owner
      .post(`/classes/${cls.id}/sessions/generate`, { until: plusDays(monday, 35) })
      .expect(200);
    expect(more.body.generatedSessions).toBe(2);
    // OD-033: never more than 26 weeks ahead.
    expect(
      (await owner.post(`/classes/${cls.id}/sessions/generate`, { until: plusDays(monday, 400) })).status,
    ).toBe(400);
  });

  it("refuses a slot that double-books the facility, and creates nothing", async () => {
    const [b] = await makeBranches(h, 1);
    const ctx = await setup(b!.id);
    const one = await newClass(b!.id, {}, ctx);
    const two = await newClass(b!.id, {}, ctx);
    const monday = nextMonday();
    await weekly(owner, one.cls.id, monday, "17:00", "18:00").expect(201);
    const clash = await weekly(owner, two.cls.id, monday, "17:30", "18:30");
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("SCHEDULE_CONFLICT");
    expect(clash.body.conflicts).toHaveLength(4);
    expect(clash.body.conflicts[0].reasons).toContain("The facility is booked");
    const detail = await owner.get(`/classes/${two.cls.id}`).expect(200);
    expect(detail.body.schedules).toHaveLength(0);
    // Back-to-back is fine.
    await weekly(owner, two.cls.id, monday, "18:00", "19:00").expect(201);
  });

  it("refuses to double-book a coach, even at a branch the scheduler cannot see", async () => {
    const [a, b] = await makeBranches(h, 2);
    const coach = await coachAt(a!.id, b!.id);
    const one = await newClass(a!.id, { coaches: [{ employeeId: coach.id, role: "lead" }] });
    const monday = nextMonday();
    await weekly(owner, one.cls.id, monday, "17:00", "18:00").expect(201);
    const managerB = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const ctxB = await setup(b!.id);
    const two = await managerB
      .post("/classes", {
        branchId: b!.id,
        programmeId: ctxB.programme.id,
        name: "Evening",
        capacity: 10,
        coaches: [{ employeeId: coach.id, role: "lead" }],
      })
      .expect(201);
    const clash = await weekly(managerB, two.body.id, monday, "17:30", "18:30");
    expect(clash.status).toBe(409);
    expect(clash.body.conflicts[0].reasons).toEqual([`${coach.fullName} teaches another class then`]);
    // The answer names no class, branch or time from the other branch.
    expect(JSON.stringify(clash.body)).not.toContain(one.cls.id);
    // Adding the busy coach to a class that already has sessions at that time is refused too.
    const three = await newClass(b!.id);
    await weekly(owner, three.cls.id, monday, "17:15", "18:15").expect(201);
    const put = await owner.put(
      `/classes/${three.cls.id}/coaches`,
      { coaches: [{ employeeId: coach.id, role: "assistant" }] },
      { "If-Match": `"${three.cls.version}"` },
    );
    expect(put.status).toBe(409);
    expect(put.body.conflicts).toHaveLength(4);
  });

  it("only coaches assigned to the branch can be given a class", async () => {
    const [a, b] = await makeBranches(h, 2);
    const elsewhere = await coachAt(b!.id);
    const ctx = await setup(a!.id);
    const res = await owner.post("/classes", {
      branchId: a!.id,
      programmeId: ctx.programme.id,
      name: "Nope",
      capacity: 10,
      coaches: [{ employeeId: elsewhere.id, role: "lead" }],
    });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("coaches.0.employeeId");
    // A programme from another branch is refused too.
    const other = await setup(b!.id);
    expect(
      (
        await owner.post("/classes", {
          branchId: a!.id,
          programmeId: other.programme.id,
          name: "Mixed",
          capacity: 5,
        })
      ).status,
    ).toBe(400);
  });
});

describe("cancelling and rescheduling (CLS-003)", () => {
  it("cancel keeps the session with its reason; reschedule links a new one", async () => {
    const [b] = await makeBranches(h, 1);
    const { cls } = await newClass(b!.id);
    const monday = nextMonday();
    await weekly(owner, cls.id, monday).expect(201);
    const q = `/sessions?from=${monday}&to=${plusDays(monday, 30)}&classId=${cls.id}`;
    const [s1, s2] = (await owner.get(q).expect(200)).body.data;

    expect(
      (await owner.post(`/sessions/${s1.id}/cancel`, { reason: "" }, { "If-Match": '"1"' })).status,
    ).toBe(400);
    const c = await owner
      .post(`/sessions/${s1.id}/cancel`, { reason: "Public holiday" }, { "If-Match": '"1"' })
      .expect(200);
    expect(c.body.status).toBe("cancelled");
    expect(c.body.cancelReason).toBe("Public holiday");
    expect(
      (await owner.post(`/sessions/${s1.id}/cancel`, { reason: "again" }, { "If-Match": '"2"' })).status,
    ).toBe(409);

    const moved = await owner
      .post(
        `/sessions/${s2.id}/reschedule`,
        { date: plusDays(monday, 9), startTime: "16:00", endTime: "17:00", reason: "Coach travelling" },
        { "If-Match": '"1"' },
      )
      .expect(201);
    expect(moved.body.rescheduledFromId).toBe(s2.id);
    expect(moved.body.date).toBe(plusDays(monday, 9));
    const all = (await owner.get(q).expect(200)).body.data as {
      id: string;
      status: string;
      cancelReason: string;
    }[];
    expect(all).toHaveLength(5);
    expect(all.find((x) => x.id === s2.id)!.cancelReason).toBe("Rescheduled: Coach travelling");
    const live = (await owner.get(`${q}&includeCancelled=false`).expect(200)).body.data;
    expect(live).toHaveLength(3);
    const audit = await h.owner.auditLog.findMany({ where: { entityId: { in: [s1.id, s2.id] } } });
    expect(audit.map((a) => a.action).sort()).toEqual([
      "class.session_cancelled",
      "class.session_rescheduled",
    ]);
  });

  it("ending a slot cancels later sessions and they are never regenerated", async () => {
    const [b] = await makeBranches(h, 1);
    const { cls } = await newClass(b!.id);
    const monday = nextMonday();
    const sched = await weekly(owner, cls.id, monday).expect(201);
    const ended = await owner
      .post(`/class-schedules/${sched.body.id}/end`, { lastDate: plusDays(monday, 7), reason: "Term ends" })
      .expect(200);
    expect(ended.body.cancelledSessions).toBe(2);
    await owner.post(`/classes/${cls.id}/sessions/generate`, { until: plusDays(monday, 60) }).expect(200);
    const live = await owner
      .get(`/sessions?from=${monday}&to=${plusDays(monday, 60)}&classId=${cls.id}&includeCancelled=false`)
      .expect(200);
    expect(live.body.data).toHaveLength(2);
  });

  it("changing coaches updates upcoming sessions; closing a class cancels them", async () => {
    const [b] = await makeBranches(h, 1);
    const first = await coachAt(b!.id);
    const second = await coachAt(b!.id);
    const { cls } = await newClass(b!.id, { coaches: [{ employeeId: first.id, role: "lead" }] });
    const monday = nextMonday();
    await weekly(owner, cls.id, monday).expect(201);
    const v = (await owner.get(`/classes/${cls.id}`).expect(200)).body.version;
    const changed = await owner
      .put(
        `/classes/${cls.id}/coaches`,
        { coaches: [{ employeeId: second.id, role: "lead" }] },
        { "If-Match": `"${v}"` },
      )
      .expect(200);
    expect(changed.body.coaches.map((c: { employeeId: string }) => c.employeeId)).toEqual([second.id]);
    const q = `/sessions?from=${monday}&to=${plusDays(monday, 30)}&classId=${cls.id}`;
    for (const s of (await owner.get(q).expect(200)).body.data)
      expect(s.coaches.map((c: { employeeId: string }) => c.employeeId)).toEqual([second.id]);

    const closed = await owner
      .post(
        `/classes/${cls.id}/close`,
        { reason: "Low numbers" },
        { "If-Match": `"${changed.body.version}"` },
      )
      .expect(200);
    expect(closed.body.isActive).toBe(false);
    expect(closed.body.cancelledSessions).toBe(4);
    expect((await owner.get(`${q}&includeCancelled=false`).expect(200)).body.data).toHaveLength(0);
    expect((await weekly(owner, cls.id, monday)).status).toBe(409);
    await owner.post(`/classes/${cls.id}/reopen`, {}, { "If-Match": `"${closed.body.version}"` }).expect(200);
  });
});

describe("who sees which classes (ATT-005 groundwork)", () => {
  it("a coach sees only classes they coach; other branches see nothing", async () => {
    const [a, b] = await makeBranches(h, 2);
    const coach = await coachAt(a!.id);
    const mine = await newClass(a!.id, { coaches: [{ employeeId: coach.id, role: "lead" }] });
    const notMine = await newClass(a!.id);
    const monday = nextMonday();
    await weekly(owner, mine.cls.id, monday).expect(201);
    await weekly(owner, notMine.cls.id, monday, "19:00", "20:00").expect(201);

    const u = await makeUser(h, [{ role: "coach", branchId: a!.id }]);
    await h.owner.user.update({ where: { id: u.id }, data: { employeeId: coach.id } });
    const c = await login(h, u);
    const classes = (await c.get("/classes").expect(200)).body.data.map((x: { id: string }) => x.id);
    expect(classes).toEqual([mine.cls.id]);
    expect((await c.get(`/classes/${notMine.cls.id}`)).status).toBe(404);
    await c.get(`/classes/${mine.cls.id}`).expect(200);
    const sessions = (await c.get(`/sessions?from=${monday}&to=${plusDays(monday, 30)}`).expect(200)).body
      .data;
    expect(new Set(sessions.map((s: { classId: string }) => s.classId))).toEqual(new Set([mine.cls.id]));
    expect(
      (await c.post(`/sessions/${sessions[0].id}/cancel`, { reason: "nope" }, { "If-Match": '"1"' })).status,
    ).toBe(403);

    const otherManager = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    expect((await otherManager.get(`/classes/${mine.cls.id}`)).status).toBe(404);
    expect(
      (await otherManager.get(`/sessions?from=${monday}&to=${plusDays(monday, 30)}`).expect(200)).body.data,
    ).toEqual([]);
    expect((await otherManager.get(`/sessions?from=${monday}&to=${monday}&branchId=${a!.id}`)).status).toBe(
      403,
    );
  });

  it("the class list without a branch filter shows every class in the caller's scope", async () => {
    const [a, b] = await makeBranches(h, 2);
    const inA = await newClass(a!.id);
    const inB = await newClass(b!.id);

    // Organisation-wide: no filter means every branch (regression: this list used to come back empty).
    const all = (await owner.get("/classes").expect(200)).body.data.map((x: { id: string }) => x.id);
    expect(all).toEqual(expect.arrayContaining([inA.cls.id, inB.cls.id]));
    const byProgramme = (await owner.get(`/classes?programmeId=${inA.programme.id}`).expect(200)).body.data;
    expect(byProgramme.map((x: { id: string }) => x.id)).toEqual([inA.cls.id]);

    // One branch: only that branch, and asking for another branch is refused.
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: a!.id }]);
    const mine = (await manager.get("/classes").expect(200)).body.data.map((x: { id: string }) => x.id);
    expect(mine).toContain(inA.cls.id);
    expect(mine).not.toContain(inB.cls.id);
    expect((await manager.get(`/classes?branchId=${b!.id}`)).status).toBe(403);
  });
});
