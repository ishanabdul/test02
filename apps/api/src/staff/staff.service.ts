import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { type AccessContext, type BranchSet } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { assertBranchActive } from "../branches/branches.service.js";
import { Problems } from "../common/problem.js";
import { IsoDate, Reason, Uuid, dateOnly, toDate } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import type { Employee, EmployeeBranchAssignment, Prisma } from "../generated/prisma/client.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const AssignmentBody = z.strictObject({
  branchId: Uuid,
  position: z.string().trim().min(2).max(80),
  isManager: z.boolean().default(false),
  startDate: IsoDate,
});

export const CreateEmployeeBody = z.strictObject({
  employeeNo: z.string().trim().min(1).max(32),
  fullName: z.string().trim().min(2).max(160),
  email: z
    .email()
    .max(254)
    .nullish()
    .transform((v) => v?.toLowerCase() ?? null),
  phone: optionalText(32),
  joinedOn: IsoDate.nullish().transform((v) => v ?? null),
  initialAssignment: AssignmentBody.optional(),
});

export const UpdateEmployeeBody = z
  .strictObject({
    fullName: z.string().trim().min(2).max(160).optional(),
    email: z
      .email()
      .max(254)
      .nullish()
      .transform((v) => (v === undefined ? undefined : (v?.toLowerCase() ?? null))),
    phone: optionalText(32).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const UpdateAssignmentBody = z
  .strictObject({
    position: z.string().trim().min(2).max(80).optional(),
    isManager: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");

export const EndAssignmentBody = z.strictObject({ endDate: IsoDate, reason: Reason });

export function assignmentDto(a: EmployeeBranchAssignment) {
  return {
    id: a.id,
    employeeId: a.employeeId,
    branchId: a.branchId,
    position: a.position,
    isManager: a.isManager,
    startDate: dateOnly(a.startDate),
    endDate: dateOnly(a.endDate),
    endReason: a.endReason,
    isCurrent: a.endDate === null,
    version: a.version,
  };
}

export function employeeDto(e: Employee, assignments: EmployeeBranchAssignment[] = []) {
  return {
    id: e.id,
    employeeNo: e.employeeNo,
    fullName: e.fullName,
    email: e.email,
    phone: e.phone,
    status: e.status,
    joinedOn: dateOnly(e.joinedOn),
    leftOn: dateOnly(e.leftOn),
    version: e.version,
    assignments: assignments.map(assignmentDto),
  };
}

/** Employees visible for a branch set: org-wide → all; otherwise those with any (current or past)
 * assignment at one of those branches. */
function employeeScopeWhere(set: BranchSet): Prisma.EmployeeWhereInput {
  return set === "all" ? {} : { assignments: { some: { branchId: { in: [...set] } } } };
}

/** Same rule as the list/get queries: any current or past assignment within employee.read scope. */
function isVisible(access: AccessContext, assignments: { branchId: string }[]): boolean {
  const readable = access.branchesFor("employee.read");
  return readable === "all" || assignments.some((a) => readable.has(a.branchId));
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listEmployees(
    access: AccessContext,
    q: { branchId?: string[]; status?: "active" | "inactive"; limit: number; cursor?: string },
  ) {
    const scope = access.resolveBranchFilter("employee.read", q.branchId);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.employee.findMany({
        where: { ...employeeScopeWhere(scope), ...(q.status ? { status: q.status } : {}) },
        include: {
          assignments: {
            where: scope === "all" ? {} : { branchId: { in: [...scope] } },
            orderBy: { startDate: "desc" },
          },
        },
        orderBy: { employeeNo: "asc" },
        take: q.limit + 1,
        ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
      });
      const page = rows.slice(0, q.limit);
      return {
        data: page.map((e) => employeeDto(e, e.assignments)),
        nextCursor: rows.length > q.limit ? (page.at(-1)?.id ?? null) : null,
      };
    });
  }

  async getEmployee(access: AccessContext, id: string) {
    const scope = access.branchesFor("employee.read");
    return this.prisma.scoped(access, async (tx) => {
      const e = await tx.employee.findFirst({
        where: { id, ...employeeScopeWhere(scope) },
        include: {
          assignments: {
            where: scope === "all" ? {} : { branchId: { in: [...scope] } },
            orderBy: { startDate: "desc" },
          },
        },
      });
      if (!e) throw Problems.notFound("Employee");
      return employeeDto(e, e.assignments);
    });
  }

  async createEmployee(access: AccessContext, body: z.infer<typeof CreateEmployeeBody>, meta: RequestMeta) {
    const first = body.initialAssignment;
    // Organisation-wide HR may create an unassigned employee; branch-scoped HR must place them
    // at a branch where they hold both employee.write and branch.staff.assign.
    if (!access.hasOrgWide("employee.write")) {
      if (!first)
        throw Problems.validation([
          { path: "initialAssignment", message: "Required for branch-scoped users" },
        ]);
      access.requireAt("employee.write", first.branchId);
    }
    if (first) access.requireAt("branch.staff.assign", first.branchId);

    return this.prisma.scoped(access, async (tx) => {
      const dup = await tx.employee.findUnique({
        where: { employeeNo: body.employeeNo },
        select: { id: true },
      });
      if (dup) throw Problems.conflict("EMPLOYEE_NO_TAKEN", "Employee number already in use");
      const e = await tx.employee.create({
        data: {
          employeeNo: body.employeeNo,
          fullName: body.fullName,
          email: body.email,
          phone: body.phone,
          joinedOn: body.joinedOn ? toDate(body.joinedOn) : null,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: first?.branchId ?? null,
        action: "employee.created",
        entity: "employee",
        entityId: e.id,
        after: employeeDto(e),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      const assignments = first ? [await this.insertAssignment(tx, access, e, first, meta)] : [];
      return employeeDto(e, assignments);
    });
  }

  async updateEmployee(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateEmployeeBody>,
    meta: RequestMeta,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      const current = await tx.employee.findUnique({ where: { id }, include: { assignments: true } });
      if (!current || !isVisible(access, current.assignments)) throw Problems.notFound("Employee");
      const writable =
        access.hasOrgWide("employee.write") ||
        current.assignments.some((a) => a.endDate === null && access.can("employee.write", a.branchId));
      if (!writable) throw Problems.forbidden();
      if (current.version !== version) throw Problems.stale();
      const updated = await tx.employee.updateMany({
        where: { id, version },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
      if (updated.count !== 1) throw Problems.stale();
      const after = await tx.employee.findUniqueOrThrow({ where: { id } });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        action: "employee.updated",
        entity: "employee",
        entityId: id,
        before: employeeDto(current),
        after: employeeDto(after),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return employeeDto(after);
    });
  }

  async addAssignment(
    access: AccessContext,
    employeeId: string,
    body: z.infer<typeof AssignmentBody>,
    meta: RequestMeta,
  ) {
    access.requireAt("branch.staff.assign", body.branchId);
    return this.prisma.scoped(access, async (tx) => {
      // Only employees the caller can already see (or org-wide HR) can be placed at a branch;
      // otherwise assigning would expose another branch's employee details (OD-026, proposed).
      const e = await tx.employee.findUnique({ where: { id: employeeId }, include: { assignments: true } });
      if (!e || !(access.hasOrgWide("employee.write") || isVisible(access, e.assignments)))
        throw Problems.notFound("Employee");
      return assignmentDto(await this.insertAssignment(tx, access, e, body, meta));
    });
  }

  private async insertAssignment(
    tx: Tx,
    access: AccessContext,
    e: Employee,
    body: z.infer<typeof AssignmentBody>,
    meta: RequestMeta,
  ): Promise<EmployeeBranchAssignment> {
    if (e.status !== "active") throw Problems.conflict("EMPLOYEE_INACTIVE", "Employee is inactive");
    await assertBranchActive(tx, body.branchId);
    const open = await tx.employeeBranchAssignment.findFirst({
      where: { employeeId: e.id, branchId: body.branchId, endDate: null },
      select: { id: true },
    });
    if (open)
      throw Problems.conflict(
        "ASSIGNMENT_EXISTS",
        "Employee already has a current assignment at this branch",
      );
    const a = await tx.employeeBranchAssignment.create({
      data: {
        employeeId: e.id,
        branchId: body.branchId,
        position: body.position,
        isManager: body.isManager,
        startDate: toDate(body.startDate),
        createdBy: access.userId,
        updatedBy: access.userId,
      },
    });
    await this.audit.record(tx, {
      actorUserId: access.userId,
      branchId: a.branchId,
      action: "staff.assigned",
      entity: "employee_branch_assignment",
      entityId: a.id,
      after: assignmentDto(a),
      ip: meta.ip,
      requestId: meta.requestId,
    });
    return a;
  }

  async updateAssignment(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateAssignmentBody>,
    meta: RequestMeta,
  ) {
    return this.mutateAssignment(access, id, version, meta, "staff.assignment.updated", async (tx, a) => {
      if (a.endDate) throw Problems.conflict("ASSIGNMENT_ENDED", "Ended assignments cannot be changed");
      return tx.employeeBranchAssignment.update({
        where: { id },
        data: { ...body, version: { increment: 1 }, updatedAt: new Date(), updatedBy: access.userId },
      });
    });
  }

  async endAssignment(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof EndAssignmentBody>,
    meta: RequestMeta,
  ) {
    return this.mutateAssignment(
      access,
      id,
      version,
      meta,
      "staff.assignment.ended",
      async (tx, a) => {
        if (a.endDate) throw Problems.conflict("ASSIGNMENT_ENDED", "Assignment already ended");
        const end = toDate(body.endDate);
        if (end < a.startDate)
          throw Problems.validation([{ path: "endDate", message: "Cannot be before the start date" }]);
        return tx.employeeBranchAssignment.update({
          where: { id },
          data: {
            endDate: end,
            endReason: body.reason,
            version: { increment: 1 },
            updatedAt: new Date(),
            updatedBy: access.userId,
          },
        });
      },
      body.reason,
    );
  }

  private async mutateAssignment(
    access: AccessContext,
    id: string,
    version: number,
    meta: RequestMeta,
    action: string,
    change: (tx: Tx, a: EmployeeBranchAssignment) => Promise<EmployeeBranchAssignment>,
    reason?: string,
  ) {
    return this.prisma.scoped(access, async (tx) => {
      // RLS hides assignments at branches outside the caller's scope → 404, not 403.
      const locked = await tx.$queryRaw<
        { id: string }[]
      >`SELECT id FROM employee_branch_assignments WHERE id = ${id}::uuid FOR UPDATE`;
      const a = locked[0] ? await tx.employeeBranchAssignment.findUnique({ where: { id } }) : null;
      if (!a || !(access.can("employee.read", a.branchId) || access.can("branch.staff.assign", a.branchId)))
        throw Problems.notFound("Assignment");
      access.requireAt("branch.staff.assign", a.branchId);
      if (a.version !== version) throw Problems.stale();
      const after = await change(tx, a);
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: a.branchId,
        action,
        entity: "employee_branch_assignment",
        entityId: id,
        before: assignmentDto(a),
        after: assignmentDto(after),
        reason,
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return assignmentDto(after);
    });
  }

  async branchStaff(access: AccessContext, branchId: string, includeEnded: boolean) {
    if (!access.can("employee.read", branchId)) {
      if (access.can("branch.read", branchId)) throw Problems.forbidden();
      throw Problems.notFound("Branch");
    }
    return this.prisma.scoped(access, async (tx) => {
      if (!(await tx.branch.findUnique({ where: { id: branchId }, select: { id: true } })))
        throw Problems.notFound("Branch");
      const rows = await tx.employeeBranchAssignment.findMany({
        where: { branchId, ...(includeEnded ? {} : { endDate: null }) },
        include: { employee: { select: { id: true, employeeNo: true, fullName: true, status: true } } },
        orderBy: [{ isManager: "desc" }, { startDate: "asc" }],
      });
      return rows.map((r) => ({ ...assignmentDto(r), employee: r.employee }));
    });
  }
}
