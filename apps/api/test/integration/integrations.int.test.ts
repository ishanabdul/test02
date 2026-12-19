import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SandboxGateway } from "../../src/integrations/adapters.js";
import { csvCell } from "../../src/integrations/accounting-export.service.js";
import { PAYMENT_GATEWAY } from "../../src/integrations/ports.js";
import { type Client, type Harness, loginAs, makeBranches, startHarness } from "./harness.js";

let h: Harness;
let owner: Client;
let gw: SandboxGateway;
beforeAll(async () => {
  h = await startHarness();
  owner = await loginAs(h, [{ role: "owner", branchId: null }]);
  gw = h.app.get(PAYMENT_GATEWAY);
});
afterAll(async () => {
  await h.close();
});

const uniq = () => randomUUID().slice(0, 6);

async function family(branchId: string) {
  const s = await h.owner.student.create({
    data: { registeredBranchId: branchId, firstName: `S${uniq()}`, lastName: "Msg" },
  });
  const payer = await h.owner.guardian.create({
    data: { fullName: "Pay Parent", phone: "+971500000101", whatsappOptIn: true, createdBranchId: branchId },
  });
  const quiet = await h.owner.guardian.create({
    data: { fullName: "Quiet Parent", phone: "+971500000102", createdBranchId: branchId },
  });
  await h.owner.studentGuardian.create({
    data: { studentId: s.id, guardianId: payer.id, relationship: "Father", isBilling: true },
  });
  await h.owner.studentGuardian.create({
    data: { studentId: s.id, guardianId: quiet.id, relationship: "Mother", isPrimary: true },
  });
  return { student: s, payer, quiet };
}

async function invoice(studentId: string, amount = "450.00") {
  return (
    await owner
      .post(`/students/${studentId}/invoices`, { lines: [{ description: "Uniform", unitPrice: amount }] })
      .expect(201)
  ).body as { id: string; total: string };
}

type Msg = {
  status: string;
  channel: string;
  recipient: string | null;
  skipReason: string | null;
  body: string;
  guardianId: string | null;
};

describe("guardian messages (NTF-001..003)", () => {
  it("reminds the billing guardian by WhatsApp only with opt-in, logs the rest as skipped, and sends nothing real", async () => {
    const [a] = await makeBranches(h, 1);
    const f = await family(a!.id);
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const none = await desk
      .post(`/students/${f.student.id}/messages`, { template: "fee_reminder" })
      .expect(422);
    expect(none.body.code).toBe("NOTHING_OWED");
    await invoice(f.student.id);
    const r = (
      await desk.post(`/students/${f.student.id}/messages`, { template: "fee_reminder" }).expect(200)
    ).body as {
      testMode: boolean;
      data: Msg[];
    };
    expect(r.testMode).toBe(true);
    expect(r.data).toHaveLength(1);
    expect(r.data[0]).toMatchObject({
      status: "simulated",
      channel: "whatsapp",
      recipient: "+971500000101",
      guardianId: f.payer.id,
    });
    expect(r.data[0]!.body).toContain(a!.name);
    expect(r.data[0]!.body).toMatch(/\d+\.\d{2} still to pay/);

    // The primary guardian has no opt-in and no email: logged as skipped, never sent.
    await h.owner.membership.findFirst(); // no membership: the ending note is refused
    const ending = await desk
      .post(`/students/${f.student.id}/messages`, { template: "membership_ending" })
      .expect(422);
    expect(ending.body.code).toBe("NO_MEMBERSHIP");

    const log = (await desk.get(`/messages?studentId=${f.student.id}`).expect(200)).body as {
      testMode: boolean;
      data: Msg[];
    };
    expect(log.testMode).toBe(true);
    expect(log.data).toHaveLength(1);
    await expect(
      h.owner.notificationLog.deleteMany({ where: { studentId: f.student.id } }),
    ).rejects.toThrow();
    await expect(
      h.owner.notificationLog.updateMany({ where: { studentId: f.student.id }, data: { body: "x" } }),
    ).rejects.toThrow();
  });

  it("tells the guardians of a cancelled session once, and only for a cancelled session", async () => {
    const [a] = await makeBranches(h, 1);
    const f = await family(a!.id);
    const act = await h.owner.activity.create({ data: { name: `Msg ${uniq()}` } });
    const programme = await h.owner.programme.create({
      data: { branchId: a!.id, activityId: act.id, name: `P ${uniq()}` },
    });
    const enr = await h.owner.enrolment.create({
      data: {
        branchId: a!.id,
        studentId: f.student.id,
        programmeId: programme.id,
        startDate: new Date("2026-01-01"),
      },
    });
    const cls = await h.owner.class.create({
      data: { branchId: a!.id, programmeId: programme.id, name: `Kata ${uniq()}`, capacity: 10 },
    });
    await h.owner.classMember.create({
      data: {
        branchId: a!.id,
        classId: cls.id,
        studentId: f.student.id,
        enrolmentId: enr.id,
        joinedOn: new Date("2026-01-01"),
      },
    });
    const session = await h.owner.classSession.create({
      data: {
        branchId: a!.id,
        classId: cls.id,
        localDate: new Date("2027-05-03"),
        startsAt: new Date("2027-05-03T13:00:00Z"),
        endsAt: new Date("2027-05-03T14:00:00Z"),
      },
    });
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const early = await desk.post(`/sessions/${session.id}/notify-cancellation`).expect(409);
    expect(early.body.code).toBe("NOT_CANCELLED");
    await h.owner.classSession.update({
      where: { id: session.id },
      data: { status: "cancelled", cancelReason: "Coach unwell", cancelledAt: new Date() },
    });
    const sent = (await desk.post(`/sessions/${session.id}/notify-cancellation`).expect(200)).body as {
      data: Msg[];
    };
    // Primary guardian only (not opted in, no email): skipped and logged.
    expect(sent.data).toEqual([expect.objectContaining({ status: "skipped", guardianId: f.quiet.id })]);
    expect(sent.data[0]!.skipReason).toMatch(/opt-in/);
    expect(sent.data[0]!.body).toContain("Coach unwell");
    const again = await desk.post(`/sessions/${session.id}/notify-cancellation`).expect(409);
    expect(again.body.code).toBe("ALREADY_NOTIFIED");
  });

  it("keeps other branches' students and messages out of reach", async () => {
    const [a, b] = await makeBranches(h, 2);
    const f = await family(b!.id);
    await invoice(f.student.id);
    await owner.post(`/students/${f.student.id}/messages`, { template: "fee_reminder" }).expect(200);
    const deskA = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    await deskA.post(`/students/${f.student.id}/messages`, { template: "fee_reminder" }).expect(404);
    await deskA.get(`/messages?branchId=${b!.id}`).expect(403);
    const mine = (await deskA.get("/messages").expect(200)).body.data as { branchId: string }[];
    expect(mine.every((m) => m.branchId === a!.id)).toBe(true);
    const coach = await loginAs(h, [{ role: "coach", branchId: b!.id }]);
    await coach.post(`/students/${f.student.id}/messages`, { template: "fee_reminder" }).expect(403);
  });
});

type Link = {
  id: string;
  status: string;
  amount: string;
  paymentId: string | null;
  testMode: boolean;
  checkoutPath: string;
};

describe("online payments through the test gateway (PGW-001..004)", () => {
  it("records a payment only from a verified event, once, and refuses forged, stale and replayed events", async () => {
    const [a] = await makeBranches(h, 1);
    const f = await family(a!.id);
    const inv = await invoice(f.student.id, "450.00");
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const link = (await desk.post(`/invoices/${inv.id}/payment-links`).expect(201)).body as Link;
    expect(link).toMatchObject({
      status: "pending",
      amount: "450.00",
      testMode: true,
      checkoutPath: `/pay/sandbox/${link.id}`,
    });
    // Asking again reuses the open link.
    expect(((await desk.post(`/invoices/${inv.id}/payment-links`).expect(201)).body as Link).id).toBe(
      link.id,
    );
    const ref = (await h.owner.paymentIntent.findUniqueOrThrow({ where: { id: link.id } })).providerRef;

    const body = JSON.stringify({
      id: `evt_${uniq()}xx`,
      type: "payment.succeeded",
      ref,
      amount: "450",
      currency: a!.currency,
    });
    const now = Math.floor(Date.now() / 1000);
    const send = (b: string, ts: number, sig = gw.sign(b, ts)) =>
      h.http
        .post("/api/v1/webhooks/payments/sandbox")
        .set("Content-Type", "application/json")
        .set("X-Sandbox-Timestamp", String(ts))
        .set("X-Sandbox-Signature", sig)
        .send(b);
    await send(body, now, "0".repeat(64)).expect(400);
    await send(body, now - 3600).expect(400);
    await send(body.replace("450", "1"), now, gw.sign(body, now)).expect(400);
    await h.http.post("/api/v1/webhooks/payments/othergateway").send({}).expect(404);
    expect((await h.owner.paymentIntent.findUniqueOrThrow({ where: { id: link.id } })).status).toBe(
      "pending",
    );

    expect((await send(body, now).expect(200)).body).toEqual({ result: "succeeded" });
    expect((await send(body, now).expect(200)).body).toEqual({ result: "duplicate" });
    const paid = (await desk.get(`/payment-links/${link.id}`).expect(200)).body as Link;
    expect(paid.status).toBe("succeeded");
    const invoiceNow = await h.owner.invoice.findUniqueOrThrow({
      where: { id: inv.id },
      include: { allocations: true },
    });
    expect(invoiceNow.allocations.reduce((s, x) => s + Number(x.amount), 0)).toBe(450);
    expect(await h.owner.payment.count({ where: { studentId: f.student.id } })).toBe(1);

    // A second, different event for the same link changes nothing.
    const other = JSON.stringify({
      id: `evt_${uniq()}yy`,
      type: "payment.succeeded",
      ref,
      amount: "450",
      currency: a!.currency,
    });
    expect((await send(other, now).expect(200)).body.result).toMatch(/^ignored/);
    expect(await h.owner.payment.count({ where: { studentId: f.student.id } })).toBe(1);
    await desk.post(`/payment-links/${link.id}/simulate`, { outcome: "succeeded" }).expect(409);
    const closed = await desk.post(`/invoices/${inv.id}/payment-links`).expect(409);
    expect(closed.body.code).toBe("INVOICE_PAID");
  });

  it("simulates a declined payment, and keeps links within the caller's branches", async () => {
    const [a, b] = await makeBranches(h, 2);
    const f = await family(a!.id);
    const inv = await invoice(f.student.id, "99.00");
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const deskB = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const link = (await desk.post(`/invoices/${inv.id}/payment-links`).expect(201)).body as Link;
    await deskB.get(`/payment-links/${link.id}`).expect(404);
    await deskB.post(`/payment-links/${link.id}/simulate`, { outcome: "succeeded" }).expect(404);
    await deskB.post(`/invoices/${inv.id}/payment-links`).expect(404);
    const failed = (await desk.post(`/payment-links/${link.id}/simulate`, { outcome: "failed" }).expect(200))
      .body as Link & {
      failureReason: string;
    };
    expect(failed).toMatchObject({ status: "failed", paymentId: null });
    expect(failed.failureReason).toMatch(/simulated/);
    expect(await h.owner.payment.count({ where: { studentId: f.student.id } })).toBe(0);
    // A new link can be made after a failure.
    const again = (await desk.post(`/invoices/${inv.id}/payment-links`).expect(201)).body as Link;
    expect(again.id).not.toBe(link.id);
    const list = (await desk.get(`/invoices/${inv.id}/payment-links`).expect(200)).body as { data: Link[] };
    expect(list.data.map((l) => l.status).sort()).toEqual(["failed", "pending"]);
    await expect(
      h.owner.paymentIntent.update({ where: { id: link.id }, data: { status: "pending" } }),
    ).rejects.toThrow();
  });
});

describe("accounting export", () => {
  it("exports posted journal lines as CSV within the caller's branches", async () => {
    const [a, b] = await makeBranches(h, 2);
    const fa = await family(a!.id);
    const fb = await family(b!.id);
    await invoice(fa.student.id, "100.00");
    await invoice(fb.student.id, "200.00");
    const today = new Date().toISOString().slice(0, 10);
    const all = await owner.get(`/finance/journals/export?from=2026-01-01&to=${today}`).expect(200);
    expect(all.headers["content-type"]).toMatch(/text\/csv/);
    expect(all.text.split("\r\n")[0]).toBe(
      "entry,date,branch,source,memo,account_code,account_name,debit,credit,currency",
    );
    expect(all.text).toContain(a!.code);
    expect(all.text).toContain(b!.code);
    const acct = await loginAs(h, [{ role: "accountant", branchId: a!.id }]);
    const mine = await acct.get(`/finance/journals/export?from=2026-01-01&to=${today}`).expect(200);
    expect(mine.text).toContain(a!.code);
    expect(mine.text).not.toContain(b!.code);
    await acct.get(`/finance/journals/export?from=2026-01-01&to=${today}&branchId=${b!.id}`).expect(403);
    await acct.get("/finance/journals/export?from=2020-01-01&to=2023-01-01").expect(400);
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    await desk.get(`/finance/journals/export?from=2026-01-01&to=${today}`).expect(403);
  });

  it("neutralises spreadsheet formulas in text cells", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvCell("-5.00", false)).toBe("-5.00");
  });
});
