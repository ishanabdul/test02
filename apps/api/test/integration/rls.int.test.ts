import pg from "pg";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { AccessContext } from "../../src/access/access-context.js";
import { loadEnv } from "../../src/config/env.js";
import { PrismaService } from "../../src/database/prisma.service.js";
import { type Harness, makeBranches, startHarness } from "./harness.js";

let h: Harness;
let app: pg.Pool;
beforeAll(async () => {
  h = await startHarness();
  app = new pg.Pool({ connectionString: inject("appUrl"), max: 1 });
});
afterAll(async () => {
  await app.end();
  await h.close();
});

async function asApp<T>(settings: Record<string, string>, sql: string, params: unknown[] = []): Promise<T[]> {
  const c = await app.connect();
  try {
    await c.query("BEGIN");
    for (const [k, v] of Object.entries(settings)) await c.query("SELECT set_config($1, $2, true)", [k, v]);
    const r = await c.query(sql, params);
    await c.query("COMMIT");
    return r.rows as T[];
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}

describe("row-level security and privileges (database layer)", () => {
  it("the application role sees no branch rows without a scope", async () => {
    await makeBranches(h, 2);
    expect(await asApp({}, "SELECT id FROM branches")).toHaveLength(0);
  });

  it("branch_ids limits rows to exactly those branches; all_branches shows every branch", async () => {
    const bs = await makeBranches(h);
    const pick = bs.slice(0, 1 + Math.floor(bs.length / 2));
    const rows = await asApp<{ id: string }>(
      { "app.branch_ids": pick.map((b) => b.id).join(",") },
      "SELECT id FROM branches",
    );
    expect(rows.map((r) => r.id).sort()).toEqual(pick.map((b) => b.id).sort());
    const total = await h.owner.branch.count();
    expect(await asApp({ "app.all_branches": "on" }, "SELECT id FROM branches")).toHaveLength(total);
  });

  it("settings do not leak to the next transaction on the same pooled connection", async () => {
    await makeBranches(h, 1);
    await asApp({ "app.all_branches": "on" }, "SELECT 1");
    expect(await asApp({}, "SELECT id FROM branches")).toHaveLength(0);
  });

  it("branch-scoped callers cannot create branches", async () => {
    const [b] = await makeBranches(h, 1);
    await expect(
      asApp({ "app.branch_ids": b!.id }, "INSERT INTO branches (code, name) VALUES ('RLSX', 'Nope')"),
    ).rejects.toThrow(/row-level security/);
  });

  it("the application cannot delete or truncate anything", async () => {
    const [b] = await makeBranches(h, 1);
    await expect(
      asApp({ "app.all_branches": "on" }, "DELETE FROM branches WHERE id = $1", [b!.id]),
    ).rejects.toThrow(/permission denied/);
    await expect(asApp({ "app.all_branches": "on" }, "DELETE FROM audit_log")).rejects.toThrow(
      /permission denied/,
    );
    await expect(asApp({ "app.all_branches": "on" }, "TRUNCATE sessions")).rejects.toThrow(
      /permission denied/,
    );
  });

  it("even the owner cannot delete branches or change audit history", async () => {
    const [b] = await makeBranches(h, 1);
    await expect(h.owner.$executeRaw`DELETE FROM branches WHERE id = ${b!.id}::uuid`).rejects.toThrow(
      /never deleted/,
    );
    await h.owner.auditLog.create({ data: { action: "test.event", entity: "test" } });
    await expect(h.owner.$executeRaw`UPDATE audit_log SET action = 'tampered'`).rejects.toThrow(
      /append-only/,
    );
    await expect(h.owner.$executeRaw`DELETE FROM audit_log`).rejects.toThrow(/append-only/);
  });

  it("constraints reject inconsistent deactivation and bad codes", async () => {
    await expect(h.owner.branch.create({ data: { code: "lower", name: "Bad code" } })).rejects.toThrow();
    await expect(
      h.owner.branch.create({
        data: { code: "OKCODE1", name: "No reason", isActive: false, deactivatedAt: new Date() },
      }),
    ).rejects.toThrow();
  });

  it("PrismaService.scoped narrows unfiltered queries to the caller's branches", async () => {
    const bs = await makeBranches(h, 3);
    const svc = new PrismaService(loadEnv({ DATABASE_URL: inject("appUrl") }));
    try {
      const branchUser = new AccessContext("00000000-0000-4000-8000-000000000001", [
        { branchId: bs[1]!.id, permissions: ["branch.read"] },
      ]);
      const seen = await svc.scoped(branchUser, (tx) => tx.branch.findMany({ select: { id: true } }));
      expect(seen.map((b) => b.id)).toEqual([bs[1]!.id]);
      const orgUser = new AccessContext("00000000-0000-4000-8000-000000000002", [
        { branchId: null, permissions: ["branch.read"] },
      ]);
      expect(await svc.scoped(orgUser, (tx) => tx.branch.count())).toBe(await h.owner.branch.count());
      expect(await svc.branch.count()).toBe(0); // outside scoped(): nothing
    } finally {
      await svc.$disconnect();
    }
  });

  it("an application connection cannot bypass RLS", async () => {
    const r = await asApp<{ rolbypassrls: boolean; rolsuper: boolean }>(
      {},
      "SELECT rolbypassrls, rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    expect(r[0]).toEqual({ rolbypassrls: false, rolsuper: false });
  });

  it("student tables: rows follow the student's registered branch; nothing can be deleted", async () => {
    const [a, b] = await makeBranches(h, 2);
    const sa = await h.owner.student.create({
      data: { registeredBranchId: a!.id, firstName: "Rls", lastName: "A" },
    });
    const sb = await h.owner.student.create({
      data: { registeredBranchId: b!.id, firstName: "Rls", lastName: "B" },
    });
    const g = await h.owner.guardian.create({
      data: { fullName: "Rls G", phone: "+971509999999", createdBranchId: b!.id },
    });
    await h.owner.studentGuardian.create({
      data: { studentId: sb.id, guardianId: g.id, relationship: "Mother" },
    });
    await h.owner.studentMedical.create({ data: { studentId: sb.id, allergies: "secret" } });
    const onlyA = { "app.branch_ids": a!.id };
    const ids = (await asApp<{ id: string }>(onlyA, "SELECT id FROM students")).map((r) => r.id);
    expect(ids).toContain(sa.id);
    expect(ids).not.toContain(sb.id);
    for (const sql of [
      "SELECT 1 FROM student_medical WHERE student_id = $1",
      "SELECT 1 FROM student_guardians WHERE student_id = $1",
      "SELECT 1 FROM student_status_history WHERE student_id = $1",
    ])
      expect(await asApp(onlyA, sql, [sb.id])).toHaveLength(0);
    expect(await asApp(onlyA, "SELECT 1 FROM guardians WHERE id = $1", [g.id])).toHaveLength(0);
    expect(
      await asApp({ "app.branch_ids": b!.id }, "SELECT 1 FROM guardians WHERE id = $1", [g.id]),
    ).toHaveLength(1);
    // Inserting a student at a branch outside scope is refused.
    await expect(
      asApp(
        onlyA,
        "INSERT INTO students (registered_branch_id, first_name, last_name) VALUES ($1, 'X', 'Y')",
        [b!.id],
      ),
    ).rejects.toThrow();
    // No DELETE privilege, whatever the scope.
    await expect(
      asApp({ "app.all_branches": "on" }, "DELETE FROM students WHERE id = $1", [sa.id]),
    ).rejects.toThrow();
  });

  it("programmes and rank awards follow their branch; catalogue is shared; nothing can be deleted", async () => {
    const [a, b] = await makeBranches(h, 2);
    const act = await h.owner.activity.create({ data: { name: `Rls Art ${Date.now()}` } });
    const lvl = await h.owner.level.create({ data: { activityId: act.id, name: "White", sortOrder: 0 } });
    const pb = await h.owner.programme.create({
      data: { branchId: b!.id, activityId: act.id, name: "Rls Programme" },
    });
    const sb = await h.owner.student.create({
      data: { registeredBranchId: b!.id, firstName: "Rls", lastName: "Rank" },
    });
    const rk = await h.owner.studentRank.create({
      data: {
        studentId: sb.id,
        activityId: act.id,
        levelId: lvl.id,
        awardedOn: new Date("2026-03-01"),
        branchId: b!.id,
      },
    });
    const onlyA = { "app.branch_ids": a!.id };
    expect(await asApp(onlyA, "SELECT 1 FROM activities WHERE id = $1", [act.id])).toHaveLength(1);
    expect(await asApp(onlyA, "SELECT 1 FROM programmes WHERE id = $1", [pb.id])).toHaveLength(0);
    expect(await asApp(onlyA, "SELECT 1 FROM student_ranks WHERE id = $1", [rk.id])).toHaveLength(0);
    expect(
      await asApp({ "app.branch_ids": b!.id }, "SELECT 1 FROM student_ranks WHERE id = $1", [rk.id]),
    ).toHaveLength(1);
    await expect(
      asApp(onlyA, "INSERT INTO programmes (branch_id, activity_id, name) VALUES ($1, $2, 'Sneaky')", [
        b!.id,
        act.id,
      ]),
    ).rejects.toThrow();
    for (const sql of [
      "DELETE FROM programmes WHERE id = $1",
      "DELETE FROM student_ranks WHERE id = $1",
      "DELETE FROM activities WHERE id = $1",
    ])
      await expect(
        asApp({ "app.all_branches": "on" }, sql, [
          sql.includes("programmes") ? pb.id : sql.includes("ranks") ? rk.id : act.id,
        ]),
      ).rejects.toThrow();
  });

  it("class tables follow their branch; overlapping sessions are refused by the database", async () => {
    const [a, b] = await makeBranches(h, 2);
    const act = await h.owner.activity.create({ data: { name: `Rls Cls ${Date.now()}` } });
    const prog = await h.owner.programme.create({ data: { branchId: b!.id, activityId: act.id, name: "P" } });
    const fac = await h.owner.facility.create({ data: { branchId: b!.id, name: "Hall" } });
    const cls = await h.owner.class.create({
      data: { branchId: b!.id, programmeId: prog.id, name: "C", capacity: 5, facilityId: fac.id },
    });
    const at = (hh: number) => new Date(`2031-05-05T${String(hh).padStart(2, "0")}:00:00Z`);
    const s1 = await h.owner.classSession.create({
      data: {
        branchId: b!.id,
        classId: cls.id,
        localDate: new Date("2031-05-05"),
        startsAt: at(10),
        endsAt: at(11),
        facilityId: fac.id,
      },
    });
    const onlyA = { "app.branch_ids": a!.id };
    for (const [table, id] of [
      ["facilities", fac.id],
      ["classes", cls.id],
      ["class_sessions", s1.id],
    ] as const)
      expect(await asApp(onlyA, `SELECT 1 FROM ${table} WHERE id = $1`, [id])).toHaveLength(0);
    // Same facility, overlapping time: refused even for the database owner.
    await expect(
      h.owner.classSession.create({
        data: {
          branchId: b!.id,
          classId: cls.id,
          localDate: new Date("2031-05-05"),
          startsAt: at(10),
          endsAt: at(12),
          facilityId: fac.id,
        },
      }),
    ).rejects.toThrow();
    // A coach cannot be in two places at once.
    const e = await h.owner.employee.create({
      data: { employeeNo: `RLS${Date.now()}`, fullName: "Rls Coach" },
    });
    const cls2 = await h.owner.class.create({
      data: { branchId: b!.id, programmeId: prog.id, name: "C2", capacity: 5 },
    });
    const s2 = await h.owner.classSession.create({
      data: {
        branchId: b!.id,
        classId: cls2.id,
        localDate: new Date("2031-05-05"),
        startsAt: at(10),
        endsAt: at(11),
      },
    });
    await h.owner
      .$executeRaw`INSERT INTO session_coaches (session_id, branch_id, employee_id, period) VALUES (${s1.id}::uuid, ${b!.id}::uuid, ${e.id}::uuid, tstzrange(now(), now()))`;
    await expect(
      h.owner
        .$executeRaw`INSERT INTO session_coaches (session_id, branch_id, employee_id, period) VALUES (${s2.id}::uuid, ${b!.id}::uuid, ${e.id}::uuid, tstzrange(now(), now()))`,
    ).rejects.toThrow();
    // Cancelling a session frees the coach; a cancelled session cannot be reinstated.
    await h.owner.classSession.update({
      where: { id: s1.id },
      data: { status: "cancelled", cancelReason: "test", cancelledAt: new Date() },
    });
    await h.owner
      .$executeRaw`INSERT INTO session_coaches (session_id, branch_id, employee_id, period) VALUES (${s2.id}::uuid, ${b!.id}::uuid, ${e.id}::uuid, tstzrange(now(), now()))`;
    await expect(
      h.owner.classSession.update({ where: { id: s1.id }, data: { status: "scheduled", cancelledAt: null } }),
    ).rejects.toThrow();
    await expect(
      asApp({ "app.all_branches": "on" }, "DELETE FROM class_sessions WHERE id = $1", [s1.id]),
    ).rejects.toThrow();
  });

  it("enrolment and attendance rows follow their branch and are never deleted", async () => {
    const [a, b] = await makeBranches(h, 2);
    const act = await h.owner.activity.create({ data: { name: `Rls Att ${Date.now()}` } });
    const prog = await h.owner.programme.create({ data: { branchId: b!.id, activityId: act.id, name: "P" } });
    const cls = await h.owner.class.create({
      data: { branchId: b!.id, programmeId: prog.id, name: "C", capacity: 5 },
    });
    const st = await h.owner.student.create({
      data: { registeredBranchId: b!.id, firstName: "Rls", lastName: "Att" },
    });
    const en = await h.owner.enrolment.create({
      data: { branchId: b!.id, studentId: st.id, programmeId: prog.id, startDate: new Date("2026-01-01") },
    });
    const ses = await h.owner.classSession.create({
      data: {
        branchId: b!.id,
        classId: cls.id,
        localDate: new Date("2031-06-02"),
        startsAt: new Date("2031-06-02T10:00:00Z"),
        endsAt: new Date("2031-06-02T11:00:00Z"),
      },
    });
    const at = await h.owner.attendance.create({
      data: { branchId: b!.id, sessionId: ses.id, studentId: st.id, status: "present" },
    });
    const onlyA = { "app.branch_ids": a!.id };
    expect(await asApp(onlyA, "SELECT 1 FROM enrolments WHERE id = $1", [en.id])).toHaveLength(0);
    expect(await asApp(onlyA, "SELECT 1 FROM attendance WHERE id = $1", [at.id])).toHaveLength(0);
    await expect(
      h.owner.attendance.create({
        data: { branchId: b!.id, sessionId: ses.id, studentId: st.id, status: "late" },
      }),
    ).rejects.toThrow();
    for (const sql of ["DELETE FROM attendance WHERE id = $1", "DELETE FROM enrolments WHERE id = $1"])
      await expect(
        asApp({ "app.all_branches": "on" }, sql, [sql.includes("attendance") ? at.id : en.id]),
      ).rejects.toThrow();
  });

  it("membership rows follow their branch; organisation-wide plans need an organisation-wide caller", async () => {
    const [a, b] = await makeBranches(h, 2);
    const act = await h.owner.activity.create({ data: { name: `Rls Mem ${Date.now()}` } });
    const prog = await h.owner.programme.create({ data: { branchId: b!.id, activityId: act.id, name: "P" } });
    const st = await h.owner.student.create({
      data: { registeredBranchId: b!.id, firstName: "Rls", lastName: "Mem" },
    });
    const en = await h.owner.enrolment.create({
      data: { branchId: b!.id, studentId: st.id, programmeId: prog.id, startDate: new Date("2026-01-01") },
    });
    const plan = await h.owner.membershipPlan.create({
      data: { branchId: b!.id, name: "B plan", durationMonths: 1, price: "10", currency: "AED" },
    });
    const org = await h.owner.membershipPlan.create({
      data: { branchId: null, name: `Org ${Date.now()}`, durationMonths: 1, price: "10", currency: "AED" },
    });
    const m = await h.owner.membership.create({
      data: {
        branchId: b!.id,
        studentId: st.id,
        enrolmentId: en.id,
        planId: plan.id,
        planName: "B plan",
        durationMonths: 1,
        price: "10",
        registrationFee: "0",
        currency: "AED",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-01-31"),
      },
    });
    const onlyA = { "app.branch_ids": a!.id };
    expect(await asApp(onlyA, "SELECT 1 FROM memberships WHERE id = $1", [m.id])).toHaveLength(0);
    expect(await asApp(onlyA, "SELECT 1 FROM membership_plans WHERE id = $1", [plan.id])).toHaveLength(0);
    expect(await asApp(onlyA, "SELECT 1 FROM membership_plans WHERE id = $1", [org.id])).toHaveLength(1);
    // A branch-scoped caller can neither change nor add organisation-wide plans.
    expect(
      await asApp(onlyA, "UPDATE membership_plans SET name = 'x' WHERE id = $1 RETURNING id", [org.id]),
    ).toHaveLength(0);
    await expect(
      asApp(
        onlyA,
        "INSERT INTO membership_plans (name, duration_months, price, currency) VALUES ('Sneaky', 1, 1, 'AED')",
      ),
    ).rejects.toThrow(/row-level security/);
    // Overlapping memberships on one enrolment are refused by the database itself.
    await expect(
      h.owner.membership.create({
        data: {
          branchId: b!.id,
          studentId: st.id,
          enrolmentId: en.id,
          planId: plan.id,
          planName: "B plan",
          durationMonths: 1,
          price: "10",
          registrationFee: "0",
          currency: "AED",
          startDate: new Date("2026-01-31"),
          endDate: new Date("2026-02-27"),
        },
      }),
    ).rejects.toThrow();
    for (const sql of ["DELETE FROM memberships WHERE id = $1", "DELETE FROM membership_plans WHERE id = $1"])
      await expect(
        asApp({ "app.all_branches": "on" }, sql, [sql.includes("plans") ? plan.id : m.id]),
      ).rejects.toThrow();
  });
});
