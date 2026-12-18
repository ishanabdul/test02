import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { Reason, toDate } from "../common/schemas.js";
import { ENV, type Env } from "../config/env.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { ImportBatch, ImportRow } from "../generated/prisma/client.js";
import { csvCell } from "../integrations/accounting-export.service.js";
import { normalisePhone, parseCsv, parseDate } from "./csv.js";

export const UploadQuery = z.object({
  kind: z.literal("students"),
  fileName: z.string().trim().min(1).max(200),
});
export const CommitBody = z.strictObject({ includeDuplicates: z.boolean().default(false) });
export const RollbackBody = z.strictObject({ reason: Reason });

const MAX_ROWS = 5000;

/** Column → accepted header spellings (compared without case, spaces or underscores). */
const COLUMNS = {
  firstName: ["firstname", "first"],
  lastName: ["lastname", "surname", "familyname", "last"],
  dateOfBirth: ["dateofbirth", "dob", "birthdate"],
  gender: ["gender", "sex"],
  nationality: ["nationality"],
  branch: ["branch", "branchcode", "branchname"],
  phone: ["phone", "studentphone", "mobile"],
  email: ["email", "studentemail"],
  notes: ["notes", "note", "remarks"],
  guardianName: ["guardianname", "parentname", "guardian", "parent"],
  guardianPhone: ["guardianphone", "parentphone", "guardianmobile", "parentmobile"],
  guardianEmail: ["guardianemail", "parentemail"],
  relationship: ["guardianrelationship", "relationship", "relation"],
  whatsapp: ["guardianwhatsapp", "whatsappoptin", "whatsapp"],
} as const;
type Col = keyof typeof COLUMNS;
const REQUIRED: Col[] = ["firstName", "lastName", "branch"];
export const TEMPLATE_HEADER = [
  "first_name",
  "last_name",
  "date_of_birth",
  "gender",
  "nationality",
  "branch",
  "phone",
  "email",
  "guardian_name",
  "guardian_phone",
  "guardian_email",
  "guardian_relationship",
  "guardian_whatsapp",
  "notes",
];

type Message = { level: "error" | "warning"; field: string; text: string };
export type RowData = {
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: "female" | "male" | null;
  nationality: string | null;
  branchId: string;
  branchName: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  guardian: {
    name: string;
    phone: string;
    email: string | null;
    relationship: string;
    whatsappOptIn: boolean;
  } | null;
};

const key = (h: string) => h.toLowerCase().replace(/[\s_\-.]/g, "");
const EMAIL = z.email();
const nameKey = (f: string, l: string) => `${f} ${l}`.toLowerCase().replace(/\s+/g, " ").trim();

const batchDto = (b: ImportBatch) => ({
  id: b.id,
  kind: b.kind,
  fileName: b.fileName,
  status: b.status,
  totalRows: b.totalRows,
  validRows: b.validRows,
  errorRows: b.errorRows,
  duplicateRows: b.duplicateRows,
  createdCount: b.createdCount,
  uploadedBy: b.uploadedBy,
  committedBy: b.committedBy,
  committedAt: b.committedAt?.toISOString() ?? null,
  rolledBackAt: b.rolledBackAt?.toISOString() ?? null,
  rollbackReason: b.rollbackReason,
  createdAt: b.createdAt.toISOString(),
  version: b.version,
});
const rowDto = (r: ImportRow) => ({
  id: r.id,
  rowNumber: r.rowNumber,
  raw: r.raw as Record<string, string>,
  data: r.data as RowData | null,
  status: r.status,
  messages: r.messages as Message[],
  studentId: r.studentId,
  guardianReused: r.guardianReused,
});

/**
 * Spreadsheet import of students and their guardians (MIG-001..006). Organisation-wide work: one file
 * can hold several branches. Branches are matched against the configured ones and never created.
 */
@Injectable()
export class ImportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async template(access: AccessContext) {
    access.requireOrgWide("import.run");
    return this.prisma.scoped(access, async (tx) => {
      const b = await tx.branch.findFirst({ where: { isActive: true }, orderBy: { code: "asc" } });
      const example = [
        "Aisha",
        "Example",
        "2016-04-21",
        "female",
        "",
        b?.code ?? "BRANCH-CODE",
        "",
        "",
        "Mariam Example",
        "050 123 4567",
        "",
        "Mother",
        "yes",
        "Delete this example row",
      ];
      return [TEMPLATE_HEADER.join(","), example.map((c) => csvCell(c)).join(",")].join("\r\n") + "\r\n";
    });
  }

  async list(access: AccessContext) {
    this.requireAny(access);
    return this.prisma.scoped(access, async (tx) => ({
      data: (await tx.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 100 })).map(batchDto),
    }));
  }

  async get(access: AccessContext, id: string) {
    this.requireAny(access);
    return this.prisma.scoped(access, async (tx) => {
      const b = await tx.importBatch.findUnique({ where: { id } });
      if (!b) throw Problems.notFound("Import");
      const rows = await tx.importRow.findMany({ where: { batchId: id }, orderBy: { rowNumber: "asc" } });
      const created = await tx.$queryRaw<{ branch_id: string; name: string; n: number }[]>`
        SELECT s.registered_branch_id AS branch_id, br.name, count(*)::int AS n
        FROM students s JOIN branches br ON br.id = s.registered_branch_id
        WHERE s.import_batch_id = ${id}::uuid GROUP BY 1, 2 ORDER BY 2`;
      return {
        ...batchDto(b),
        fourEyes: this.env.isProduction,
        createdByBranch: created.map((c) => ({ branchId: c.branch_id, branchName: c.name, students: c.n })),
        rows: rows.map(rowDto),
      };
    });
  }

  /** Read and check the file; nothing is created until someone approves it (commit). */
  async upload(access: AccessContext, q: z.infer<typeof UploadQuery>, text: unknown, meta: RequestMeta) {
    access.requireOrgWide("import.run");
    if (typeof text !== "string" || !text.trim())
      throw Problems.validation([
        { path: "body", message: "Send the file as CSV text (Content-Type: text/csv)" },
      ]);
    const table = parseCsv(text);
    if (table.length < 2) throw Problems.business("EMPTY_FILE", "The file has a header row but no data rows");
    if (table.length - 1 > MAX_ROWS)
      throw Problems.business(
        "TOO_MANY_ROWS",
        `At most ${MAX_ROWS} rows per file; split it into smaller files`,
      );
    const header = table[0]!.map((h) => h.trim());
    const index = new Map<Col, number>();
    header.forEach((h, i) => {
      const col = (Object.keys(COLUMNS) as Col[]).find((c) =>
        (COLUMNS[c] as readonly string[]).includes(key(h)),
      );
      if (col && !index.has(col)) index.set(col, i);
    });
    const missing = REQUIRED.filter((c) => !index.has(c));
    if (missing.length)
      throw Problems.business(
        "MISSING_COLUMNS",
        `The file needs these columns: ${missing.map((c) => TEMPLATE_HEADER.find((t) => key(t).startsWith(key(c).slice(0, 5)))).join(", ")}. Download the template to see them all.`,
      );

    return this.prisma.scoped(access, async (tx) => {
      const branches = await tx.branch.findMany();
      const seen = new Map<string, number>();
      const prepared: {
        rowNumber: number;
        raw: Record<string, string>;
        data: RowData | null;
        status: string;
        messages: Message[];
      }[] = [];
      for (let r = 1; r < table.length; r++) {
        const cells = table[r]!;
        const get = (c: Col) => (index.has(c) ? (cells[index.get(c)!] ?? "").trim() : "");
        const raw = Object.fromEntries(
          header.map((h, i) => [h || `column_${i + 1}`, (cells[i] ?? "").trim()]),
        );
        const msgs: Message[] = [];
        const err = (field: string, text: string) => msgs.push({ level: "error", field, text });
        const warn = (field: string, text: string) => msgs.push({ level: "warning", field, text });

        const firstName = get("firstName");
        const lastName = get("lastName");
        if (!firstName || firstName.length > 80)
          err("first_name", "First name is missing or longer than 80 characters");
        if (!lastName || lastName.length > 80)
          err("last_name", "Last name is missing or longer than 80 characters");

        const bv = get("branch").toLowerCase();
        const branch = branches.find((b) => b.code.toLowerCase() === bv || b.name.toLowerCase() === bv);
        if (!bv) err("branch", "Branch is missing");
        else if (!branch)
          err(
            "branch",
            `No branch is called "${get("branch")}". Use a branch code or name exactly as set up`,
          );
        else if (!branch.isActive) err("branch", `${branch.name} is not active`);

        let dateOfBirth: string | null = null;
        if (get("dateOfBirth")) {
          const d = parseDate(get("dateOfBirth"));
          if (!d) err("date_of_birth", "Use a date such as 2016-04-21 or 21/04/2016");
          else if (d.date > new Date().toISOString().slice(0, 10))
            err("date_of_birth", "Date of birth is in the future");
          else {
            dateOfBirth = d.date;
            if (d.ambiguous) warn("date_of_birth", `Read as day/month: ${d.date}. Check it is not month/day`);
          }
        }
        const g = get("gender").toLowerCase();
        const gender =
          g === ""
            ? null
            : ["f", "female", "girl"].includes(g)
              ? "female"
              : ["m", "male", "boy"].includes(g)
                ? "male"
                : undefined;
        if (gender === undefined) err("gender", "Use female or male, or leave it blank");

        let phone: string | null = null;
        if (get("phone")) {
          phone = normalisePhone(get("phone"));
          if (!phone)
            err(
              "phone",
              "Phone number cannot be read; use a format such as 050 123 4567 or +971 50 123 4567",
            );
        }
        const email = get("email").toLowerCase() || null;
        if (email && !EMAIL.safeParse(email).success) err("email", "Email address is not valid");

        let guardian: RowData["guardian"] = null;
        const gName = get("guardianName");
        const gPhoneRaw = get("guardianPhone");
        const gEmail = get("guardianEmail").toLowerCase() || null;
        if (gName || gPhoneRaw || gEmail) {
          const gPhone = gPhoneRaw ? normalisePhone(gPhoneRaw) : null;
          if (!gName) err("guardian_name", "Guardian name is missing");
          if (!gPhoneRaw) err("guardian_phone", "Guardian phone is missing");
          else if (!gPhone)
            err("guardian_phone", "Guardian phone cannot be read; use a format such as 050 123 4567");
          if (gEmail && !EMAIL.safeParse(gEmail).success)
            err("guardian_email", "Guardian email is not valid");
          const w = get("whatsapp").toLowerCase();
          const whatsappOptIn = ["yes", "y", "true", "1"].includes(w);
          if (w && !whatsappOptIn && !["no", "n", "false", "0"].includes(w))
            err("guardian_whatsapp", "Use yes or no");
          if (gName && gPhone)
            guardian = {
              name: gName.slice(0, 120),
              phone: gPhone,
              email: gEmail,
              relationship: (get("relationship") || "Guardian").slice(0, 40),
              whatsappOptIn,
            };
        } else
          warn(
            "guardian_name",
            "No guardian given. Add one on the student's profile, with consent, after the import",
          );

        let status: "valid" | "error" | "duplicate" = msgs.some((m) => m.level === "error")
          ? "error"
          : "valid";
        if (status === "valid") {
          const keys = [
            dateOfBirth ? `${nameKey(firstName, lastName)}|${dateOfBirth}` : null,
            // Siblings share a guardian phone: with different birth dates they are different children.
            guardian ? `${lastName.toLowerCase()}|${guardian.phone}|${dateOfBirth ?? "?"}` : null,
          ].filter(Boolean) as string[];
          const earlier = keys.map((k) => seen.get(k)).find((n) => n !== undefined);
          if (earlier !== undefined) {
            status = "duplicate";
            warn("first_name", `Looks like the same student as row ${earlier}`);
          } else {
            keys.forEach((k) => seen.set(k, r + 1));
            const [d] = await tx.$queryRaw<{ total: number }[]>`
              SELECT student_duplicate_count(${firstName}, ${lastName}, ${dateOfBirth ? toDate(dateOfBirth) : null}::date, ${dateOfBirth ? null : (guardian?.phone ?? null)}) AS total`;
            if ((d?.total ?? 0) > 0) {
              status = "duplicate";
              warn(
                "first_name",
                "A student with this name and date of birth or guardian phone is already registered",
              );
            }
          }
        }
        const data: RowData | null =
          status === "error"
            ? null
            : {
                firstName,
                lastName,
                dateOfBirth,
                gender: gender ?? null,
                nationality: get("nationality").slice(0, 80) || null,
                branchId: branch!.id,
                branchName: branch!.name,
                phone,
                email,
                notes: get("notes").slice(0, 2000) || null,
                guardian,
              };
        prepared.push({ rowNumber: r + 1, raw, data, status, messages: msgs });
      }
      const count = (s: string) => prepared.filter((p) => p.status === s).length;
      const batch = await tx.importBatch.create({
        data: {
          kind: q.kind,
          fileName: q.fileName,
          totalRows: prepared.length,
          validRows: count("valid"),
          errorRows: count("error"),
          duplicateRows: count("duplicate"),
          uploadedBy: access.userId,
        },
      });
      await tx.importRow.createMany({
        data: prepared.map((p) => ({
          batchId: batch.id,
          rowNumber: p.rowNumber,
          raw: p.raw,
          data: p.data ?? undefined,
          status: p.status,
          messages: p.messages,
        })),
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "import.uploaded",
        entity: "import_batch",
        entityId: batch.id,
        after: batchDto(batch),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return batchDto(batch);
    });
  }

  /** The rows that will not be imported, with the reasons, as CSV to fix and upload again. */
  async rejects(access: AccessContext, id: string) {
    this.requireAny(access);
    return this.prisma.scoped(access, async (tx) => {
      const b = await tx.importBatch.findUnique({ where: { id } });
      if (!b) throw Problems.notFound("Import");
      const rows = await tx.importRow.findMany({
        where: { batchId: id, status: { in: ["error", "duplicate"] } },
        orderBy: { rowNumber: "asc" },
      });
      const cols = rows.length ? Object.keys(rows[0]!.raw as object) : TEMPLATE_HEADER;
      const lines = rows.map((r) => {
        const raw = r.raw as Record<string, string>;
        const why = (r.messages as Message[]).map((m) => `${m.field}: ${m.text}`).join("; ");
        return [String(r.rowNumber), r.status, why, ...cols.map((c) => raw[c] ?? "")]
          .map((c) => csvCell(c))
          .join(",");
      });
      return (
        [["row", "result", "problems", ...cols].map((c) => csvCell(c)).join(","), ...lines].join("\r\n") +
        "\r\n"
      );
    });
  }

  async discard(access: AccessContext, id: string, version: number, meta: RequestMeta) {
    access.requireOrgWide("import.run");
    return this.prisma.scoped(access, async (tx) => {
      const b = await this.batch(tx, id, version);
      if (b.status !== "validated")
        throw Problems.conflict("IMPORT_CLOSED", `This import is already ${b.status}`);
      const after = await tx.importBatch.update({
        where: { id },
        data: { status: "discarded", version: { increment: 1 }, updatedAt: new Date() },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "import.discarded",
        entity: "import_batch",
        entityId: id,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return batchDto(after);
    });
  }

  /** Create the checked rows, all in one transaction, each tagged with this import. */
  async commit(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof CommitBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("import.approve");
    return this.prisma.scoped(access, async (tx) => {
      const b = await this.batch(tx, id, version);
      if (b.status !== "validated")
        throw Problems.conflict("IMPORT_CLOSED", `This import is already ${b.status}`);
      if (this.env.isProduction && b.uploadedBy === access.userId)
        throw Problems.forbidden("Someone other than the person who uploaded the file must approve it");
      const rows = await tx.importRow.findMany({
        where: { batchId: id, status: { in: body.includeDuplicates ? ["valid", "duplicate"] : ["valid"] } },
        orderBy: { rowNumber: "asc" },
      });
      if (!rows.length) throw Problems.business("NOTHING_TO_IMPORT", "No rows are ready to import");
      const active = new Set(
        (await tx.branch.findMany({ where: { isActive: true }, select: { id: true } })).map((x) => x.id),
      );
      for (const r of rows) {
        const d = r.data as RowData;
        if (!active.has(d.branchId))
          throw Problems.conflict(
            "STALE_IMPORT",
            `Row ${r.rowNumber}: ${d.branchName} is no longer active. Upload the file again`,
          );
      }
      let created = 0;
      for (const r of rows) {
        const d = r.data as RowData;
        let guardianId: string | null = null;
        let reused = false;
        if (d.guardian) {
          const existing = await tx.guardian.findFirst({
            where: { phone: d.guardian.phone },
            orderBy: { createdAt: "asc" },
          });
          if (existing) {
            guardianId = existing.id;
            reused = true;
          } else {
            guardianId = (
              await tx.guardian.create({
                data: {
                  fullName: d.guardian.name,
                  phone: d.guardian.phone,
                  email: d.guardian.email,
                  whatsappOptIn: d.guardian.whatsappOptIn,
                  createdBranchId: d.branchId,
                  importBatchId: id,
                  createdBy: access.userId,
                },
              })
            ).id;
          }
        }
        const s = await tx.student.create({
          data: {
            firstName: d.firstName,
            lastName: d.lastName,
            dateOfBirth: d.dateOfBirth ? toDate(d.dateOfBirth) : null,
            gender: d.gender,
            nationality: d.nationality,
            phone: d.phone,
            email: d.email,
            notes: d.notes,
            registeredBranchId: d.branchId,
            importBatchId: id,
            createdBy: access.userId,
            updatedBy: access.userId,
          },
        });
        await tx.studentStatusHistory.create({
          data: {
            studentId: s.id,
            status: "active",
            reason: `Imported from ${b.fileName}`,
            by: access.userId,
          },
        });
        if (guardianId)
          await tx.studentGuardian.create({
            data: {
              studentId: s.id,
              guardianId,
              relationship: d.guardian!.relationship,
              isPrimary: true,
              isBilling: true,
              createdBy: access.userId,
            },
          });
        await tx.importRow.update({
          where: { id: r.id },
          data: { studentId: s.id, guardianId, guardianReused: reused },
        });
        created++;
      }
      const after = await tx.importBatch.update({
        where: { id },
        data: {
          status: "committed",
          committedBy: access.userId,
          committedAt: new Date(),
          createdCount: created,
          version: { increment: 1 },
          updatedAt: new Date(),
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "import.committed",
        entity: "import_batch",
        entityId: id,
        after: { created, includeDuplicates: body.includeDuplicates },
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return batchDto(after);
    });
  }

  /**
   * Undo an import while nothing has been built on it. Nothing is deleted: the imported students are
   * withdrawn with the reason and their guardian links are ended.
   */
  async rollback(access: AccessContext, id: string, version: number, reason: string, meta: RequestMeta) {
    access.requireOrgWide("import.approve");
    return this.prisma.scoped(access, async (tx) => {
      const b = await this.batch(tx, id, version);
      if (b.status !== "committed")
        throw Problems.conflict("NOT_COMMITTED", "Only an imported batch can be undone");
      const [dep] = await tx.$queryRaw<Record<string, number>[]>`
        WITH s AS (SELECT id FROM students WHERE import_batch_id = ${id}::uuid)
        SELECT
          (SELECT count(*) FROM enrolments WHERE student_id IN (SELECT id FROM s))::int AS enrolments,
          (SELECT count(*) FROM invoices WHERE student_id IN (SELECT id FROM s))::int AS invoices,
          (SELECT count(*) FROM payments WHERE student_id IN (SELECT id FROM s))::int AS payments,
          (SELECT count(*) FROM attendance WHERE student_id IN (SELECT id FROM s))::int AS attendance,
          (SELECT count(*) FROM student_ranks WHERE student_id IN (SELECT id FROM s))::int AS ranks,
          (SELECT count(*) FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
             WHERE g.import_batch_id = ${id}::uuid AND sg.student_id NOT IN (SELECT id FROM s))::int AS "other students' guardians"`;
      const blocking = Object.entries(dep ?? {}).filter(([, n]) => n > 0);
      if (blocking.length)
        throw Problems.conflict(
          "HAS_DEPENDENTS",
          `This import can no longer be undone because records were added since: ${blocking.map(([k, n]) => `${n} ${k}`).join(", ")}. Withdraw students one by one instead`,
        );
      const students = await tx.student.findMany({
        where: { importBatchId: id, status: "active" },
        select: { id: true },
      });
      const why = `Import undone: ${reason}`;
      for (const s of students) {
        await tx.student.update({
          where: { id: s.id },
          data: {
            status: "withdrawn",
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
        });
        await tx.studentStatusHistory.create({
          data: { studentId: s.id, status: "withdrawn", reason: why, by: access.userId },
        });
      }
      await tx.studentGuardian.updateMany({
        where: { endedAt: null, student: { importBatchId: id } },
        data: { endedAt: new Date(), endedBy: access.userId, endReason: why.slice(0, 200) },
      });
      const after = await tx.importBatch.update({
        where: { id },
        data: {
          status: "rolled_back",
          rolledBackBy: access.userId,
          rolledBackAt: new Date(),
          rollbackReason: reason,
          version: { increment: 1 },
          updatedAt: new Date(),
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: null,
        action: "import.rolled_back",
        entity: "import_batch",
        entityId: id,
        after: { withdrawn: students.length },
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return batchDto(after);
    });
  }

  private requireAny(access: AccessContext) {
    if (!access.hasOrgWide("import.run") && !access.hasOrgWide("import.approve")) throw Problems.forbidden();
  }

  private async batch(tx: Tx, id: string, version: number) {
    const b = await tx.importBatch.findUnique({ where: { id } });
    if (!b) throw Problems.notFound("Import");
    await lockVersion(tx, "import_batches", id, version, "Import");
    return b;
  }
}
