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
const key = () => ({ "Idempotency-Key": randomUUID() });

/** A branch with a student holding a membership (350.00 + 100.00 registration). */
async function world(price = "350.00", fee = "100.00") {
  const [b] = await makeBranches(h, 1);
  const act = await h.owner.activity.create({ data: { name: `Fin ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId: b!.id, activityId: act.id, name: `P ${uniq()}` },
  });
  const s = await h.owner.student.create({
    data: { registeredBranchId: b!.id, firstName: `S${uniq()}`, lastName: "Fin" },
  });
  const e = (
    await owner
      .post(`/students/${s.id}/enrolments`, { programmeId: programme.id, startDate: "2026-01-01" })
      .expect(201)
  ).body as { id: string };
  const plan = (
    await owner
      .post("/membership-plans", {
        branchId: b!.id,
        name: `Monthly ${uniq()}`,
        durationMonths: 1,
        price,
        registrationFee: fee,
        currency: "AED",
      })
      .expect(201)
  ).body as { id: string };
  const m = (
    await owner
      .post(`/enrolments/${e.id}/memberships`, { planId: plan.id, startDate: "2026-02-01" })
      .expect(201)
  ).body as { id: string };
  return { branch: b!, student: s, enrolment: e, membership: m, plan };
}

/** Every posted journal balances, and the receivable account equals the open invoice balances. */
async function ledgerChecks() {
  const unbalanced = await h.owner.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM (
      SELECT entry_id FROM journal_lines GROUP BY entry_id, currency HAVING sum(debit) <> sum(credit)) x`;
  expect(unbalanced[0]!.n).toBe(0);
  const [ar] = await h.owner.$queryRaw<{ ledger: string; open: string }[]>`
    SELECT
      (SELECT coalesce(sum(l.debit - l.credit), 0) FROM journal_lines l JOIN accounts a ON a.id = l.account_id
        WHERE a.system_key = 'receivable')::text AS ledger,
      (SELECT coalesce(sum(i.total - coalesce((SELECT sum(amount) FROM payment_allocations pa WHERE pa.invoice_id = i.id), 0)), 0)
        FROM invoices i WHERE i.status = 'issued')::text AS open`;
  expect(Number(ar!.ledger)).toBe(Number(ar!.open));
}

type Inv = {
  id: string;
  number: string;
  total: string;
  subtotal: string;
  taxTotal: string;
  balance: string;
  state: string;
  version: number;
  lines: { kind: string; netAmount: string; taxAmount: string; total: string }[];
};

describe("invoices (FIN-005, OD-011, OD-012)", () => {
  it("invoices a membership with its registration fee, once, numbered per branch and year", async () => {
    const w = await world();
    const inv = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201)).body as Inv;
    expect(inv).toMatchObject({
      total: "450.00",
      subtotal: "450.00",
      taxTotal: "0.00",
      balance: "450.00",
      state: "unpaid",
    });
    expect(inv.number).toMatch(new RegExp(`^INV-${w.branch.code}-\\d{4}-00001$`));
    expect(inv.lines.map((l) => l.kind)).toEqual(["membership", "registration"]);
    const again = await owner.post(`/memberships/${w.membership.id}/invoice`, {});
    expect(again.status).toBe(409);
    expect(again.body.code).toBe("ALREADY_INVOICED");
    await ledgerChecks();
  });

  it("adds VAT when the academy is VAT-registered, inside or on top of prices", async () => {
    const s0 = (await owner.get("/finance/settings").expect(200)).body;
    let s = (
      await owner
        .patch(
          "/finance/settings",
          { vatRegistered: true, vatRate: "5", taxRegistrationNo: "100000000000003" },
          ifMatch(s0.version),
        )
        .expect(200)
    ).body;
    try {
      const w = await world("350.00", "0");
      const inclusive = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201))
        .body as Inv & {
        isTaxInvoice: boolean;
        taxRegistrationNo: string;
      };
      expect(inclusive).toMatchObject({
        total: "350.00",
        subtotal: "333.33",
        taxTotal: "16.67",
        isTaxInvoice: true,
      });
      expect(inclusive.taxRegistrationNo).toBe("100000000000003");
      s = (
        await owner.patch("/finance/settings", { pricesIncludeVat: false }, ifMatch(s.version)).expect(200)
      ).body;
      const w2 = await world("350.00", "0");
      const onTop = (await owner.post(`/memberships/${w2.membership.id}/invoice`, {}).expect(201))
        .body as Inv;
      expect(onTop).toMatchObject({ subtotal: "350.00", taxTotal: "17.50", total: "367.50" });
      await ledgerChecks();
    } finally {
      await owner
        .patch(
          "/finance/settings",
          { vatRegistered: false, pricesIncludeVat: true, taxRegistrationNo: null },
          ifMatch(s.version),
        )
        .expect(200);
    }
  });

  it("discounts need a reason, and above the limit need someone who manages fees", async () => {
    const w = await world();
    expect((await owner.post(`/memberships/${w.membership.id}/invoice`, { discount: "35" })).status).toBe(
      400,
    );
    const reception = await loginAs(h, [{ role: "receptionist", branchId: w.branch.id }]);
    const big = await reception.post(`/memberships/${w.membership.id}/invoice`, {
      discount: "100",
      discountReason: "Sibling",
    });
    expect(big.status).toBe(403);
    expect(big.body.code).toBe("DISCOUNT_LIMIT");
    const small = (
      await reception
        .post(`/memberships/${w.membership.id}/invoice`, { discount: "35", discountReason: "Sibling" })
        .expect(201)
    ).body as Inv & { discountTotal: string };
    expect(small).toMatchObject({ total: "415.00", discountTotal: "35.00" });
  });

  it("other items can be invoiced; an unpaid invoice is voided by a reversal, a paid one is not", async () => {
    const w = await world();
    const inv = (
      await owner
        .post(`/students/${w.student.id}/invoices`, {
          lines: [
            { description: "Grading", unitPrice: "150.00" },
            { description: "Uniform", quantity: 2, unitPrice: "75.50" },
          ],
        })
        .expect(201)
    ).body as Inv;
    expect(inv.total).toBe("301.00");
    expect((await owner.post(`/invoices/${inv.id}/void`, { reason: "x" }, ifMatch(inv.version))).status).toBe(
      400,
    );
    const voided = (
      await owner
        .post(`/invoices/${inv.id}/void`, { reason: "Entered twice" }, ifMatch(inv.version))
        .expect(200)
    ).body as Inv;
    expect(voided).toMatchObject({ state: "void", balance: "0.00" });
    const journals = await h.owner.journalEntry.findMany({
      where: { sourceId: inv.id },
      orderBy: { number: "asc" },
    });
    expect(journals.map((j) => [j.sourceType, j.status])).toEqual([
      ["invoice", "reversed"],
      ["invoice_void", "posted"],
    ]);
    // Paid invoices are refunded, not voided.
    const paid = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201)).body as Inv;
    await owner
      .post(`/students/${w.student.id}/payments`, { amount: "450", method: "cash" }, key())
      .expect(201);
    const refused = await owner.post(`/invoices/${paid.id}/void`, { reason: "Wrong" }, ifMatch(paid.version));
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("INVOICE_HAS_PAYMENTS");
    await ledgerChecks();
  });
});

describe("payments, credit and refunds (FIN-006..008, BR-FIN-06/07/12/13)", () => {
  it("pays the oldest invoice first, keeps the rest as credit, and is safe to repeat", async () => {
    const w = await world();
    const first = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201)).body as Inv;
    const second = (
      await owner
        .post(`/students/${w.student.id}/invoices`, { lines: [{ description: "Grading", unitPrice: "100" }] })
        .expect(201)
    ).body as Inv;
    const k = key();
    const p = await owner
      .post(`/students/${w.student.id}/payments`, { amount: "500.00", method: "card" }, k)
      .expect(201);
    expect(p.body).toMatchObject({ amount: "500.00", applied: "500.00" });
    expect(p.body.receiptNo).toMatch(/^RCT-/);
    // The same request again returns the same receipt, nothing is charged twice.
    const repeat = await owner
      .post(`/students/${w.student.id}/payments`, { amount: "500.00", method: "card" }, k)
      .expect(200);
    expect(repeat.body.id).toBe(p.body.id);
    expect(
      (await owner.post(`/students/${w.student.id}/payments`, { amount: "1.00", method: "card" }, k)).status,
    ).toBe(409);
    expect(
      (await owner.post(`/students/${w.student.id}/payments`, { amount: "1.00", method: "card" })).status,
    ).toBe(400);

    let account = (await owner.get(`/students/${w.student.id}/account`).expect(200)).body;
    const byId = (id: string) => account.invoices.find((i: { id: string }) => i.id === id);
    expect(byId(first.id)).toMatchObject({ state: "paid", balance: "0.00" });
    expect(byId(second.id)).toMatchObject({ state: "part_paid", balance: "50.00" });

    // Paying more than owed leaves credit, which can be used on a later invoice.
    await owner
      .post(`/students/${w.student.id}/payments`, { amount: "80", method: "cash" }, key())
      .expect(201);
    account = (await owner.get(`/students/${w.student.id}/account`).expect(200)).body;
    expect(account.totals).toEqual([{ currency: "AED", owed: "0.00", credit: "30.00" }]);
    const third = (
      await owner
        .post(`/students/${w.student.id}/invoices`, { lines: [{ description: "Belt", unitPrice: "40" }] })
        .expect(201)
    ).body as Inv;
    const used = (await owner.post(`/invoices/${third.id}/apply-credit`).expect(200)).body as Inv;
    expect(used).toMatchObject({ balance: "10.00", state: "part_paid" });
    expect((await owner.post(`/invoices/${third.id}/apply-credit`)).status).toBe(409);
    await ledgerChecks();
  });

  it("a refund needs a second person; it comes from credit first, then from what was paid", async () => {
    const w = await world();
    await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201);
    const pay = (
      await owner
        .post(`/students/${w.student.id}/payments`, { amount: "500", method: "cash" }, key())
        .expect(201)
    ).body as { id: string };
    const accountant = await loginAs(h, [{ role: "accountant", branchId: w.branch.id }]);
    expect(
      (
        await accountant.post(`/payments/${pay.id}/refunds`, {
          amount: "600",
          method: "cash",
          reason: "Leaving",
        })
      ).status,
    ).toBe(422);
    const r = (
      await accountant
        .post(`/payments/${pay.id}/refunds`, { amount: "100", method: "cash", reason: "Leaving" })
        .expect(201)
    ).body as { id: string; status: string };
    expect(r.status).toBe("requested");
    const self = await accountant.post(`/refunds/${r.id}/decide`, { approve: true });
    expect(self.status).toBe(403);
    expect(self.body.code).toBe("SAME_PERSON");
    const approved = (await owner.post(`/refunds/${r.id}/decide`, { approve: true }).expect(200)).body;
    expect(approved.status).toBe("approved");
    const row = await h.owner.refund.findUniqueOrThrow({ where: { id: r.id } });
    expect([row.fromCredit?.toString(), row.fromPaid?.toString()]).toEqual(["50", "50"]);
    expect((await owner.post(`/refunds/${r.id}/decide`, { approve: false })).status).toBe(409);
    const account = (await owner.get(`/students/${w.student.id}/account`).expect(200)).body;
    expect(account.totals[0]).toMatchObject({ owed: "0.00", credit: "0.00" });
    expect(account.payments[0]).toMatchObject({ refunded: "100.00", refundable: "400.00" });
    await ledgerChecks();
  });
});

describe("expenses, reports and periods (FIN-009..015)", () => {
  it("reports agree with the ledger; the trial balance balances; a closed month takes no postings", async () => {
    const w = await world();
    await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201);
    await owner
      .post(`/students/${w.student.id}/payments`, { amount: "200", method: "bank_transfer" }, key())
      .expect(201);
    const accounts = (await owner.get("/accounts").expect(200)).body.data as {
      id: string;
      code: string;
      type: string;
    }[];
    const rent = accounts.find((a) => a.code === "5000")!;
    const income = accounts.find((a) => a.code === "4000")!;
    const today = (
      await h.owner.$queryRaw<{ d: Date }[]>`SELECT (now() AT TIME ZONE 'Asia/Dubai')::date AS d`
    )[0]!.d
      .toISOString()
      .slice(0, 10);
    expect(
      (
        await owner.post("/expenses", {
          branchId: w.branch.id,
          spentOn: today,
          accountId: income.id,
          amount: "10",
          method: "cash",
          description: "x",
        })
      ).status,
    ).toBe(400);
    const exp = (
      await owner
        .post("/expenses", {
          branchId: w.branch.id,
          spentOn: today,
          accountId: rent.id,
          amount: "120.00",
          method: "cash",
          description: "Mats",
        })
        .expect(201)
    ).body as { id: string; version: number };

    const sum = (
      await owner
        .get(`/finance/summary?branchId=${w.branch.id}&from=${today.slice(0, 8)}01&to=${today}`)
        .expect(200)
    ).body;
    expect(sum.data).toHaveLength(1);
    expect(sum.data[0]).toMatchObject({
      currency: "AED",
      incomeTotal: "450.00",
      expenseTotal: "120.00",
      profit: "330.00",
      received: "200.00",
      owedNow: "250.00",
    });
    const tb = (await owner.get(`/finance/trial-balance?branchId=${w.branch.id}&asOf=${today}`).expect(200))
      .body;
    expect(tb.data[0].totalDebit).toBe(tb.data[0].totalCredit);
    const dash = (await owner.get(`/dashboard?branchId=${w.branch.id}`).expect(200)).body;
    expect(dash.money).toEqual([
      { currency: "AED", invoicedThisMonth: "450.00", receivedThisMonth: "200.00", owedNow: "250.00" },
    ]);
    const aging = (await owner.get(`/finance/receivables?branchId=${w.branch.id}`).expect(200)).body;
    expect(aging.totals[0]).toMatchObject({ total: "250.00", current: "250.00" });

    await owner
      .post(`/expenses/${exp.id}/void`, { reason: "Wrong branch" }, ifMatch(exp.version))
      .expect(200);
    const after = (
      await owner
        .get(`/finance/summary?branchId=${w.branch.id}&from=${today.slice(0, 8)}01&to=${today}`)
        .expect(200)
    ).body;
    expect(after.data[0].expenseTotal).toBe("0.00");

    // Close a past month (created here for the test) and try to post into it.
    const past = await h.owner.accountingPeriod.upsert({
      where: { startsOn: new Date("2025-01-01") },
      create: { startsOn: new Date("2025-01-01"), endsOn: new Date("2025-01-31") },
      update: {},
    });
    const closed = (
      await owner.post(`/finance/periods/${past.id}/close`, {}, ifMatch(past.version)).expect(200)
    ).body;
    expect(closed.status).toBe("closed");
    const late = await owner.post("/expenses", {
      branchId: w.branch.id,
      spentOn: "2025-01-15",
      accountId: rent.id,
      amount: "5",
      method: "cash",
      description: "Late",
    });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe("PERIOD_CLOSED");
    // A month before a closed one is not opened by a new entry either.
    const older = await owner.post("/expenses", {
      branchId: w.branch.id,
      spentOn: "2024-11-15",
      accountId: rent.id,
      amount: "5",
      method: "cash",
      description: "Older",
    });
    expect(older.status).toBe(409);
    expect(older.body.code).toBe("PERIOD_CLOSED");
    expect(await h.owner.accountingPeriod.count({ where: { startsOn: new Date("2024-11-01") } })).toBe(0);
    const current = (await owner.get("/finance/periods").expect(200)).body.data.find(
      (p: { month: string }) => p.month === today.slice(0, 7),
    );
    expect(
      (await owner.post(`/finance/periods/${current.id}/close`, {}, ifMatch(current.version))).status,
    ).toBe(409);
    await owner
      .post(`/finance/periods/${past.id}/reopen`, { reason: "Test done" }, ifMatch(closed.version))
      .expect(200);
    await ledgerChecks();
  });

  it("other branches see nothing, and the database refuses to change or delete posted money", async () => {
    const w = await world();
    const inv = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201)).body as Inv;
    const pay = (
      await owner
        .post(`/students/${w.student.id}/payments`, { amount: "50", method: "cash" }, key())
        .expect(201)
    ).body as { id: string };
    const [other] = await makeBranches(h, 1);
    const elsewhere = await loginAs(h, [{ role: "accountant", branchId: other!.id }]);
    expect((await elsewhere.get(`/invoices/${inv.id}`)).status).toBe(404);
    expect((await elsewhere.get(`/payments/${pay.id}`)).status).toBe(404);
    expect((await elsewhere.get(`/students/${w.student.id}/account`)).status).toBe(404);
    expect((await elsewhere.post(`/memberships/${w.membership.id}/invoice`, {})).status).toBe(404);
    expect(
      (await elsewhere.post(`/students/${w.student.id}/payments`, { amount: "1", method: "cash" }, key()))
        .status,
    ).toBe(404);
    const list = (await elsewhere.get("/invoices").expect(200)).body.data as { id: string }[];
    expect(list.map((i) => i.id)).not.toContain(inv.id);
    // A coach has no finance access at all.
    const coach = await loginAs(h, [{ role: "coach", branchId: w.branch.id }]);
    expect((await coach.get("/invoices")).status).toBe(403);

    const entry = await h.owner.journalEntry.findFirstOrThrow({ where: { sourceId: inv.id } });
    await expect(
      h.owner.journalLine.updateMany({ where: { entryId: entry.id }, data: { debit: 1 } }),
    ).rejects.toThrow();
    await expect(h.owner.journalEntry.delete({ where: { id: entry.id } })).rejects.toThrow();
    await expect(
      h.owner.invoice.update({ where: { id: inv.id }, data: { total: 1, subtotal: 1 } }),
    ).rejects.toThrow();
    await expect(h.owner.payment.delete({ where: { id: pay.id } })).rejects.toThrow();
    // An unbalanced journal cannot be posted.
    await expect(
      h.owner.$transaction(async (tx) => {
        const e = await tx.journalEntry.create({
          data: { branchId: w.branch.id, postingDate: new Date(), sourceType: "expense", memo: "bad" },
        });
        const acc = await tx.account.findFirstOrThrow({ where: { code: "1000" } });
        await tx.journalLine.create({
          data: { entryId: e.id, accountId: acc.id, branchId: w.branch.id, debit: 5, currency: "AED" },
        });
        await tx.journalEntry.update({ where: { id: e.id }, data: { status: "posted" } });
      }),
    ).rejects.toThrow();
  });
});

describe("review fixes (Phase 5 code review)", () => {
  it("refuses a zero invoice, duplicate or too-early invoice choices, and other-branch memberships", async () => {
    const w = await world("0", "0");
    const zero = await owner.post(`/memberships/${w.membership.id}/invoice`, {});
    expect(zero.status).toBe(422);
    expect(zero.body.code).toBe("NOTHING_TO_INVOICE");

    const v = await world();
    const inv = (await owner.post(`/memberships/${v.membership.id}/invoice`, {}).expect(201)).body as Inv;
    const dup = await owner.post(
      `/students/${v.student.id}/payments`,
      { amount: "900", method: "cash", invoiceIds: [inv.id, inv.id] },
      key(),
    );
    expect(dup.status).toBe(400);
    // Paid before the invoice existed: it cannot pay that invoice; it all becomes credit.
    const early = await owner.post(
      `/students/${v.student.id}/payments`,
      { amount: "50", method: "cash", invoiceIds: [inv.id], receivedOn: "2025-06-01" },
      key(),
    );
    expect(early.status).toBe(400);
    const credit = (
      await owner
        .post(
          `/students/${v.student.id}/payments`,
          { amount: "50", method: "cash", receivedOn: "2025-06-01" },
          key(),
        )
        .expect(201)
    ).body as { allocations: unknown[] };
    expect(credit.allocations).toEqual([]);

    // A membership priced in another currency than the home branch's cannot be invoiced (OD-043):
    // payments are taken in the branch currency, so it could never be paid.
    const plan = (
      await owner
        .post("/membership-plans", {
          branchId: v.branch.id,
          name: `Dollars ${uniq()}`,
          durationMonths: 1,
          price: "100",
          registrationFee: "0",
          currency: "USD",
        })
        .expect(201)
    ).body as { id: string };
    const m = (
      await owner
        .post(`/enrolments/${v.enrolment.id}/memberships`, { planId: plan.id, startDate: "2026-04-01" })
        .expect(201)
    ).body as { id: string };
    const away = await owner.post(`/memberships/${m.id}/invoice`, {});
    expect(away.status).toBe(409);
    expect(away.body.code).toBe("NOT_HOME_BRANCH");
    await ledgerChecks();
  });

  it("lists open invoices by state beyond the newest ones, and a refund gives back its VAT", async () => {
    const w = await world();
    const inv = (await owner.post(`/memberships/${w.membership.id}/invoice`, {}).expect(201)).body as Inv;
    const open = (await owner.get(`/invoices?branchId=${w.branch.id}&status=open`).expect(200)).body;
    expect(open.data.map((i: { id: string }) => i.id)).toContain(inv.id);

    const s0 = (await owner.get("/finance/settings").expect(200)).body;
    const s1 = (
      await owner
        .patch("/finance/settings", { vatRegistered: true, vatRate: "5" }, ifMatch(s0.version))
        .expect(200)
    ).body;
    try {
      const v = await world("105.00", "0");
      await owner.post(`/memberships/${v.membership.id}/invoice`, {}).expect(201);
      const pay = (
        await owner
          .post(`/students/${v.student.id}/payments`, { amount: "105", method: "cash" }, key())
          .expect(201)
      ).body as { id: string };
      const r = (
        await owner
          .post(`/payments/${pay.id}/refunds`, { amount: "105", method: "cash", reason: "Left" })
          .expect(201)
      ).body as { id: string };
      const approver = await loginAs(h, [{ role: "owner", branchId: null }]);
      await approver.post(`/refunds/${r.id}/decide`, { approve: true }).expect(200);
      const row = await h.owner.refund.findUniqueOrThrow({ where: { id: r.id } });
      const lines = await h.owner.$queryRaw<{ key: string; debit: string }[]>`
        SELECT a.system_key AS key, l.debit::text AS debit FROM journal_lines l
        JOIN accounts a ON a.id = l.account_id WHERE l.entry_id = ${row.journalEntryId}::uuid AND l.debit > 0
        ORDER BY a.system_key`;
      expect(lines.map((l) => [l.key, Number(l.debit)])).toEqual([
        ["refunds", 100],
        ["vat_payable", 5],
      ]);
    } finally {
      await owner
        .patch(
          "/finance/settings",
          { vatRegistered: s0.vatRegistered, vatRate: s0.vatRate },
          ifMatch(s1.version),
        )
        .expect(200);
    }
    await ledgerChecks();
  });
});
