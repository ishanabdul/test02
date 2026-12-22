import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
const ifMatch = (v: number) => ({ "If-Match": `"${v}"` });

async function world() {
  const [b] = await makeBranches(h, 1);
  const act = await h.owner.activity.create({ data: { name: `Mem Art ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId: b!.id, activityId: act.id, name: `P ${uniq()}` },
  });
  const s = await h.owner.student.create({
    data: { registeredBranchId: b!.id, firstName: `S${uniq()}`, lastName: "Mem" },
  });
  const enrolment = (
    await owner
      .post(`/students/${s.id}/enrolments`, { programmeId: programme.id, startDate: "2026-01-01" })
      .expect(201)
  ).body as { id: string; version: number };
  return { branch: b!, programme, student: s, enrolment };
}

async function plan(branchId: string | null, extra: Record<string, unknown> = {}) {
  const res = await owner
    .post("/membership-plans", {
      branchId,
      name: `Plan ${uniq()}`,
      durationMonths: 1,
      price: "350.00",
      registrationFee: "100",
      currency: "AED",
      ...extra,
    })
    .expect(201);
  return res.body as { id: string; version: number; price: string; registrationFee: string };
}

type M = {
  id: string;
  version: number;
  startDate: string;
  endDate: string;
  status: string;
  state: string;
  price: string;
  registrationFee: string;
  events?: { kind: string }[];
};

describe("membership plans (MEM-001, OD-041)", () => {
  it("stores amounts as decimals with their currency and refuses bad amounts", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { price: "1250.5" });
    expect(p.price).toBe("1250.50");
    expect(p.registrationFee).toBe("100.00");
    for (const bad of [{ price: 350 }, { price: "12.345" }, { price: "-1" }, { currency: "XYZ" }]) {
      const res = await owner.post("/membership-plans", {
        branchId: w.branch.id,
        name: `Bad ${uniq()}`,
        durationMonths: 1,
        price: "1.00",
        currency: "AED",
        ...bad,
      });
      expect(res.status, JSON.stringify(bad)).toBe(400);
    }
    // A currency with three minor units accepts three decimals.
    const omr = await plan(w.branch.id, { price: "12.345", currency: "OMR" });
    expect(omr.price).toBe("12.345");
  });

  it("only organisation-wide fee.manage adds organisation-wide plans; branch plans stay in their branch", async () => {
    const [a, b] = await makeBranches(h, 2);
    const accountant = await loginAs(h, [{ role: "accountant", branchId: a!.id }]);
    expect(
      (
        await accountant.post("/membership-plans", {
          branchId: null,
          name: "Org plan",
          durationMonths: 1,
          price: "1",
          currency: "AED",
        })
      ).status,
    ).toBe(403);
    const mine = (
      await accountant
        .post("/membership-plans", {
          branchId: a!.id,
          name: `A ${uniq()}`,
          durationMonths: 3,
          price: "900",
          currency: "AED",
        })
        .expect(201)
    ).body as { id: string };
    expect(
      (
        await accountant.post("/membership-plans", {
          branchId: b!.id,
          name: "Bee plan",
          durationMonths: 1,
          price: "1",
          currency: "AED",
        })
      ).status,
    ).toBe(404);
    const org = await plan(null);
    const inB = await plan(b!.id);
    const seen = (await accountant.get("/membership-plans").expect(200)).body.data.map(
      (p: { id: string }) => p.id,
    );
    expect(seen).toEqual(expect.arrayContaining([mine.id, org.id]));
    expect(seen).not.toContain(inB.id);
    expect((await accountant.patch(`/membership-plans/${inB.id}`, { price: "1" }, ifMatch(1))).status).toBe(
      404,
    );
    expect((await accountant.patch(`/membership-plans/${org.id}`, { price: "1" }, ifMatch(1))).status).toBe(
      403,
    );
  });
});

describe("membership lifecycle (MEM-003, OD-039, OD-040)", () => {
  it("sells at the plan's price; a later price change does not touch it; no overlaps", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { durationMonths: 1 });
    const offered = (await owner.get(`/enrolments/${w.enrolment.id}/membership-plans`).expect(200)).body.data;
    expect(offered.map((x: { id: string }) => x.id)).toContain(p.id);

    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-31" })
        .expect(201)
    ).body as M;
    expect(m).toMatchObject({
      startDate: "2027-01-31",
      endDate: "2027-02-27",
      price: "350.00",
      registrationFee: "100.00",
      state: "upcoming",
    });
    await owner.patch(`/membership-plans/${p.id}`, { price: "400.00" }, ifMatch(p.version)).expect(200);
    const list = (await owner.get(`/students/${w.student.id}/memberships`).expect(200)).body.data as M[];
    expect(list[0]!.price).toBe("350.00");
    expect(list[0]!.events!.map((e) => e.kind)).toEqual(["sold"]);

    const clash = await owner.post(`/enrolments/${w.enrolment.id}/memberships`, {
      planId: p.id,
      startDate: "2027-02-15",
    });
    expect(clash.status).toBe(409);
    expect(clash.body.code).toBe("MEMBERSHIP_OVERLAP");
  });

  it("a plan for another programme or branch cannot be sold", async () => {
    const w = await world();
    const other = await world();
    const foreign = await plan(other.branch.id);
    const res = await owner.post(`/enrolments/${w.enrolment.id}/memberships`, {
      planId: foreign.id,
      startDate: "2027-01-01",
    });
    expect(res.status).toBe(400);
    const otherProg = await h.owner.programme.create({
      data: {
        branchId: w.branch.id,
        activityId: (await h.owner.programme.findUniqueOrThrow({ where: { id: w.programme.id } })).activityId,
        name: `O ${uniq()}`,
      },
    });
    const progPlan = await plan(w.branch.id, { programmeId: otherProg.id });
    expect(
      (
        await owner.post(`/enrolments/${w.enrolment.id}/memberships`, {
          planId: progPlan.id,
          startDate: "2027-01-01",
        })
      ).status,
    ).toBe(400);
    const orgPlan = await plan(null);
    await owner
      .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: orgPlan.id, startDate: "2027-01-01" })
      .expect(201);
  });

  it("a class-count plan counts the classes attended in its dates (OD-041)", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { classCount: 8 });
    expect((p as unknown as { classCount: number }).classCount).toBe(8);
    expect(
      (
        await owner.post("/membership-plans", {
          branchId: w.branch.id,
          name: `Bad ${uniq()}`,
          durationMonths: 1,
          classCount: 0,
          price: "1.00",
          currency: "AED",
        })
      ).status,
    ).toBe(400);
    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2026-03-01" })
        .expect(201)
    ).body as M & { classCount: number };
    expect(m.classCount).toBe(8);
    const cls = await h.owner.class.create({
      data: { branchId: w.branch.id, programmeId: w.programme.id, name: `C ${uniq()}`, capacity: 10 },
    });
    const member = await h.owner.classMember.create({
      data: {
        branchId: w.branch.id,
        classId: cls.id,
        studentId: w.student.id,
        enrolmentId: w.enrolment.id,
        joinedOn: new Date("2026-03-01"),
      },
    });
    const at = async (day: string, status: string) => {
      const ses = await h.owner.classSession.create({
        data: {
          branchId: w.branch.id,
          classId: cls.id,
          localDate: new Date(day),
          startsAt: new Date(`${day}T10:00:00Z`),
          endsAt: new Date(`${day}T11:00:00Z`),
        },
      });
      await h.owner.attendance.create({
        data: {
          branchId: w.branch.id,
          sessionId: ses.id,
          studentId: w.student.id,
          classMemberId: member.id,
          status,
        },
      });
    };
    await at("2026-03-02", "present");
    await at("2026-03-03", "late");
    await at("2026-03-04", "absent"); // not counted
    await at("2026-04-02", "present"); // after the membership ended
    const [row] = (await owner.get(`/students/${w.student.id}/memberships`).expect(200)).body.data as (M & {
      classesUsed: number;
    })[];
    expect(row).toMatchObject({ classCount: 8, classesUsed: 2 });
  });

  it("pause then resume adds the paused days to the end date, and both stay in history", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { durationMonths: 3 });
    let m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-01" })
        .expect(201)
    ).body as M;
    expect(m.endDate).toBe("2027-03-31");
    expect(
      (await owner.post(`/memberships/${m.id}/pause`, { from: "2027-02-01", reason: "Travel" })).status,
    ).toBe(428);
    expect(
      (
        await owner.post(
          `/memberships/${m.id}/pause`,
          { from: "2026-12-01", reason: "Travel" },
          ifMatch(m.version),
        )
      ).status,
    ).toBe(400);
    m = (
      await owner
        .post(`/memberships/${m.id}/pause`, { from: "2027-02-01", reason: "Travel" }, ifMatch(m.version))
        .expect(200)
    ).body;
    expect(m.state).toBe("paused");
    expect((await owner.post(`/memberships/${m.id}/renew`, {}, ifMatch(m.version))).status).toBe(409);
    m = (
      await owner.post(`/memberships/${m.id}/resume`, { on: "2027-02-15" }, ifMatch(m.version)).expect(200)
    ).body;
    expect(m).toMatchObject({ status: "active", endDate: "2027-04-14" });
    const [row] = (await owner.get(`/students/${w.student.id}/memberships`).expect(200)).body.data as M[];
    expect(row!.events!.map((e) => e.kind)).toEqual(["sold", "paused", "resumed"]);
  });

  it("renewal starts the day after; registration fee only on the first sale; one renewal only", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { durationMonths: 1 });
    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-01" })
        .expect(201)
    ).body as M;
    const next = (await owner.post(`/memberships/${m.id}/renew`, {}, ifMatch(m.version)).expect(201))
      .body as M;
    expect(next).toMatchObject({ startDate: "2027-02-01", endDate: "2027-02-28", registrationFee: "0.00" });
    expect((await owner.post(`/memberships/${m.id}/renew`, {}, ifMatch(m.version))).status).toBe(409);
    const ending = (
      await owner
        .get(`/memberships?branchId=${w.branch.id}&endingFrom=2027-01-01&endingTo=2027-01-31&notRenewed=true`)
        .expect(200)
    ).body.data;
    expect(ending).toEqual([]);
    const all = (await owner.get(`/memberships?branchId=${w.branch.id}&endingTo=2027-12-31`).expect(200)).body
      .data;
    expect(all.map((x: { id: string }) => x.id)).toEqual([m.id, next.id]);

    // A cancelled renewal can be replaced by a new one.
    await owner
      .post(
        `/memberships/${next.id}/cancel`,
        { lastDay: "2027-01-31", reason: "Wrong plan" },
        ifMatch(next.version),
      )
      .expect(200);
    const again = (await owner.post(`/memberships/${m.id}/renew`, {}, ifMatch(m.version)).expect(201))
      .body as M;
    expect(again.startDate).toBe("2027-02-01");
    const [latest] = (await owner.get(`/students/${w.student.id}/memberships`).expect(200)).body
      .data as (M & {
      renewedById: string | null;
    })[];
    expect(latest!.id).toBe(again.id);
  });

  it("cancel ends it on the last day with a reason; a cancelled membership cannot change; enrolment end waits", async () => {
    const w = await world();
    const p = await plan(w.branch.id, { durationMonths: 3 });
    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-01" })
        .expect(201)
    ).body as M;
    const end = await owner.post(
      `/enrolments/${w.enrolment.id}/end`,
      { endDate: "2027-01-15", reason: "Leaving" },
      ifMatch(w.enrolment.version),
    );
    expect(end.status).toBe(409);
    expect(end.body.code).toBe("MEMBERSHIP_RUNNING");
    expect(
      (await owner.post(`/memberships/${m.id}/cancel`, { lastDay: "2027-01-15" }, ifMatch(m.version))).status,
    ).toBe(400);
    const c = (
      await owner
        .post(
          `/memberships/${m.id}/cancel`,
          { lastDay: "2027-01-15", reason: "Family moved" },
          ifMatch(m.version),
        )
        .expect(200)
    ).body as M;
    expect(c).toMatchObject({ status: "cancelled", state: "cancelled", endDate: "2027-01-15" });
    expect(
      (
        await owner.post(
          `/memberships/${m.id}/pause`,
          { from: "2027-01-05", reason: "x x x" },
          ifMatch(c.version),
        )
      ).status,
    ).toBe(409);
    await owner
      .post(
        `/enrolments/${w.enrolment.id}/end`,
        { endDate: "2027-01-15", reason: "Leaving" },
        ifMatch(w.enrolment.version),
      )
      .expect(200);

    // Cancelling one that has not begun leaves no covered days, so its dates can be sold again.
    const w2 = await world();
    const u = (
      await owner
        .post(`/enrolments/${w2.enrolment.id}/memberships`, {
          planId: (await plan(w2.branch.id)).id,
          startDate: "2027-05-01",
        })
        .expect(201)
    ).body as M;
    await owner
      .post(
        `/memberships/${u.id}/cancel`,
        { lastDay: "2027-04-30", reason: "Changed mind" },
        ifMatch(u.version),
      )
      .expect(200);
    const again = await plan(w2.branch.id);
    await owner
      .post(`/enrolments/${w2.enrolment.id}/memberships`, { planId: again.id, startDate: "2027-05-01" })
      .expect(201);
  });

  it("a renewed membership cannot be paused; a resume never runs past an ended enrolment", async () => {
    const w = await world();
    const p = await plan(w.branch.id);
    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-01" })
        .expect(201)
    ).body as M;
    const next = (await owner.post(`/memberships/${m.id}/renew`, {}, ifMatch(m.version)).expect(201))
      .body as M;
    const refused = await owner.post(
      `/memberships/${m.id}/pause`,
      { from: "2027-01-10", reason: "Travel" },
      ifMatch(m.version),
    );
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("ALREADY_RENEWED");

    // Paused, then the enrolment ends on the original end date; resuming would run past it.
    await owner
      .post(
        `/memberships/${next.id}/cancel`,
        { lastDay: "2027-01-31", reason: "Not needed" },
        ifMatch(next.version),
      )
      .expect(200);
    const paused = (
      await owner
        .post(`/memberships/${m.id}/pause`, { from: "2027-01-10", reason: "Travel" }, ifMatch(m.version))
        .expect(200)
    ).body as M;
    await owner
      .post(
        `/enrolments/${w.enrolment.id}/end`,
        { endDate: "2027-01-31", reason: "Leaving" },
        ifMatch(w.enrolment.version),
      )
      .expect(200);
    const resume = await owner.post(
      `/memberships/${m.id}/resume`,
      { on: "2027-01-20" },
      ifMatch(paused.version),
    );
    expect(resume.status).toBe(409);
    expect(resume.body.code).toBe("ENROLMENT_ENDED");
    // It can still be cancelled.
    await owner
      .post(`/memberships/${m.id}/cancel`, { lastDay: "2027-01-09", reason: "Left" }, ifMatch(paused.version))
      .expect(200);
  });

  it("other branches cannot see or change memberships; the database keeps history", async () => {
    const w = await world();
    const [other] = await makeBranches(h, 1);
    const p = await plan(w.branch.id);
    const m = (
      await owner
        .post(`/enrolments/${w.enrolment.id}/memberships`, { planId: p.id, startDate: "2027-01-01" })
        .expect(201)
    ).body as M;
    const reception = await loginAs(h, [{ role: "receptionist", branchId: other!.id }]);
    expect((await reception.get(`/students/${w.student.id}/memberships`)).status).toBe(404);
    expect(
      (
        await reception.post(
          `/memberships/${m.id}/pause`,
          { from: "2027-01-02", reason: "x x x" },
          ifMatch(m.version),
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await reception.post(`/enrolments/${w.enrolment.id}/memberships`, {
          planId: p.id,
          startDate: "2028-01-01",
        })
      ).status,
    ).toBe(404);
    expect((await reception.get(`/memberships`).expect(200)).body.data).toEqual([]);
    const coach = await loginAs(h, [{ role: "coach", branchId: w.branch.id }]);
    expect((await coach.get(`/students/${w.student.id}/memberships`)).status).toBe(403);

    await expect(h.owner.$executeRaw`DELETE FROM memberships WHERE id = ${m.id}::uuid`).rejects.toThrow();
    await expect(
      h.owner.$executeRaw`UPDATE memberships SET price = 1 WHERE id = ${m.id}::uuid`,
    ).rejects.toThrow(/sale details/);
    await expect(
      h.owner.$executeRaw`UPDATE membership_events SET reason = 'x' WHERE membership_id = ${m.id}::uuid`,
    ).rejects.toThrow();
  });
});
