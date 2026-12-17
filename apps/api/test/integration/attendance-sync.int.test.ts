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
/** Branch-local dates for the default Asia/Dubai (UTC+4) time zone. */
const dubaiDate = (offsetDays = 0) =>
  new Date(Date.now() + 4 * 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);

/** A class with one member and a coach who uses an offline device. */
async function world() {
  const [b] = await makeBranches(h, 1);
  const act = await h.owner.activity.create({ data: { name: `Sync ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId: b!.id, activityId: act.id, name: `P ${uniq()}` },
  });
  const cls = await h.owner.class.create({
    data: { branchId: b!.id, programmeId: programme.id, name: `C ${uniq()}`, capacity: 10 },
  });
  const s = await h.owner.student.create({
    data: { registeredBranchId: b!.id, firstName: `S${uniq()}`, lastName: "Sync" },
  });
  const e = (
    await owner
      .post(`/students/${s.id}/enrolments`, { programmeId: programme.id, startDate: "2026-01-01" })
      .expect(201)
  ).body as { id: string };
  await owner.post(`/classes/${cls.id}/members`, { enrolmentId: e.id, joinedOn: "2026-01-05" }).expect(201);
  const emp = await makeEmployee(h);
  const u = await makeUser(h, [{ role: "coach", branchId: b!.id }]);
  await h.owner.user.update({ where: { id: u.id }, data: { employeeId: emp.id } });
  const coach = await login(h, u);
  const session = async (localDate: string, hour = 9, mine = true) => {
    const at = (hh: number) => new Date(`${localDate}T${String(hh - 4).padStart(2, "0")}:00:00Z`);
    const x = await h.owner.classSession.create({
      data: {
        branchId: b!.id,
        classId: cls.id,
        localDate: new Date(localDate),
        startsAt: at(hour),
        endsAt: at(hour + 1),
      },
    });
    if (mine)
      await h.owner
        .$executeRaw`INSERT INTO session_coaches (session_id, branch_id, employee_id, period) VALUES (${x.id}::uuid, ${b!.id}::uuid, ${emp.id}::uuid, tstzrange(now(), now()))`;
    return x;
  };
  return { branch: b!, cls, student: s, coach, session };
}

const mark = (sessionId: string, studentId: string, status: string, baseVersion: number | null = null) => ({
  clientUuid: randomUUID(),
  sessionId,
  studentId,
  status,
  baseVersion,
  recordedAtDevice: new Date().toISOString(),
});
const sync = (c: Client, ...marks: ReturnType<typeof mark>[]) =>
  c.post("/attendance/sync", { deviceId: "test-device", marks }).expect(200);

describe("offline attendance (ATT-007, ATT-008, OD-042)", () => {
  it("the offline pack holds only the coach's own registers for today and the next days, names only", async () => {
    const w = await world();
    const today = await w.session(dubaiDate());
    const later = await w.session(dubaiDate(3));
    const notMine = await w.session(dubaiDate(), 15, false);
    await w.session(dubaiDate(-1));
    const pack = (await w.coach.get("/attendance/offline-pack").expect(200)).body;
    expect(pack.data.map((x: { sessionId: string }) => x.sessionId)).toEqual([today.id, later.id]);
    expect(pack.data.map((x: { sessionId: string }) => x.sessionId)).not.toContain(notMine.id);
    expect(Object.keys(pack.data[0].rows[0]).sort()).toEqual([
      "record",
      "studentId",
      "studentName",
      "studentNo",
    ]);
    const reception = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    const all = (await reception.get("/attendance/offline-pack?days=0").expect(200)).body.data;
    expect(all.map((x: { sessionId: string }) => x.sessionId).sort()).toEqual([today.id, notMine.id].sort());
    const accountant = await loginAs(h, [{ role: "accountant", branchId: null }]);
    expect((await accountant.get("/attendance/offline-pack")).status).toBe(403);
  });

  it("a synced mark is applied once, however often the device repeats it", async () => {
    const w = await world();
    const today = await w.session(dubaiDate());
    const m = mark(today.id, w.student.id, "present");
    const first = (await sync(w.coach, m)).body.results;
    expect(first).toEqual([{ clientUuid: m.clientUuid, result: "applied", reasonCode: null }]);
    const again = (await sync(w.coach, m)).body.results;
    expect(again[0].result).toBe("applied");
    expect(await h.owner.attendance.count({ where: { sessionId: today.id } })).toBe(1);
    const rec = await h.owner.attendance.findFirstOrThrow({ where: { sessionId: today.id } });
    expect(rec).toMatchObject({ clientUuid: m.clientUuid, deviceId: "test-device", status: "present" });
    expect((await h.owner.classSession.findUniqueOrThrow({ where: { id: today.id } })).status).toBe("held");
    // Someone else cannot reuse the id.
    const reception = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    expect((await sync(reception, { ...m, status: "absent" })).body.results[0]).toMatchObject({
      result: "rejected",
      reasonCode: "DUPLICATE_ID",
    });
  });

  it("a mark that would replace someone else's change is held for review, then applied by a manager", async () => {
    const w = await world();
    const today = await w.session(dubaiDate());
    await sync(w.coach, mark(today.id, w.student.id, "present"));
    // Reception changes it online while the coach's device still thinks it is version 1.
    await owner
      .put(`/sessions/${today.id}/attendance`, { marks: [{ studentId: w.student.id, status: "late" }] })
      .expect(200);
    const stale = mark(today.id, w.student.id, "absent", 1);
    expect((await sync(w.coach, stale)).body.results[0]).toMatchObject({
      result: "needs_review",
      reasonCode: "CHANGED_ELSEWHERE",
    });
    expect((await h.owner.attendance.findFirstOrThrow({ where: { sessionId: today.id } })).status).toBe(
      "late",
    );

    // The same device repeating its current view (version 2) applies as a same-day edit.
    const fresh = mark(today.id, w.student.id, "excused", 2);
    expect((await sync(w.coach, fresh)).body.results[0].result).toBe("applied");

    const manager = await loginAs(h, [{ role: "branch_manager", branchId: w.branch.id }]);
    const open = (await manager.get("/attendance/sync-reviews").expect(200)).body.data;
    const item = open.find((r: { studentId: string }) => r.studentId === w.student.id);
    expect(item).toMatchObject({
      proposedStatus: "absent",
      currentStatus: "excused",
      reasonCode: "CHANGED_ELSEWHERE",
    });
    expect((await w.coach.get("/attendance/sync-reviews")).status).toBe(403);
    // Applying against a version the manager did not see is refused, so a newer mark is never overwritten.
    expect(
      (
        await manager.post(`/attendance/sync-reviews/${item.id}/resolve`, {
          action: "apply",
          reason: "Coach confirmed",
          currentVersion: item.currentVersion - 1,
        })
      ).status,
    ).toBe(412);
    await manager
      .post(`/attendance/sync-reviews/${item.id}/resolve`, {
        action: "apply",
        reason: "Coach confirmed",
        currentVersion: item.currentVersion,
      })
      .expect(200);
    const rec = await h.owner.attendance.findFirstOrThrow({
      where: { sessionId: today.id },
      include: { changes: true },
    });
    expect(rec.status).toBe("absent");
    expect(rec.changes.at(-1)).toMatchObject({ kind: "correction", reason: "Coach confirmed" });
    expect(
      (
        await manager.post(`/attendance/sync-reviews/${item.id}/resolve`, {
          action: "dismiss",
          reason: "again",
        })
      ).status,
    ).toBe(409);
    const other = await loginAs(h, [{ role: "branch_manager", branchId: (await makeBranches(h, 1))[0]!.id }]);
    expect(
      (await other.get("/attendance/sync-reviews").expect(200)).body.data.map((r: { id: string }) => r.id),
    ).not.toContain(item.id);
    expect(
      (
        await other.post(`/attendance/sync-reviews/${item.id}/resolve`, {
          action: "apply",
          reason: "x x x",
          currentVersion: 1,
        })
      ).status,
    ).toBe(404);
  });

  it("after the day: a coach's late sync waits for review; reception's fills an empty mark", async () => {
    const w = await world();
    const yesterday = await w.session(dubaiDate(-1));
    expect((await sync(w.coach, mark(yesterday.id, w.student.id, "present"))).body.results[0]).toMatchObject({
      result: "needs_review",
      reasonCode: "REGISTER_CLOSED",
    });
    expect(await h.owner.attendance.count({ where: { sessionId: yesterday.id } })).toBe(0);
    const reception = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    expect((await sync(reception, mark(yesterday.id, w.student.id, "late"))).body.results[0].result).toBe(
      "applied",
    );
    // Changing it now needs a correction, so a device change is held.
    expect(
      (await sync(reception, mark(yesterday.id, w.student.id, "absent", 1))).body.results[0],
    ).toMatchObject({
      result: "needs_review",
      reasonCode: "CORRECTION_REQUIRED",
    });
    // Dismissing keeps the record as it was.
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: w.branch.id }]);
    const items = (await manager.get("/attendance/sync-reviews").expect(200)).body.data.filter(
      (r: { sessionId: string }) => r.sessionId === yesterday.id,
    );
    for (const i of items)
      await manager
        .post(`/attendance/sync-reviews/${i.id}/resolve`, {
          action: "dismiss",
          reason: "Marked by reception",
        })
        .expect(200);
    expect((await h.owner.attendance.findFirstOrThrow({ where: { sessionId: yesterday.id } })).status).toBe(
      "late",
    );
    const resolved = (await manager.get("/attendance/sync-reviews?status=resolved").expect(200)).body.data;
    expect(resolved.filter((r: { sessionId: string }) => r.sessionId === yesterday.id)).toHaveLength(2);
  });

  it("the server re-checks everything: cancelled, not yet open, not on the register, other branch", async () => {
    const w = await world();
    const cancelled = await w.session(dubaiDate(), 11);
    await h.owner.classSession.update({
      where: { id: cancelled.id },
      data: { status: "cancelled", cancelledAt: new Date(), cancelReason: "Holiday" },
    });
    const tomorrow = await w.session(dubaiDate(1));
    const today = await w.session(dubaiDate());
    const stranger = await h.owner.student.create({
      data: { registeredBranchId: w.branch.id, firstName: "Not", lastName: "Member" },
    });
    const elsewhere = await world();
    const foreign = await elsewhere.session(dubaiDate());
    const res = (
      await sync(
        w.coach,
        mark(cancelled.id, w.student.id, "present"),
        mark(tomorrow.id, w.student.id, "present"),
        mark(today.id, stranger.id, "present"),
        mark(foreign.id, elsewhere.student.id, "present"),
      )
    ).body.results.map((r: { result: string; reasonCode: string }) => `${r.result}:${r.reasonCode}`);
    expect(res).toEqual([
      "rejected:SESSION_CANCELLED",
      "rejected:REGISTER_NOT_OPEN",
      "rejected:NOT_ON_REGISTER",
      "rejected:NOT_FOUND",
    ]);
    expect(await h.owner.attendance.count({ where: { sessionId: foreign.id } })).toBe(0);
  });

  it("a second tap sent while the first was on its way is not held as someone else's change", async () => {
    const w = await world();
    const today = await w.session(dubaiDate(), 12);
    await sync(w.coach, mark(today.id, w.student.id, "present"));
    // The device still had no version for this student when the coach tapped again.
    expect((await sync(w.coach, mark(today.id, w.student.id, "late"))).body.results[0].result).toBe(
      "applied",
    );
    expect((await h.owner.attendance.findFirstOrThrow({ where: { sessionId: today.id } })).status).toBe(
      "late",
    );
  });

  it("a review shows the mark as it is now and applies only against it, and only for a student on the register", async () => {
    const w = await world();
    const yesterday = await w.session(dubaiDate(-1), 13);
    await sync(w.coach, mark(yesterday.id, w.student.id, "present"));
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: w.branch.id }]);
    const find = async () =>
      (await manager.get("/attendance/sync-reviews").expect(200)).body.data.find(
        (r: { sessionId: string }) => r.sessionId === yesterday.id,
      );
    const held = await find();
    expect(held).toMatchObject({ reasonCode: "REGISTER_CLOSED", currentStatus: null, currentVersion: null });

    // Reception records "excused" afterwards; the review now shows it.
    const reception = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    expect((await sync(reception, mark(yesterday.id, w.student.id, "excused"))).body.results[0].result).toBe(
      "applied",
    );
    const now = await find();
    expect(now).toMatchObject({ currentStatus: "excused", currentVersion: 1 });
    // Applying with what the manager saw before is refused.
    expect(
      (
        await manager.post(`/attendance/sync-reviews/${held.id}/resolve`, {
          action: "apply",
          reason: "Coach confirmed",
          currentVersion: null,
        })
      ).status,
    ).toBe(412);
    expect(
      (
        await manager.post(`/attendance/sync-reviews/${held.id}/resolve`, {
          action: "apply",
          reason: "Coach confirmed",
        })
      ).status,
    ).toBe(400);
    expect((await h.owner.attendance.findFirstOrThrow({ where: { sessionId: yesterday.id } })).status).toBe(
      "excused",
    );

    // A held mark for a student who has since left the class is not applied.
    const before = await w.session(dubaiDate(-2), 14);
    await sync(w.coach, mark(before.id, w.student.id, "present"));
    const left = (await manager.get("/attendance/sync-reviews").expect(200)).body.data.find(
      (r: { sessionId: string }) => r.sessionId === before.id,
    );
    await h.owner.classMember.updateMany({
      where: { classId: w.cls.id, studentId: w.student.id },
      data: { leftOn: new Date(dubaiDate(-3)), leftReason: "Moved" },
    });
    const res = await manager.post(`/attendance/sync-reviews/${left.id}/resolve`, {
      action: "apply",
      reason: "Coach confirmed",
      currentVersion: null,
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("NOT_ON_REGISTER");
  });

  it("an applied review is linked to the student's place in the class", async () => {
    const w = await world();
    const yesterday = await w.session(dubaiDate(-1), 15);
    await sync(w.coach, mark(yesterday.id, w.student.id, "late"));
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: w.branch.id }]);
    const item = (await manager.get("/attendance/sync-reviews").expect(200)).body.data.find(
      (r: { sessionId: string }) => r.sessionId === yesterday.id,
    );
    await manager
      .post(`/attendance/sync-reviews/${item.id}/resolve`, {
        action: "apply",
        reason: "Coach confirmed",
        currentVersion: null,
      })
      .expect(200);
    const rec = await h.owner.attendance.findFirstOrThrow({ where: { sessionId: yesterday.id } });
    expect(rec).toMatchObject({ status: "late", isMakeup: false });
    expect(rec.classMemberId).not.toBeNull();
  });

  it("sync history cannot be rewritten", async () => {
    const w = await world();
    const today = await w.session(dubaiDate());
    const m = mark(today.id, w.student.id, "present");
    await sync(w.coach, m);
    await expect(
      h.owner
        .$executeRaw`UPDATE attendance_sync_items SET status = 'absent' WHERE client_uuid = ${m.clientUuid}::uuid`,
    ).rejects.toThrow(/cannot change/);
    await expect(
      h.owner.$executeRaw`DELETE FROM attendance_sync_items WHERE client_uuid = ${m.clientUuid}::uuid`,
    ).rejects.toThrow();
  });
});
