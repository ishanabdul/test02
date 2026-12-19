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
const upload = (c: Client, csv: string, fileName = "students.csv") =>
  h.http
    .post(`/api/v1/imports?kind=students&fileName=${encodeURIComponent(fileName)}`)
    .set("Cookie", c.cookie)
    .set("X-CSRF-Token", c.csrf)
    .set("Content-Type", "text/csv")
    .send(csv);

type Row = {
  rowNumber: number;
  status: string;
  messages: { level: string; field: string; text: string }[];
  studentId: string | null;
};
type Batch = {
  id: string;
  status: string;
  version: number;
  totalRows: number;
  validRows: number;
  errorRows: number;
  duplicateRows: number;
  createdCount: number | null;
};

describe("student import (MIG-001..006)", () => {
  it("checks every row, previews, creates only on approval, tags what it made, and can be undone", async () => {
    const [a, b] = await makeBranches(h, 2);
    const t = uniq();
    const phone = `05${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const csv = [
      "First Name,Last_Name,DOB,Gender,Branch,Guardian Name,Guardian Phone,Guardian WhatsApp,Relationship",
      `Aisha${t},Imp,21/04/2016,F,${a!.code},Mariam Imp,${phone},yes,Mother`,
      `Omar${t},Imp,2015-03-04,m,${b!.name.toLowerCase()},,,,`,
      `Zed${t},Imp,31/02/2015,x,NOPE,Dad,123,maybe,`,
      `aisha${t}, imp ,2016-04-21,female,${a!.code},,,,`,
      `,NoFirst,,,${a!.code},,,,`,
    ].join("\r\n");
    const batch = (await upload(owner, csv, "Red sheet.csv").expect(201)).body as Batch;
    expect(batch).toMatchObject({
      status: "validated",
      totalRows: 5,
      validRows: 2,
      errorRows: 2,
      duplicateRows: 1,
    });
    expect(await h.owner.student.count({ where: { lastName: "Imp", firstName: { contains: t } } })).toBe(0);

    const detail = (await owner.get(`/imports/${batch.id}`).expect(200)).body as { rows: Row[] };
    const row = (n: number) => detail.rows.find((r) => r.rowNumber === n)!;
    expect(row(2).status).toBe("valid");
    expect(row(2).messages.some((m) => m.level === "warning" && m.field === "date_of_birth")).toBe(false); // 21/04 cannot be month first
    expect(row(3).messages.some((m) => m.field === "guardian_name" && m.level === "warning")).toBe(true);
    expect(
      row(4)
        .messages.filter((m) => m.level === "error")
        .map((m) => m.field)
        .sort(),
    ).toEqual(["branch", "date_of_birth", "gender", "guardian_phone", "guardian_whatsapp"].sort());
    expect(row(5).status).toBe("duplicate");
    expect(row(5).messages.some((m) => /row 2/.test(m.text))).toBe(true);
    expect(row(6).messages[0]).toMatchObject({ level: "error", field: "first_name" });

    const rejects = await owner.get(`/imports/${batch.id}/rejects`).expect(200);
    expect(rejects.headers["content-type"]).toMatch(/text\/csv/);
    expect(rejects.text.split("\r\n")[0]).toMatch(/^row,result,problems,/);
    expect(rejects.text).toContain("No branch is called");

    const done = (await owner.post(`/imports/${batch.id}/commit`, {}, ifMatch(batch.version)).expect(200))
      .body as Batch;
    expect(done).toMatchObject({ status: "committed", createdCount: 2 });
    const made = await h.owner.student.findMany({
      where: { importBatchId: batch.id },
      include: { guardians: { include: { guardian: true } } },
    });
    expect(made).toHaveLength(2);
    const aisha = made.find((s) => s.firstName === `Aisha${t}`)!;
    expect(aisha.registeredBranchId).toBe(a!.id);
    expect(aisha.dateOfBirth?.toISOString().slice(0, 10)).toBe("2016-04-21");
    expect(aisha.guardians[0]!.guardian).toMatchObject({
      phone: `+971${phone.slice(1)}`,
      whatsappOptIn: true,
      importBatchId: batch.id,
    });
    expect(aisha.guardians[0]).toMatchObject({ isPrimary: true, isBilling: true, relationship: "Mother" });
    expect(made.find((s) => s.firstName === `Omar${t}`)!.registeredBranchId).toBe(b!.id);
    await owner.post(`/imports/${batch.id}/commit`, {}, ifMatch(done.version)).expect(409);

    // The same file again: everyone already exists.
    const again = (await upload(owner, csv).expect(201)).body as Batch;
    expect(again.validRows).toBe(0);
    expect(
      (await owner.post(`/imports/${again.id}/commit`, {}, ifMatch(again.version)).expect(422)).body.code,
    ).toBe("NOTHING_TO_IMPORT");
    await owner.post(`/imports/${again.id}/discard`, {}, ifMatch(again.version)).expect(200);

    const undone = (
      await owner
        .post(`/imports/${batch.id}/rollback`, { reason: "Wrong sheet" }, ifMatch(done.version))
        .expect(200)
    ).body as Batch;
    expect(undone.status).toBe("rolled_back");
    const after = await h.owner.student.findMany({ where: { importBatchId: batch.id } });
    expect(after.every((s) => s.status === "withdrawn")).toBe(true);
    expect(await h.owner.studentGuardian.count({ where: { studentId: aisha.id, endedAt: null } })).toBe(0);
    await expect(h.owner.importBatch.deleteMany({ where: { id: batch.id } })).rejects.toThrow();
  });

  it("treats siblings on one guardian phone with different birth dates as different children", async () => {
    const [a] = await makeBranches(h, 1);
    const t = uniq();
    const csv = [
      "first_name,last_name,date_of_birth,branch,guardian_name,guardian_phone",
      `Lina${t},Sib,2015-01-10,${a!.code},Huda Sib,050${t.replace(/\D/g, "1").slice(0, 3)}4321`,
      `Sami${t},Sib,2017-06-02,${a!.code},Huda Sib,050${t.replace(/\D/g, "1").slice(0, 3)}4321`,
    ].join("\n");
    const b = (await upload(owner, csv).expect(201)).body as Batch;
    expect(b).toMatchObject({ validRows: 2, duplicateRows: 0 });
  });

  it("refuses to undo an import once records depend on it", async () => {
    const [a] = await makeBranches(h, 1);
    const t = uniq();
    const batch = (await upload(owner, `first_name,last_name,branch\nKai${t},Dep,${a!.code}\n`).expect(201))
      .body as Batch;
    const done = (await owner.post(`/imports/${batch.id}/commit`, {}, ifMatch(batch.version)).expect(200))
      .body as Batch;
    const s = await h.owner.student.findFirstOrThrow({ where: { importBatchId: batch.id } });
    await owner
      .post(`/students/${s.id}/invoices`, { lines: [{ description: "Gi", unitPrice: "100.00" }] })
      .expect(201);
    const r = await owner
      .post(`/imports/${batch.id}/rollback`, { reason: "Oops" }, ifMatch(done.version))
      .expect(409);
    expect(r.body.code).toBe("HAS_DEPENDENTS");
    expect(r.body.title).toMatch(/1 invoices/);
  });

  it("rejects bad files whole, and is organisation-wide work only", async () => {
    const [a] = await makeBranches(h, 1);
    expect((await upload(owner, "first_name,last_name\nA,B\n").expect(422)).body.code).toBe(
      "MISSING_COLUMNS",
    );
    expect((await upload(owner, "first_name,last_name,branch\n").expect(422)).body.code).toBe("EMPTY_FILE");
    await h.http
      .post("/api/v1/imports?kind=students&fileName=x.csv")
      .set("Cookie", owner.cookie)
      .set("X-CSRF-Token", owner.csrf)
      .send({ csv: "x" })
      .expect(400);
    const tpl = await owner.get("/imports/template").expect(200);
    expect(tpl.text.split("\r\n")[0]).toMatch(/^first_name,last_name,date_of_birth/);

    const manager = await loginAs(h, [{ role: "owner", branchId: a!.id }]);
    await upload(manager, `first_name,last_name,branch\nA,B,${a!.code}\n`).expect(403);
    await manager.get("/imports").expect(403);
    const accountant = await loginAs(h, [{ role: "accountant", branchId: null }]);
    await accountant.get("/imports").expect(403);
  });
});
