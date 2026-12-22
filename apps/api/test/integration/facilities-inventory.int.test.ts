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

async function facilityAt(branchId: string) {
  return h.owner.facility.create({ data: { branchId, name: `Mat ${uniq()}` } });
}

async function classSession(branchId: string, facilityId: string, start: string, end: string) {
  const act = await h.owner.activity.create({ data: { name: `Fac ${uniq()}` } });
  const programme = await h.owner.programme.create({
    data: { branchId, activityId: act.id, name: `P ${uniq()}` },
  });
  const cls = await h.owner.class.create({
    data: { branchId, programmeId: programme.id, name: `C ${uniq()}`, capacity: 10 },
  });
  await h.owner.$executeRaw`
    INSERT INTO class_sessions (branch_id, class_id, facility_id, local_date, starts_at, ends_at, status)
    VALUES (${branchId}::uuid, ${cls.id}::uuid, ${facilityId}::uuid, ${start.slice(0, 10)}::date,
            ${start}::timestamptz, ${end}::timestamptz, 'scheduled')`;
}

async function ledgerBalanced() {
  const [r] = await h.owner.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM (
      SELECT entry_id FROM journal_lines GROUP BY entry_id, currency HAVING sum(debit) <> sum(credit)) x`;
  expect(r!.n).toBe(0);
}

describe("facility bookings (FAC-001..003)", () => {
  it("refuses double bookings and clashes with classes, both ways, and keeps cancelled bookings", async () => {
    const [a] = await makeBranches(h, 1);
    const f = await facilityAt(a!.id);
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const day = "2027-03-10";
    const first = (
      await desk
        .post("/bookings", {
          facilityId: f.id,
          startsAt: `${day}T10:00:00Z`,
          endsAt: `${day}T11:00:00Z`,
          kind: "external",
          title: "Birthday party",
          customerName: "Layla",
          price: "300.00",
        })
        .expect(201)
    ).body as { id: string; version: number; currency: string; price: string };
    expect(first).toMatchObject({ currency: a!.currency, price: "300.00" });

    const clash = await desk
      .post("/bookings", {
        facilityId: f.id,
        startsAt: `${day}T10:30:00Z`,
        endsAt: `${day}T11:30:00Z`,
        kind: "internal",
        title: "Grading",
      })
      .expect(409);
    expect(clash.body.code).toBe("FACILITY_BOOKED");
    // Back-to-back is fine.
    await desk
      .post("/bookings", {
        facilityId: f.id,
        startsAt: `${day}T11:00:00Z`,
        endsAt: `${day}T12:00:00Z`,
        kind: "internal",
        title: "Grading",
      })
      .expect(201);

    // A class in the facility blocks a booking, and a booking blocks a class.
    await classSession(a!.id, f.id, `${day}T14:00:00Z`, `${day}T15:00:00Z`);
    const withClass = await desk
      .post("/bookings", {
        facilityId: f.id,
        startsAt: `${day}T14:30:00Z`,
        endsAt: `${day}T16:00:00Z`,
        kind: "internal",
        title: "Extra",
      })
      .expect(409);
    expect(withClass.body.code).toBe("FACILITY_HAS_CLASS");
    await expect(classSession(a!.id, f.id, `${day}T10:15:00Z`, `${day}T10:45:00Z`)).rejects.toThrow(/booked/);

    // Cancel needs a reason, keeps the row and frees the slot.
    await desk.post(`/bookings/${first.id}/cancel`, { reason: "x" }, ifMatch(first.version)).expect(400);
    await desk
      .post(`/bookings/${first.id}/cancel`, { reason: "Customer called off" }, ifMatch(first.version))
      .expect(200);
    await desk
      .post("/bookings", {
        facilityId: f.id,
        startsAt: `${day}T10:00:00Z`,
        endsAt: `${day}T11:00:00Z`,
        kind: "internal",
        title: "Open mat",
      })
      .expect(201);
    const all = await desk.get(`/bookings?from=${day}&to=${day}&status=all`).expect(200);
    expect(all.body.data.map((b: { status: string }) => b.status).sort()).toEqual([
      "booked",
      "booked",
      "cancelled",
    ]);
    await expect(h.owner.facilityBooking.deleteMany({ where: { facilityId: f.id } })).rejects.toThrow();
  });

  it("keeps other branches' facilities and bookings out of reach", async () => {
    const [a, b] = await makeBranches(h, 2);
    const fb = await facilityAt(b!.id);
    const deskA = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const booked = (
      await owner
        .post("/bookings", {
          facilityId: fb.id,
          startsAt: "2027-03-11T10:00:00Z",
          endsAt: "2027-03-11T11:00:00Z",
          kind: "internal",
          title: "B only",
        })
        .expect(201)
    ).body as { id: string; version: number };
    await deskA
      .post("/bookings", {
        facilityId: fb.id,
        startsAt: "2027-03-12T10:00:00Z",
        endsAt: "2027-03-12T11:00:00Z",
        kind: "internal",
        title: "Sneaky",
      })
      .expect(404);
    await deskA.patch(`/bookings/${booked.id}`, { title: "Mine now" }, ifMatch(booked.version)).expect(404);
    await deskA
      .post(`/bookings/${booked.id}/cancel`, { reason: "Not mine" }, ifMatch(booked.version))
      .expect(404);
    await deskA.get(`/bookings?branchId=${b!.id}&from=2027-03-11&to=2027-03-11`).expect(403);
    const mine = await deskA.get("/bookings?from=2027-03-11&to=2027-03-11").expect(200);
    expect(mine.body.data).toEqual([]);
    const coach = await loginAs(h, [{ role: "coach", branchId: b!.id }]);
    await coach
      .post("/bookings", {
        facilityId: fb.id,
        startsAt: "2027-03-13T10:00:00Z",
        endsAt: "2027-03-13T11:00:00Z",
        kind: "internal",
        title: "x",
      })
      .expect(403);
  });
});

describe("booking checks use the branch's own day", () => {
  it("checks a coach's assignment on the branch's local date, and keeps the outside customer's name", async () => {
    const [a] = await makeBranches(h, 1);
    await h.owner.branch.update({ where: { id: a!.id }, data: { timezone: "Asia/Dubai" } });
    const f = await facilityAt(a!.id);
    const e = await h.owner.employee.create({ data: { employeeNo: `E${uniq()}`, fullName: "Night Coach" } });
    await h.owner.employeeBranchAssignment.create({
      data: { employeeId: e.id, branchId: a!.id, position: "Coach", startDate: new Date("2027-04-02") },
    });
    // 01:00 on 2 April in Dubai is 21:00 UTC on 1 April.
    const ok = (
      await owner
        .post("/bookings", {
          facilityId: f.id,
          startsAt: "2027-04-01T21:00:00Z",
          endsAt: "2027-04-01T22:00:00Z",
          kind: "external",
          title: "Late hire",
          customerName: "Sara",
          employeeId: e.id,
        })
        .expect(201)
    ).body as { id: string; version: number };
    await owner
      .post("/bookings", {
        facilityId: f.id,
        startsAt: "2027-04-01T19:00:00Z",
        endsAt: "2027-04-01T20:00:00Z",
        kind: "internal",
        title: "Too early",
        employeeId: e.id,
      })
      .expect(400);
    await owner.patch(`/bookings/${ok.id}`, { customerName: "  " }, ifMatch(ok.version)).expect(400);
    await owner.patch(`/bookings/${ok.id}`, { customerName: "" }, ifMatch(ok.version)).expect(400);
  });
});

type Stock = {
  branchId: string;
  itemId: string;
  onHand: number;
  value: string;
  averageCost: string;
  low: boolean;
};

describe("inventory (INV-001..004)", () => {
  async function item(currency: string, salePrice = "25.00") {
    return (
      await owner
        .post("/inventory/items", {
          sku: `GI-${uniq()}`,
          name: `Gi ${uniq()}`,
          currency,
          salePrice,
          reorderLevel: 5,
        })
        .expect(201)
    ).body as { id: string; version: number };
  }
  const stockOf = async (c: Client, branchId: string, itemId: string) =>
    ((await c.get(`/inventory/stock?branchId=${branchId}`).expect(200)).body.data as Stock[]).find(
      (s) => s.itemId === itemId,
    );

  it("values stock at weighted average cost and posts every movement to the books", async () => {
    const [a, b] = await makeBranches(h, 2);
    const it1 = await item(a!.currency);
    const store = await loginAs(h, [
      { role: "inventory_admin", branchId: a!.id },
      { role: "inventory_admin", branchId: b!.id },
    ]);
    await store
      .post("/inventory/receipts", {
        branchId: a!.id,
        itemId: it1.id,
        quantity: 10,
        unitCost: "5.00",
        method: "cash",
      })
      .expect(201);
    await store
      .post("/inventory/receipts", {
        branchId: a!.id,
        itemId: it1.id,
        quantity: 10,
        unitCost: "7.00",
        method: "bank_transfer",
      })
      .expect(201);
    expect(await stockOf(store, a!.id, it1.id)).toMatchObject({
      onHand: 20,
      value: "120.00",
      averageCost: "6.00",
      low: false,
    });

    await store
      .post("/inventory/adjustments", { branchId: a!.id, itemId: it1.id, kind: "issue", quantity: 3 })
      .expect(400);
    await store
      .post("/inventory/adjustments", {
        branchId: a!.id,
        itemId: it1.id,
        kind: "issue",
        quantity: 3,
        reason: "Given to new coaches",
      })
      .expect(201);
    const over = await store
      .post("/inventory/adjustments", {
        branchId: a!.id,
        itemId: it1.id,
        kind: "adjustment",
        quantity: -50,
        reason: "Count",
      })
      .expect(409);
    expect(over.body.code).toBe("NOT_ENOUGH_STOCK");

    await store
      .post("/inventory/transfers", { fromBranchId: a!.id, toBranchId: b!.id, itemId: it1.id, quantity: 14 })
      .expect(201);
    expect(await stockOf(store, a!.id, it1.id)).toMatchObject({ onHand: 3, value: "18.00", low: true });
    expect(await stockOf(store, b!.id, it1.id)).toMatchObject({
      onHand: 14,
      value: "84.00",
      averageCost: "6.00",
    });

    // The books agree with the shelves, and the transfers account nets to zero.
    const [books] = await h.owner.$queryRaw<{ inv: string; ib: string; wo: string }[]>`
      SELECT
        coalesce(sum(l.debit - l.credit) FILTER (WHERE a.system_key = 'inventory'), 0)::text AS inv,
        coalesce(sum(l.debit - l.credit) FILTER (WHERE a.system_key = 'interbranch'), 0)::text AS ib,
        coalesce(sum(l.debit - l.credit) FILTER (WHERE a.system_key = 'stock_writeoff'), 0)::text AS wo
      FROM journal_lines l JOIN accounts a ON a.id = l.account_id
      WHERE l.branch_id IN (${a!.id}::uuid, ${b!.id}::uuid)`;
    expect(Number(books!.inv)).toBe(102);
    expect(Number(books!.ib)).toBe(0);
    expect(Number(books!.wo)).toBe(18);
    await ledgerBalanced();
    await expect(h.owner.stockMovement.deleteMany({ where: { itemId: it1.id } })).rejects.toThrow();
  });

  it("sells to a student with an invoice, takes the stock out and books the cost of sale", async () => {
    const [a, b] = await makeBranches(h, 2);
    const it1 = await item(a!.currency, "25.00");
    const desk = await loginAs(h, [{ role: "receptionist", branchId: a!.id }]);
    const deskB = await loginAs(h, [{ role: "receptionist", branchId: b!.id }]);
    const s = await h.owner.student.create({
      data: { registeredBranchId: a!.id, firstName: `S${uniq()}`, lastName: "Shop" },
    });
    await desk
      .post("/inventory/receipts", {
        branchId: a!.id,
        itemId: it1.id,
        quantity: 4,
        unitCost: "10.00",
        method: "cash",
      })
      .expect(201);

    const tooMany = await desk
      .post(`/students/${s.id}/sales`, { lines: [{ itemId: it1.id, quantity: 5 }] })
      .expect(409);
    expect(tooMany.body.code).toBe("NOT_ENOUGH_STOCK");
    await deskB.post(`/students/${s.id}/sales`, { lines: [{ itemId: it1.id, quantity: 1 }] }).expect(404);

    const inv = (
      await desk.post(`/students/${s.id}/sales`, { lines: [{ itemId: it1.id, quantity: 2 }] }).expect(201)
    ).body as {
      id: string;
      subtotal: string;
      lines: { kind: string }[];
    };
    expect(inv.subtotal).toBe("50.00");
    expect(inv.lines[0]!.kind).toBe("product");
    expect(await stockOf(desk, a!.id, it1.id)).toMatchObject({ onHand: 2, value: "20.00" });
    const [cogs] = await h.owner.$queryRaw<{ v: string }[]>`
      SELECT coalesce(sum(l.debit - l.credit), 0)::text AS v FROM journal_lines l JOIN accounts a ON a.id = l.account_id
      WHERE a.system_key = 'cogs' AND l.branch_id = ${a!.id}::uuid`;
    expect(Number(cogs!.v)).toBe(20);
    await ledgerBalanced();
  });

  it("keeps the catalogue organisation-wide and stock within the caller's branches", async () => {
    const [a, b] = await makeBranches(h, 2);
    const it1 = await item(a!.currency);
    const storeA = await loginAs(h, [{ role: "inventory_admin", branchId: a!.id }]);
    await storeA
      .post("/inventory/items", { sku: `X-${uniq()}`, name: "Belt", currency: a!.currency })
      .expect(403);
    await storeA.patch(`/inventory/items/${it1.id}`, { name: "Renamed" }, ifMatch(it1.version)).expect(403);
    await storeA.post("/inventory/suppliers", { name: `Sup ${uniq()}` }).expect(403);
    await storeA.get("/inventory/items").expect(200);

    await owner
      .post("/inventory/receipts", {
        branchId: b!.id,
        itemId: it1.id,
        quantity: 3,
        unitCost: "4.00",
        method: "cash",
      })
      .expect(201);
    await storeA
      .post("/inventory/receipts", {
        branchId: b!.id,
        itemId: it1.id,
        quantity: 1,
        unitCost: "4.00",
        method: "cash",
      })
      .expect(404);
    await storeA
      .post("/inventory/transfers", { fromBranchId: b!.id, toBranchId: a!.id, itemId: it1.id, quantity: 1 })
      .expect(404);
    await storeA.get(`/inventory/stock?branchId=${b!.id}`).expect(403);
    const visible = (await storeA.get("/inventory/stock").expect(200)).body.data as Stock[];
    expect(visible.every((r) => r.branchId === a!.id)).toBe(true);
    const moves = (await storeA.get("/inventory/movements").expect(200)).body.data as { branchId: string }[];
    expect(moves.every((m) => m.branchId === a!.id)).toBe(true);

    const coach = await loginAs(h, [{ role: "coach", branchId: a!.id }]);
    await coach.get("/inventory/stock").expect(403);
  });
});
