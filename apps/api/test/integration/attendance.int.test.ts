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

async function world(capacity = 10) {
  const [b] = await makeBranches(h, 1);
  const act = await h.owner.activity.create({ data: { name: `Att Art ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId: b!.id, activityId: act.id, name: `P ${uniq()}` },
  });
  const other = await h.owner.programme.create({
    data: { branchId: b!.id, activityId: act.id, name: `Q ${uniq()}` },
  });
  const cls = await h.owner.class.create({
    data: { branchId: b!.id, programmeId: programme.id, name: `C ${uniq()}`, capacity },
  });
  return { branch: b!, programme, other, cls };
}

async function student(branchId: string) {
  return h.owner.student.create({
    data: { registeredBranchId: branchId, firstName: `S${uniq()}`, lastName: "Att" },
  });
}

async function enrol(studentId: string, programmeId: string) {
  return (
    await owner
      .post(`/students/${studentId}/enrolments`, { programmeId, startDate: "2026-01-01" })
      .expect(201)
  ).body as {
    id: string;
    version: number;
  };
}

async function session(branchId: string, classId: string, localDate: string, hour = 10) {
  const at = (hh: number) => new Date(`${localDate}T${String(hh - 4).padStart(2, "0")}:00:00Z`);
  return h.owner.classSession.create({
    data: { branchId, classId, localDate: new Date(localDate), startsAt: at(hour), endsAt: at(hour + 1) },
  });
}

describe("enrolments, places and the waiting list (CLS-004, OD-036, OD-037)", () => {
  it("enrols at the registered branch only, once per programme", async () => {
    const w = await world();
    const elsewhere = await world();
    const s = await student(w.branch.id);
    await enrol(s.id, w.programme.id);
    expect(
      (
        await owner.post(`/students/${s.id}/enrolments`, {
          programmeId: w.programme.id,
          startDate: "2026-02-01",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await owner.post(`/students/${s.id}/enrolments`, {
          programmeId: elsewhere.programme.id,
          startDate: "2026-02-01",
        })
      ).status,
    ).toBe(400);
    const list = await owner.get(`/students/${s.id}/enrolments`).expect(200);
    expect(list.body.data).toHaveLength(1);
  });

  it("keeps a class within its places, then uses the waiting list in order", async () => {
    const w = await world(2);
    const [a, b, c] = [await student(w.branch.id), await student(w.branch.id), await student(w.branch.id)];
    const [ea, eb, ec] = [
      await enrol(a.id, w.programme.id),
      await enrol(b.id, w.programme.id),
      await enrol(c.id, w.programme.id),
    ];
    const rec = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    expect((await rec.post(`/classes/${w.cls.id}/waitlist`, { enrolmentId: ec.id })).status).toBe(409); // places free
    const ma = await rec
      .post(`/classes/${w.cls.id}/members`, { enrolmentId: ea.id, joinedOn: dubaiDate() })
      .expect(201);
    await rec.post(`/classes/${w.cls.id}/members`, { enrolmentId: eb.id, joinedOn: dubaiDate() }).expect(201);
    expect(
      (await rec.post(`/classes/${w.cls.id}/members`, { enrolmentId: eb.id, joinedOn: dubaiDate() })).status,
    ).toBe(409);
    const full = await rec.post(`/classes/${w.cls.id}/members`, {
      enrolmentId: ec.id,
      joinedOn: dubaiDate(),
    });
    expect(full.status).toBe(409);
    expect(full.body.code).toBe("CLASS_FULL");
    const wait = await rec.post(`/classes/${w.cls.id}/waitlist`, { enrolmentId: ec.id }).expect(201);
    let roster = (await rec.get(`/classes/${w.cls.id}/roster`).expect(200)).body;
    expect(roster.placesLeft).toBe(0);
    expect(roster.waiting.map((x: { studentId: string }) => x.studentId)).toEqual([c.id]);
    // Places cannot drop below the students already in the class.
    expect((await owner.patch(`/classes/${w.cls.id}`, { capacity: 1 }, { "If-Match": '"1"' })).status).toBe(
      409,
    );
    // Someone leaves; the waiting student is placed.
    expect(
      (await rec.post(`/waitlist-entries/${wait.body.id}/place`, { joinedOn: dubaiDate() })).status,
    ).toBe(409);
    await rec
      .post(
        `/class-members/${ma.body.id}/leave`,
        { leftOn: dubaiDate(), reason: "Moved away" },
        { "If-Match": '"1"' },
      )
      .expect(200);
    await rec.post(`/waitlist-entries/${wait.body.id}/place`, { joinedOn: dubaiDate() }).expect(201);
    roster = (await rec.get(`/classes/${w.cls.id}/roster`).expect(200)).body;
    expect(roster.waiting).toHaveLength(0);
    expect(roster.placesTaken).toBe(2);
  });

  it("only enrolments in the class's programme can join it; ending an enrolment leaves its classes", async () => {
    const w = await world();
    const s = await student(w.branch.id);
    const wrong = await enrol(s.id, w.other.id);
    expect(
      (await owner.post(`/classes/${w.cls.id}/members`, { enrolmentId: wrong.id, joinedOn: dubaiDate() }))
        .status,
    ).toBe(400);
    const e = await enrol(s.id, w.programme.id);
    await owner
      .post(`/classes/${w.cls.id}/members`, { enrolmentId: e.id, joinedOn: dubaiDate() })
      .expect(201);
    await owner
      .post(`/enrolments/${e.id}/end`, { endDate: dubaiDate(), reason: "Stopped" }, { "If-Match": '"1"' })
      .expect(200);
    const m = await h.owner.classMember.findFirstOrThrow({ where: { enrolmentId: e.id } });
    expect(m.leftOn).not.toBeNull();
  });
});

describe("attendance registers (ATT-001..005, OD-006, OD-007)", () => {
  it("marks the register in bulk, records edits, and holds the session", async () => {
    const w = await world();
    const [a, b] = [await student(w.branch.id), await student(w.branch.id)];
    for (const s of [a, b]) {
      const e = await enrol(s.id, w.programme.id);
      await owner
        .post(`/classes/${w.cls.id}/members`, { enrolmentId: e.id, joinedOn: "2026-01-05" })
        .expect(201);
    }
    const ses = await session(w.branch.id, w.cls.id, dubaiDate());
    const rec = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    let reg = (await rec.get(`/sessions/${ses.id}/register`).expect(200)).body;
    expect(reg.rows).toHaveLength(2);
    expect(reg.rules.canMark).toBe(true);
    await rec
      .put(`/sessions/${ses.id}/attendance`, {
        marks: [
          { studentId: a.id, status: "present" },
          { studentId: b.id, status: "absent" },
        ],
      })
      .expect(200);
    const again = await rec
      .put(`/sessions/${ses.id}/attendance`, { marks: [{ studentId: b.id, status: "late" }] })
      .expect(200);
    expect(again.body).toEqual({ created: 0, changed: 1 });
    reg = (await rec.get(`/sessions/${ses.id}/register`).expect(200)).body;
    expect(reg.session.status).toBe("held");
    const rb = reg.rows.find((r: { studentId: string }) => r.studentId === b.id).record;
    expect(rb.status).toBe("late");
    expect(rb.changes).toEqual([
      expect.objectContaining({ kind: "edit", oldStatus: "absent", newStatus: "late" }),
    ]);
    // ATT-004: still one record per student.
    expect(await h.owner.attendance.count({ where: { sessionId: ses.id } })).toBe(2);
    // A held session can no longer be cancelled.
    expect(
      (await owner.post(`/sessions/${ses.id}/cancel`, { reason: "late cancel" }, { "If-Match": '"2"' }))
        .status,
    ).toBe(409);
  });

  it("refuses students outside the class unless recorded as a make-up by reception", async () => {
    const w = await world();
    const ses = await session(w.branch.id, w.cls.id, dubaiDate());
    const outsider = await student(w.branch.id);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    expect(
      (
        await rec.put(`/sessions/${ses.id}/attendance`, {
          marks: [{ studentId: outsider.id, status: "present" }],
        })
      ).status,
    ).toBe(400);
    expect(
      (await rec.post(`/sessions/${ses.id}/makeups`, { studentId: outsider.id, status: "present" })).status,
    ).toBe(422);
    await enrol(outsider.id, w.other.id);
    const mk = await rec
      .post(`/sessions/${ses.id}/makeups`, { studentId: outsider.id, status: "present" })
      .expect(201);
    expect(mk.body.isMakeup).toBe(true);
    expect(
      (await rec.post(`/sessions/${ses.id}/makeups`, { studentId: outsider.id, status: "late" })).status,
    ).toBe(409);
  });

  it("after the day, changes are corrections with a reason by someone allowed to correct", async () => {
    const w = await world();
    const s = await student(w.branch.id);
    const e = await enrol(s.id, w.programme.id);
    await owner
      .post(`/classes/${w.cls.id}/members`, { enrolmentId: e.id, joinedOn: "2026-01-05" })
      .expect(201);
    const ses = await session(w.branch.id, w.cls.id, dubaiDate(-1));
    const rec = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    // A forgotten register can still be filled in by reception...
    await rec
      .put(`/sessions/${ses.id}/attendance`, { marks: [{ studentId: s.id, status: "absent" }] })
      .expect(200);
    // ...but changing a mark is now a correction.
    const edit = await rec.put(`/sessions/${ses.id}/attendance`, {
      marks: [{ studentId: s.id, status: "present" }],
    });
    expect(edit.status).toBe(409);
    expect(edit.body.code).toBe("CORRECTION_REQUIRED");
    const rec0 = await h.owner.attendance.findFirstOrThrow({ where: { sessionId: ses.id } });
    expect(
      (
        await rec.post(
          `/attendance/${rec0.id}/correct`,
          { status: "present", reason: "Was there" },
          { "If-Match": '"1"' },
        )
      ).status,
    ).toBe(403);
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: w.branch.id }]);
    expect(
      (
        await manager.post(
          `/attendance/${rec0.id}/correct`,
          { status: "present", reason: "" },
          { "If-Match": '"1"' },
        )
      ).status,
    ).toBe(400);
    const fixed = await manager
      .post(
        `/attendance/${rec0.id}/correct`,
        { status: "present", reason: "Coach confirmed she attended" },
        { "If-Match": '"1"' },
      )
      .expect(200);
    expect(fixed.body.changes).toEqual([
      expect.objectContaining({
        kind: "correction",
        oldStatus: "absent",
        newStatus: "present",
        reason: "Coach confirmed she attended",
      }),
    ]);
    const hist = await manager
      .get(`/students/${s.id}/attendance?from=2026-01-01&to=${dubaiDate()}`)
      .expect(200);
    expect(hist.body.counts.present).toBe(1);
    // The database keeps the change history immutable.
    await expect(
      h.owner.attendanceChange.updateMany({ where: { attendanceId: rec0.id }, data: { reason: "x" } }),
    ).rejects.toThrow();
  });

  it("coaches mark only their own sessions, only on the day", async () => {
    const w = await world();
    const s = await student(w.branch.id);
    const e = await enrol(s.id, w.programme.id);
    await owner
      .post(`/classes/${w.cls.id}/members`, { enrolmentId: e.id, joinedOn: "2026-01-05" })
      .expect(201);
    const emp = await makeEmployee(h);
    const u = await makeUser(h, [{ role: "coach", branchId: w.branch.id }]);
    await h.owner.user.update({ where: { id: u.id }, data: { employeeId: emp.id } });
    const coach = await login(h, u);
    const today = await session(w.branch.id, w.cls.id, dubaiDate(), 9);
    const yesterday = await session(w.branch.id, w.cls.id, dubaiDate(-1), 9);
    const tomorrow = await session(w.branch.id, w.cls.id, dubaiDate(1), 9);
    const notMine = await session(w.branch.id, w.cls.id, dubaiDate(), 15);
    for (const x of [today, yesterday, tomorrow])
      await h.owner
        .$executeRaw`INSERT INTO session_coaches (session_id, branch_id, employee_id, period) VALUES (${x.id}::uuid, ${w.branch.id}::uuid, ${emp.id}::uuid, tstzrange(now(), now()))`;

    await coach
      .put(`/sessions/${today.id}/attendance`, { marks: [{ studentId: s.id, status: "present" }] })
      .expect(200);
    expect(
      (
        await coach.put(`/sessions/${yesterday.id}/attendance`, {
          marks: [{ studentId: s.id, status: "present" }],
        })
      ).status,
    ).toBe(403);
    const early = await coach.put(`/sessions/${tomorrow.id}/attendance`, {
      marks: [{ studentId: s.id, status: "present" }],
    });
    expect(early.status).toBe(409);
    expect(early.body.code).toBe("REGISTER_NOT_OPEN");
    expect((await coach.get(`/sessions/${notMine.id}/register`)).status).toBe(404);
    expect(
      (
        await coach.put(`/sessions/${notMine.id}/attendance`, {
          marks: [{ studentId: s.id, status: "present" }],
        })
      ).status,
    ).toBe(404);
    expect(
      (await coach.post(`/sessions/${today.id}/makeups`, { studentId: s.id, status: "present" })).status,
    ).toBe(403);
  });

  it("other branches cannot see or mark a register", async () => {
    const w = await world();
    const ses = await session(w.branch.id, w.cls.id, dubaiDate());
    const [other] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: other!.id }]);
    expect((await rec.get(`/sessions/${ses.id}/register`)).status).toBe(404);
    expect((await rec.get(`/classes/${w.cls.id}/roster`)).status).toBe(404);
  });
});
