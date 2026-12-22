import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Client, type Harness, loginAs, makeBranches, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

const uniq = () => randomUUID().slice(0, 6);
const phone = () => `+97150${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;

async function register(c: Client, branchId: string, extra: Record<string, unknown> = {}) {
  const res = await c.post("/students", {
    registeredBranchId: branchId,
    firstName: `Aisha${uniq()}`,
    lastName: `Rahman${uniq()}`,
    dateOfBirth: "2015-04-02",
    ...extra,
  });
  if (res.status !== 201) throw new Error(`register failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; studentNo: string; version: number; firstName: string; lastName: string };
}

describe("students (STU-001..004, STU-007, GRD-001..002)", () => {
  it("registers a student with an RB-###### number and audit entry (OD-004)", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id, { phone: "+971 50 123 4567", gender: "female" });
    expect(s.studentNo).toMatch(/^RB-\d{6}$/);
    expect((s as unknown as { phone: string }).phone).toBe("+971501234567");
    const got = await rec.get(`/students/${s.id}`).expect(200);
    expect(got.headers.etag).toBe('W/"1"');
    expect(got.body.statusHistory).toHaveLength(1);
    expect(got.body.canReadMedical).toBe(false); // receptionists do not hold student.medical.read
    const audit = await h.owner.auditLog.findFirstOrThrow({
      where: { entityId: s.id, action: "student.created" },
    });
    expect(audit.branchId).toBe(b!.id);
  });

  it("branch scope: other branches' students are invisible (404) and never listed", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const ownerAll = await loginAs(h, [{ role: "owner", branchId: null }]);
    const theirs = await register(ownerAll, other!.id);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: mine!.id }]);
    await register(rec, mine!.id);
    expect((await rec.get(`/students/${theirs.id}`)).status).toBe(404);
    expect((await rec.patch(`/students/${theirs.id}`, { notes: "x" }, { "If-Match": '"1"' })).status).toBe(
      404,
    );
    expect(
      (
        await rec.post(`/students/${theirs.id}/guardians`, {
          relationship: "Mother",
          guardian: { fullName: "Hijack", phone: phone() },
        })
      ).status,
    ).toBe(404);
    const list = await rec.get("/students?limit=200").expect(200);
    expect(list.body.data.map((s: { id: string }) => s.id)).not.toContain(theirs.id);
    expect(
      list.body.data.every((s: { registeredBranchId: string }) => s.registeredBranchId === mine!.id),
    ).toBe(true);
    expect((await rec.get(`/students?branchId=${other!.id}`)).status).toBe(403);
    // Cannot register a student at a branch outside scope.
    expect(
      (await rec.post("/students", { registeredBranchId: other!.id, firstName: "A", lastName: "B" })).status,
    ).toBe(404);
  });

  it("a coach (no student.read) cannot list or read students", async () => {
    const [b] = await makeBranches(h, 1);
    const coach = await loginAs(h, [{ role: "coach", branchId: b!.id }]);
    expect((await coach.get("/students")).status).toBe(403);
  });

  it("cannot register at an inactive branch", async () => {
    const [b] = await makeBranches(h, 1);
    await h.owner.branch.update({
      where: { id: b!.id },
      data: { isActive: false, deactivatedAt: new Date(), deactivationReason: "closed" },
    });
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const res = await mgr.post("/students", { registeredBranchId: b!.id, firstName: "New", lastName: "Kid" });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("BRANCH_INACTIVE");
  });

  it("possible duplicate: visible match listed; confirm creates anyway (BR-STU-03)", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const first = await register(rec, b!.id);
    const again = await rec.post("/students", {
      registeredBranchId: b!.id,
      firstName: `  ${first.firstName.toUpperCase()} `,
      lastName: first.lastName,
      dateOfBirth: "2015-04-02",
    });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("POSSIBLE_DUPLICATE");
    expect(again.body.matches.map((m: { id: string }) => m.id)).toEqual([first.id]);
    expect(again.body.hiddenMatches).toBe(0);
    const forced = await rec.post("/students", {
      registeredBranchId: b!.id,
      firstName: first.firstName,
      lastName: first.lastName,
      dateOfBirth: "2015-04-02",
      confirmNotDuplicate: true,
    });
    expect(forced.status).toBe(201);
  });

  it("possible duplicate at another branch is counted but not revealed", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const ownerAll = await loginAs(h, [{ role: "owner", branchId: null }]);
    const theirs = await register(ownerAll, other!.id);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: mine!.id }]);
    const res = await rec.post("/students", {
      registeredBranchId: mine!.id,
      firstName: theirs.firstName,
      lastName: theirs.lastName,
      dateOfBirth: "2015-04-02",
    });
    expect(res.status).toBe(409);
    expect(res.body.matches).toEqual([]);
    expect(res.body.hiddenMatches).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain(theirs.id);
    expect(JSON.stringify(res.body)).not.toContain(theirs.studentNo);
    // The cross-branch hint is a disclosure, so it is audited (OD-031); nothing was created.
    const logged = await h.owner.auditLog.findFirst({
      where: { actorUserId: rec.userId, action: "student.duplicate_check.hidden_match" },
    });
    expect(logged?.after).toEqual({ hiddenMatches: 1 });
    expect(await h.owner.student.count({ where: { registeredBranchId: mine!.id } })).toBe(0);
  });

  it("date of birth cannot be in the future", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const res = await rec.post("/students", {
      registeredBranchId: b!.id,
      firstName: "Future",
      lastName: "Kid",
      dateOfBirth: "2099-01-01",
    });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("dateOfBirth");
  });

  it("duplicate by guardian phone + family name", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id, { dateOfBirth: null });
    const p = phone();
    await rec
      .post(`/students/${s.id}/guardians`, {
        relationship: "Mother",
        guardian: { fullName: "Mona X", phone: p },
      })
      .expect(201);
    const res = await rec.post("/students", {
      registeredBranchId: b!.id,
      firstName: "Different",
      lastName: s.lastName,
      guardianPhoneHint: p,
    });
    expect(res.status).toBe(409);
    expect(res.body.matches[0].id).toBe(s.id);
  });

  it("update needs If-Match; withdraw keeps history; reactivate needs a reason", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    expect((await rec.patch(`/students/${s.id}`, { notes: "x" })).status).toBe(428);
    const up = await rec
      .patch(`/students/${s.id}`, { notes: "Prefers evening classes" }, { "If-Match": '"1"' })
      .expect(200);
    expect(up.body.version).toBe(2);
    expect(
      (await rec.post(`/students/${s.id}/withdraw`, { reason: "x" }, { "If-Match": '"2"' })).status,
    ).toBe(400);
    await rec.post(`/students/${s.id}/withdraw`, { reason: "Moved away" }, { "If-Match": '"2"' }).expect(200);
    expect(
      (await rec.post(`/students/${s.id}/withdraw`, { reason: "Again" }, { "If-Match": '"3"' })).status,
    ).toBe(409);
    const active = await rec.get("/students?limit=200").expect(200);
    expect(active.body.data.map((x: { id: string }) => x.id)).not.toContain(s.id);
    const all = await rec.get(`/students?status=all&q=${s.studentNo}`).expect(200);
    expect(all.body.data.map((x: { id: string }) => x.id)).toEqual([s.id]);
    await rec
      .post(`/students/${s.id}/reactivate`, { reason: "Came back" }, { "If-Match": '"3"' })
      .expect(200);
    const got = await rec.get(`/students/${s.id}`).expect(200);
    expect(got.body.statusHistory.map((x: { status: string }) => x.status)).toEqual([
      "active",
      "withdrawn",
      "active",
    ]);
    await expect(h.owner.student.delete({ where: { id: s.id } })).rejects.toThrow();
  });

  it("search by name words and guardian phone", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    const p = phone();
    await rec
      .post(`/students/${s.id}/guardians`, {
        relationship: "Father",
        isPrimary: true,
        guardian: { fullName: "Omar Y", phone: p },
      })
      .expect(201);
    const byName = await rec
      .get(`/students?q=${encodeURIComponent(`${s.lastName} ${s.firstName.slice(0, 5)}`)}`)
      .expect(200);
    expect(byName.body.data.map((x: { id: string }) => x.id)).toEqual([s.id]);
    const byPhone = await rec.get(`/students?q=${encodeURIComponent(p.slice(-7))}`).expect(200);
    expect(byPhone.body.data.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect(byPhone.body.data[0].primaryGuardian.phone).toBe(p);
  });
});

describe("guardians, consent and emergency contacts", () => {
  it("siblings share one guardian; one primary per student; ending keeps history", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const a = await register(rec, b!.id);
    const c = await register(rec, b!.id);
    const p = phone();
    const first = await rec
      .post(`/students/${a.id}/guardians`, {
        relationship: "Mother",
        isPrimary: true,
        isBilling: true,
        guardian: { fullName: "Fatima K", phone: p },
      })
      .expect(201);
    const gid = first.body.guardian.id;
    const found = await rec.get(`/guardians?phone=${encodeURIComponent(p)}`).expect(200);
    expect(found.body.data.map((g: { id: string }) => g.id)).toEqual([gid]);
    await rec
      .post(`/students/${c.id}/guardians`, { relationship: "Mother", guardianId: gid, isPrimary: true })
      .expect(201);
    expect(
      (await rec.post(`/students/${c.id}/guardians`, { relationship: "Mother", guardianId: gid })).status,
    ).toBe(409);
    // A second primary replaces the first.
    const dad = await rec
      .post(`/students/${a.id}/guardians`, {
        relationship: "Father",
        isPrimary: true,
        guardian: { fullName: "Khalid K", phone: phone() },
      })
      .expect(201);
    const got = await rec.get(`/students/${a.id}`).expect(200);
    const primaries = got.body.guardians.filter(
      (l: { isPrimary: boolean; endedAt: string | null }) => l.isPrimary && !l.endedAt,
    );
    expect(primaries.map((l: { id: string }) => l.id)).toEqual([dad.body.id]);
    // End the father's link: kept, marked ended.
    await rec
      .post(`/guardian-links/${dad.body.id}/end`, { reason: "Entered by mistake" }, { "If-Match": '"1"' })
      .expect(200);
    const after = await rec.get(`/students/${a.id}`).expect(200);
    const ended = after.body.guardians.find((l: { id: string }) => l.id === dad.body.id);
    expect(ended.endedAt).not.toBeNull();
    expect(
      (await rec.patch(`/guardian-links/${dad.body.id}`, { canPickup: true }, { "If-Match": '"2"' })).status,
    ).toBe(409);
  });

  it("guardian validation: phone must be international format", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    const res = await rec.post(`/students/${s.id}/guardians`, {
      relationship: "Mother",
      guardian: { fullName: "No Plus", phone: "0501234567" },
    });
    expect(res.status).toBe(400);
    expect(res.body.errors[0].path).toBe("guardian.phone");
    expect((await rec.post(`/students/${s.id}/guardians`, { relationship: "Mother" })).status).toBe(400);
  });

  it("guardians of another branch cannot be found or linked", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const ownerAll = await loginAs(h, [{ role: "owner", branchId: null }]);
    const theirs = await register(ownerAll, other!.id);
    const p = phone();
    const link = await ownerAll
      .post(`/students/${theirs.id}/guardians`, {
        relationship: "Mother",
        guardian: { fullName: "Hidden G", phone: p },
      })
      .expect(201);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: mine!.id }]);
    const s = await register(rec, mine!.id);
    expect((await rec.get(`/guardians?phone=${encodeURIComponent(p)}`).expect(200)).body.data).toEqual([]);
    expect(
      (
        await rec.post(`/students/${s.id}/guardians`, {
          relationship: "Mother",
          guardianId: link.body.guardian.id,
        })
      ).status,
    ).toBe(404);
    expect(
      (await rec.patch(`/guardians/${link.body.guardian.id}`, { fullName: "Changed" }, { "If-Match": '"1"' }))
        .status,
    ).toBe(404);
  });

  it("consent must come from a linked guardian and records who and when (OD-015a)", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    const stranger = await register(rec, b!.id);
    const other = await rec
      .post(`/students/${stranger.id}/guardians`, {
        relationship: "Mother",
        guardian: { fullName: "Not Linked", phone: phone() },
      })
      .expect(201);
    const bad = await rec.post(
      `/students/${s.id}/consent`,
      { guardianId: other.body.guardian.id },
      { "If-Match": '"1"' },
    );
    expect(bad.status).toBe(422);
    const link = await rec
      .post(`/students/${s.id}/guardians`, {
        relationship: "Mother",
        guardian: { fullName: "Linked G", phone: phone() },
      })
      .expect(201);
    const ok = await rec
      .post(`/students/${s.id}/consent`, { guardianId: link.body.guardian.id }, { "If-Match": '"1"' })
      .expect(200);
    expect(ok.body.consent.guardianId).toBe(link.body.guardian.id);
    const row = await h.owner.student.findUniqueOrThrow({ where: { id: s.id } });
    expect(row.consentRecordedBy).toBe(rec.userId);
    // The consenting guardian's link cannot be ended while their consent stands.
    const end = await rec.post(
      `/guardian-links/${link.body.id}/end`,
      { reason: "Wrong person" },
      { "If-Match": '"1"' },
    );
    expect(end.status).toBe(409);
  });

  it("emergency contacts: add, update, remove (kept inactive)", async () => {
    const [b] = await makeBranches(h, 1);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    const c = await rec
      .post(`/students/${s.id}/emergency-contacts`, {
        name: "Aunt Sara",
        relationship: "Aunt",
        phone: phone(),
      })
      .expect(201);
    await rec
      .patch(
        `/emergency-contacts/${c.body.id}`,
        { relationship: "Aunt (mother's side)" },
        { "If-Match": '"1"' },
      )
      .expect(200);
    await rec
      .post(
        `/emergency-contacts/${c.body.id}/remove`,
        { reason: "No longer in the UAE" },
        { "If-Match": '"2"' },
      )
      .expect(200);
    const got = await rec.get(`/students/${s.id}`).expect(200);
    expect(got.body.emergencyContacts).toEqual([expect.objectContaining({ id: c.body.id, isActive: false })]);
  });
});

describe("medical information (STU-004, SEC-009)", () => {
  it("needs student.medical.read; values never reach the audit log", async () => {
    const [b] = await makeBranches(h, 1);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const rec = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await register(rec, b!.id);
    expect((await rec.get(`/students/${s.id}/medical`)).status).toBe(403);
    expect(
      (await rec.put(`/students/${s.id}/medical`, { allergies: "x" }, { "If-Match": '"0"' })).status,
    ).toBe(403);
    const empty = await mgr.get(`/students/${s.id}/medical`).expect(200);
    expect(empty.body.version).toBe(0);
    expect(empty.headers["cache-control"]).toBe("no-store");
    const saved = await mgr
      .put(
        `/students/${s.id}/medical`,
        { allergies: "Peanuts (severe)", medication: "EpiPen in bag" },
        { "If-Match": '"0"' },
      )
      .expect(200);
    expect(saved.body.version).toBe(1);
    expect(
      (await mgr.put(`/students/${s.id}/medical`, { allergies: "x" }, { "If-Match": '"0"' })).status,
    ).toBe(412);
    const audit = await h.owner.auditLog.findFirstOrThrow({
      where: { entityId: s.id, action: "student.medical.updated" },
    });
    expect(JSON.stringify([audit.before, audit.after, audit.reason])).not.toContain("Peanuts");
    expect((audit.after as { changedFields: string[] }).changedFields.sort()).toEqual([
      "allergies",
      "medication",
    ]);
  });

  it("medical of another branch's student is 404", async () => {
    const [mine, other] = await makeBranches(h, 2);
    const ownerAll = await loginAs(h, [{ role: "owner", branchId: null }]);
    const theirs = await register(ownerAll, other!.id);
    const mgr = await loginAs(h, [{ role: "branch_manager", branchId: mine!.id }]);
    expect((await mgr.get(`/students/${theirs.id}/medical`)).status).toBe(404);
  });
});
