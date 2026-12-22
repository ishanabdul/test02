import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type Client, type Harness, loginAs, makeBranches, makeEmployee, startHarness } from "./harness.js";

let h: Harness;
let owner: Client;
let approver: Client;
beforeAll(async () => {
  h = await startHarness();
  owner = await loginAs(h, [{ role: "owner", branchId: null }]);
  approver = await loginAs(h, [{ role: "hr_payroll", branchId: null }]);
});
afterAll(async () => {
  await h.close();
});

const uniq = () => randomUUID().slice(0, 6);
const ifMatch = (v: number) => ({ "If-Match": `"${v}"` });

type Run = {
  id: string;
  status: string;
  version: number;
  net: string;
  warnings: string[];
  employees: {
    employeeId: string;
    net: string;
    lines: { id: string; kind: string; branchId: string; amount: string }[];
  }[];
  branchTotals: { branchId: string; total: string }[];
};

async function staffAt(branchId: string, from = "2025-01-01") {
  const e = await makeEmployee(h);
  await h.owner.employeeBranchAssignment.create({
    data: { employeeId: e.id, branchId, position: "Coach", startDate: new Date(from) },
  });
  return e;
}

/** A held session coached by the employee on the given day. */
async function heldSession(branchId: string, employeeId: string, day: string) {
  const act = await h.owner.activity.create({ data: { name: `Pay ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId, activityId: act.id, name: `P ${uniq()}` },
  });
  const cls = await h.owner.class.create({
    data: { branchId, programmeId: programme.id, name: `C ${uniq()}`, capacity: 10 },
  });
  const [s] = await h.owner.$queryRaw<{ id: string }[]>`
    INSERT INTO class_sessions (branch_id, class_id, local_date, starts_at, ends_at, status)
    VALUES (${branchId}::uuid, ${cls.id}::uuid, ${day}::date, ${`${day}T14:00:00Z`}::timestamptz,
            ${`${day}T15:00:00Z`}::timestamptz, 'held') RETURNING id`;
  await h.owner.$executeRaw`
    INSERT INTO session_coaches (session_id, branch_id, employee_id) VALUES (${s!.id}::uuid, ${branchId}::uuid, ${employeeId}::uuid)`;
}

const mine = (run: Run, employeeId: string) => run.employees.find((e) => e.employeeId === employeeId);

describe("pay rates and leave (PAY-001, HR-004)", () => {
  it("a new rate ends the old one; rates never change afterwards", async () => {
    const [b] = await makeBranches(h, 1);
    const e = await staffAt(b!.id);
    const r1 = (
      await owner
        .post(`/employees/${e.id}/compensations`, {
          kind: "monthly",
          amount: "5000",
          currency: "AED",
          startsOn: "2025-01-01",
        })
        .expect(201)
    ).body;
    expect(r1).toMatchObject({ amount: "5000.00", endsOn: null });
    const tooEarly = await owner.post(`/employees/${e.id}/compensations`, {
      kind: "monthly",
      amount: "6000",
      currency: "AED",
      startsOn: "2025-01-01",
    });
    expect(tooEarly.status).toBe(409);
    await owner
      .post(`/employees/${e.id}/compensations`, {
        kind: "monthly",
        amount: "6000",
        currency: "AED",
        startsOn: "2026-06-01",
      })
      .expect(201);
    const list = (await owner.get(`/employees/${e.id}/compensations`).expect(200)).body.data;
    expect(list.map((c: { amount: string; endsOn: string | null }) => [c.amount, c.endsOn])).toEqual([
      ["6000.00", null],
      ["5000.00", "2026-05-31"],
    ]);
    await expect(
      h.owner.compensation.update({ where: { id: r1.id }, data: { amount: "1" } }),
    ).rejects.toThrow(/cannot change/);
    // A rate already ended in the future still blocks an overlapping new one, with a clear answer.
    const cur = list[0] as { id: string; version: number };
    await owner
      .post(`/compensations/${cur.id}/end`, { endsOn: "2027-03-31" }, ifMatch(cur.version))
      .expect(200);
    const overlap = await owner.post(`/employees/${e.id}/compensations`, {
      kind: "monthly",
      amount: "7000",
      currency: "AED",
      startsOn: "2027-01-01",
    });
    expect(overlap.status).toBe(409);
    expect(overlap.body.code).toBe("RATE_OVERLAPS");
    // Branch staff and a branch-scoped HR user cannot see pay.
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    expect((await manager.get(`/employees/${e.id}/compensations`)).status).toBe(403);
  });

  it("leave needs someone else to approve it and never overlaps", async () => {
    const [b] = await makeBranches(h, 1);
    const e = await staffAt(b!.id);
    const manager = await loginAs(h, [{ role: "hr_payroll", branchId: b!.id }]);
    const l = (
      await manager
        .post(`/employees/${e.id}/leave`, {
          branchId: b!.id,
          kind: "unpaid",
          startsOn: "2026-10-05",
          endsOn: "2026-10-06",
        })
        .expect(201)
    ).body;
    expect(l).toMatchObject({ days: 2, status: "requested" });
    const overlap = await manager.post(`/employees/${e.id}/leave`, {
      branchId: b!.id,
      kind: "annual",
      startsOn: "2026-10-06",
      endsOn: "2026-10-08",
    });
    expect(overlap.status).toBe(409);
    const self = await manager.post(`/leave/${l.id}/decide`, { approve: true }, ifMatch(l.version));
    expect(self.status).toBe(403);
    expect(self.body.code).toBe("SAME_PERSON");
    const ok = (await owner.post(`/leave/${l.id}/decide`, { approve: true }, ifMatch(l.version)).expect(200))
      .body;
    expect(ok.status).toBe("approved");
    // Another branch's manager sees nothing of it.
    const [other] = await makeBranches(h, 1);
    const stranger = await loginAs(h, [{ role: "hr_payroll", branchId: other!.id }]);
    const seen = (await stranger.get("/leave").expect(200)).body.data;
    expect(seen.find((x: { id: string }) => x.id === l.id)).toBeUndefined();
    expect(
      (await stranger.post(`/leave/${l.id}/cancel`, { reason: "Not needed" }, ifMatch(ok.version))).status,
    ).toBe(404);
    const notThere = await stranger.post(`/employees/${e.id}/leave`, {
      branchId: b!.id,
      kind: "sick",
      startsOn: "2026-10-20",
      endsOn: "2026-10-20",
    });
    expect(notThere.status).toBe(404);
  });
});

describe("payroll runs (PAY-002..006)", () => {
  it("calculates salary, unpaid leave and classes taught, split by branch, then goes through four eyes to the books", async () => {
    const [a, b] = await makeBranches(h, 2);
    const e = await staffAt(a!.id);
    await h.owner.employeeBranchAssignment.create({
      data: { employeeId: e.id, branchId: b!.id, position: "Coach", startDate: new Date("2026-10-16") },
    });
    for (const body of [
      { kind: "monthly", amount: "3100", currency: "AED", startsOn: "2025-01-01" },
      { kind: "per_class", amount: "50", currency: "AED", startsOn: "2025-01-01" },
    ])
      await owner.post(`/employees/${e.id}/compensations`, body).expect(201);
    await h.owner.leaveRequest.create({
      data: {
        branchId: a!.id,
        employeeId: e.id,
        kind: "unpaid",
        startsOn: new Date("2026-10-12"),
        endsOn: new Date("2026-10-12"),
        days: 1,
        status: "approved",
      },
    });
    await heldSession(b!.id, e.id, "2026-10-20");
    await heldSession(b!.id, e.id, "2026-10-21");

    const run = (await owner.post("/payroll-runs", { month: "2026-10", currency: "AED" }).expect(201))
      .body as Run;
    expect(run.status).toBe("draft");
    const me = mine(run, e.id)!;
    // October has 31 days; the salary is split by days at each branch (31 at A, 16 at B).
    const byKind = (k: string) =>
      me.lines.filter((l) => l.kind === k).map((l) => [l.branchId === a!.id ? "A" : "B", l.amount]);
    const salary = Object.fromEntries(byKind("salary"));
    expect(Number(salary.A) + Number(salary.B)).toBeCloseTo(3100, 2);
    expect(Math.abs(Number(salary.A) - (3100 * 31) / 47)).toBeLessThan(0.011);
    expect(
      me.lines.filter((l) => l.kind === "unpaid_leave").reduce((s, l) => s + Number(l.amount), 0),
    ).toBeCloseTo(-100, 2);
    expect(byKind("per_class")).toEqual([["B", "100.00"]]);
    expect(me.net).toBe("3100.00");
    expect((await owner.post("/payroll-runs", { month: "2026-10", currency: "AED" })).status).toBe(409);

    // A bonus added by hand; calculated lines cannot be removed by hand.
    let r = (
      await owner
        .post(
          `/payroll-runs/${run.id}/lines`,
          { employeeId: e.id, branchId: a!.id, kind: "allowance", description: "Transport", rate: "150" },
          ifMatch(run.version),
        )
        .expect(200)
    ).body as Run;
    expect(mine(r, e.id)!.net).toBe("3250.00");
    const calcLine = mine(r, e.id)!.lines.find((l) => l.kind === "salary")!;
    expect((await owner.post(`/payroll-lines/${calcLine.id}/remove`)).status).toBe(409);
    // Recalculating keeps the line added by hand.
    r = (await owner.post(`/payroll-runs/${run.id}/recalculate`, {}, ifMatch(r.version)).expect(200)).body;
    expect(mine(r, e.id)!.net).toBe("3250.00");

    r = (await owner.post(`/payroll-runs/${run.id}/submit`, {}, ifMatch(r.version)).expect(200)).body;
    expect(r.status).toBe("in_review");
    const self = await owner.post(`/payroll-runs/${run.id}/approve`, {}, ifMatch(r.version));
    expect(self.status).toBe(403);
    expect(self.body.code).toBe("SAME_PERSON");
    r = (await approver.post(`/payroll-runs/${run.id}/approve`, {}, ifMatch(r.version)).expect(200)).body;
    expect(
      (
        await owner.post(
          `/payroll-runs/${run.id}/lines`,
          { employeeId: e.id, branchId: a!.id, kind: "allowance", description: "Late", rate: "1" },
          ifMatch(r.version),
        )
      ).status,
    ).toBe(409);
    const fin = await approver.post(`/payroll-runs/${run.id}/finalise`, {}, ifMatch(r.version));
    expect(fin.body).toMatchObject({ status: "finalised" });
    r = fin.body;
    expect(r.status).toBe("finalised");

    const postings = await h.owner.payrollPosting.findMany({ where: { runId: run.id, kind: "accrual" } });
    const total = postings.reduce((s, p) => s + Number(p.amount), 0);
    expect(total).toBeCloseTo(Number(r.net), 2);
    const unbalanced = await h.owner.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n FROM (SELECT entry_id FROM journal_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x`;
    expect(unbalanced[0]!.n).toBe(0);
    await expect(
      h.owner.payrollRun.update({ where: { id: run.id }, data: { status: "draft" } }),
    ).rejects.toThrow();

    const slip = (await owner.get(`/payroll-runs/${run.id}/payslips/${e.id}`).expect(200)).body;
    expect(slip).toMatchObject({ net: "3250.00", final: true });
    r = (
      await approver
        .post(
          `/payroll-runs/${run.id}/pay`,
          { paidOn: "2026-11-01", method: "bank_transfer" },
          ifMatch(r.version),
        )
        .expect(200)
    ).body;
    expect(r.status).toBe("paid");
    const [payable] = await h.owner.$queryRaw<{ bal: string }[]>`
      SELECT coalesce(sum(l.credit - l.debit), 0)::text AS bal FROM journal_lines l
      JOIN journal_entries j ON j.id = l.entry_id JOIN accounts ac ON ac.id = l.account_id
      WHERE ac.system_key = 'salaries_payable' AND j.source_id = ${run.id}::uuid`;
    expect(Number(payable!.bal)).toBe(0);
  });

  it("is organisation-wide: branch staff cannot see or change runs", async () => {
    const [b] = await makeBranches(h, 1);
    const manager = await loginAs(h, [{ role: "branch_manager", branchId: b!.id }]);
    const branchHr = await loginAs(h, [{ role: "hr_payroll", branchId: b!.id }]);
    const run = (await owner.post("/payroll-runs", { month: "2026-09", currency: "AED" }).expect(201))
      .body as Run;
    for (const c of [manager, branchHr]) {
      expect((await c.get("/payroll-runs")).status).toBe(403);
      expect((await c.get(`/payroll-runs/${run.id}`)).status).toBe(403);
      expect((await c.post(`/payroll-runs/${run.id}/submit`, {}, ifMatch(run.version))).status).toBe(403);
    }
    await owner.post(`/payroll-runs/${run.id}/cancel`, {}, ifMatch(run.version)).expect(200);
    await owner.post("/payroll-runs", { month: "2026-09", currency: "AED" }).expect(201);
  });

  it("paying a run with a branch below zero pays out exactly the net and clears what is owed", async () => {
    const [a, b] = await makeBranches(h, 2);
    const e = await staffAt(a!.id);
    await owner
      .post(`/employees/${e.id}/compensations`, {
        kind: "monthly",
        amount: "1000",
        currency: "SAR",
        startsOn: "2025-01-01",
      })
      .expect(201);
    let r = (await owner.post("/payroll-runs", { month: "2026-08", currency: "SAR" }).expect(201))
      .body as Run;
    r = (
      await owner
        .post(
          `/payroll-runs/${r.id}/lines`,
          { employeeId: e.id, branchId: b!.id, kind: "deduction", description: "Uniform", rate: "200" },
          ifMatch(r.version),
        )
        .expect(200)
    ).body;
    r = (await owner.post(`/payroll-runs/${r.id}/submit`, {}, ifMatch(r.version)).expect(200)).body;
    r = (await approver.post(`/payroll-runs/${r.id}/approve`, {}, ifMatch(r.version)).expect(200)).body;
    r = (await approver.post(`/payroll-runs/${r.id}/finalise`, {}, ifMatch(r.version)).expect(200)).body;
    r = (
      await approver
        .post(`/payroll-runs/${r.id}/pay`, { paidOn: "2026-09-01", method: "cash" }, ifMatch(r.version))
        .expect(200)
    ).body;
    const [bal] = await h.owner.$queryRaw<{ payable: string; cash: string }[]>`
      SELECT
        coalesce(sum(l.credit - l.debit) FILTER (WHERE ac.system_key = 'salaries_payable'), 0)::text AS payable,
        coalesce(sum(l.credit - l.debit) FILTER (WHERE ac.system_key = 'cash'), 0)::text AS cash
      FROM journal_lines l JOIN journal_entries j ON j.id = l.entry_id JOIN accounts ac ON ac.id = l.account_id
      WHERE j.source_id = ${r.id}::uuid`;
    expect(Number(bal!.payable)).toBe(0);
    expect(Number(bal!.cash)).toBe(Number(r.net));
  });
});
