/**
 * Permission matrix (CLAUDE.md: every endpoint gets a cross-branch denial test).
 * For each route: no session → 401; a user with no roles → 403; and for branch-owned
 * resources, a user holding every branch-level permission at ANOTHER branch → 403/404.
 */
import { randomUUID } from "node:crypto";
import { METHOD_METADATA } from "@nestjs/common/constants.js";
import { AuditController } from "../../src/audit/audit.controller.js";
import { BranchesController } from "../../src/branches/branches.controller.js";
import { CatalogueController } from "../../src/catalogue/catalogue.controller.js";
import { AttendanceController } from "../../src/attendance/attendance.controller.js";
import { ClassesController } from "../../src/classes/classes.controller.js";
import { EnrolmentsController } from "../../src/enrolments/enrolments.controller.js";
import { FinanceController } from "../../src/finance/finance.controller.js";
import { MembershipsController } from "../../src/memberships/memberships.controller.js";
import { OverviewController } from "../../src/overview/overview.controller.js";
import { PayrollController } from "../../src/payroll/payroll.controller.js";
import { BookingsController } from "../../src/facilities/bookings.controller.js";
import { InventoryController } from "../../src/inventory/inventory.controller.js";
import { IntegrationsController } from "../../src/integrations/integrations.controller.js";
import { IS_PUBLIC } from "../../src/access/decorators.js";
import { ImportsController } from "../../src/imports/imports.controller.js";
import { StaffController } from "../../src/staff/staff.controller.js";
import { StudentsController } from "../../src/students/students.controller.js";
import { UsersController } from "../../src/users/users.controller.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  type Client,
  type Harness,
  login,
  loginAs,
  makeBranches,
  makeEmployee,
  makeUser,
  startHarness,
} from "./harness.js";

let h: Harness;
let nobody: Client;
let elsewhere: Client; // owner role (all branch-level permissions) at branch X only
const ids: Record<string, string> = {};

beforeAll(async () => {
  h = await startHarness();
  const [target, other] = await makeBranches(h, 2);
  ids.branch = target!.id;
  const emp = await makeEmployee(h);
  ids.employee = emp.id;
  const a = await h.owner.employeeBranchAssignment.create({
    data: { employeeId: emp.id, branchId: target!.id, position: "Coach", startDate: new Date("2026-01-01") },
  });
  ids.assignment = a.id;
  const u = await makeUser(h, [{ role: "receptionist", branchId: target!.id }]);
  ids.user = u.id;
  ids.roleAssignment = (await h.owner.roleAssignment.findFirstOrThrow({ where: { userId: u.id } })).id;
  ids.role = (await h.owner.role.findUniqueOrThrow({ where: { key: "coach" } })).id;
  const student = await h.owner.student.create({
    data: { registeredBranchId: target!.id, firstName: "Matrix", lastName: "Student" },
  });
  ids.student = student.id;
  const guardian = await h.owner.guardian.create({
    data: { fullName: "Matrix Guardian", phone: "+971500000001", createdBranchId: target!.id },
  });
  ids.guardian = guardian.id;
  ids.guardianLink = (
    await h.owner.studentGuardian.create({
      data: { studentId: student.id, guardianId: guardian.id, relationship: "Mother" },
    })
  ).id;
  ids.contact = (
    await h.owner.emergencyContact.create({
      data: { studentId: student.id, name: "Matrix Contact", relationship: "Aunt", phone: "+971500000002" },
    })
  ).id;
  const activity = await h.owner.activity.create({
    data: { name: `Matrix Art ${randomUUID().slice(0, 8)}` },
  });
  ids.activity = activity.id;
  ids.level = (
    await h.owner.level.create({ data: { activityId: activity.id, name: "White", sortOrder: 1 } })
  ).id;
  ids.ageGroup = (
    await h.owner.ageGroup.create({ data: { name: `Matrix Age ${randomUUID().slice(0, 8)}` } })
  ).id;
  ids.programme = (
    await h.owner.programme.create({
      data: { branchId: target!.id, activityId: activity.id, name: "Matrix Programme" },
    })
  ).id;
  ids.rank = (
    await h.owner.studentRank.create({
      data: {
        studentId: student.id,
        activityId: activity.id,
        levelId: ids.level,
        awardedOn: new Date("2026-06-01"),
        branchId: target!.id,
      },
    })
  ).id;
  ids.facility = (await h.owner.facility.create({ data: { branchId: target!.id, name: "Matrix Mat" } })).id;
  ids.class = (
    await h.owner.class.create({
      data: { branchId: target!.id, programmeId: ids.programme, name: "Matrix Class", capacity: 10 },
    })
  ).id;
  ids.schedule = (
    await h.owner.classSchedule.create({
      data: {
        classId: ids.class,
        branchId: target!.id,
        weekday: 1,
        startTime: new Date("1970-01-01T17:00:00Z"),
        endTime: new Date("1970-01-01T18:00:00Z"),
        validFrom: new Date("2030-01-07"),
      },
    })
  ).id;
  ids.session = (
    await h.owner.classSession.create({
      data: {
        classId: ids.class,
        branchId: target!.id,
        localDate: new Date("2030-01-07"),
        startsAt: new Date("2030-01-07T13:00:00Z"),
        endsAt: new Date("2030-01-07T14:00:00Z"),
      },
    })
  ).id;
  const enrolment = await h.owner.enrolment.create({
    data: {
      branchId: target!.id,
      studentId: student.id,
      programmeId: ids.programme,
      startDate: new Date("2026-01-01"),
    },
  });
  ids.enrolment = enrolment.id;
  ids.member = (
    await h.owner.classMember.create({
      data: {
        branchId: target!.id,
        classId: ids.class,
        enrolmentId: enrolment.id,
        studentId: student.id,
        joinedOn: new Date("2026-01-01"),
      },
    })
  ).id;
  const student2 = await h.owner.student.create({
    data: { registeredBranchId: target!.id, firstName: "Matrix", lastName: "Waiting" },
  });
  const enrolment2 = await h.owner.enrolment.create({
    data: {
      branchId: target!.id,
      studentId: student2.id,
      programmeId: ids.programme,
      startDate: new Date("2026-01-01"),
    },
  });
  ids.enrolment2 = enrolment2.id;
  ids.waitlist = (
    await h.owner.waitlistEntry.create({
      data: { branchId: target!.id, classId: ids.class, enrolmentId: enrolment2.id, studentId: student2.id },
    })
  ).id;
  ids.attendance = (
    await h.owner.attendance.create({
      data: { branchId: target!.id, sessionId: ids.session, studentId: student.id, status: "present" },
    })
  ).id;
  ids.review = (
    await h.owner.attendanceSyncItem.create({
      data: {
        clientUuid: randomUUID(),
        branchId: target!.id,
        sessionId: ids.session,
        studentId: student.id,
        status: "late",
        deviceId: "matrix",
        recordedAtDevice: new Date(),
        userId: u.id,
        result: "needs_review",
        reasonCode: "CHANGED_ELSEWHERE",
      },
    })
  ).id;
  const plan = await h.owner.membershipPlan.create({
    data: { branchId: target!.id, name: "Matrix plan", durationMonths: 1, price: "100", currency: "AED" },
  });
  ids.plan = plan.id;
  ids.membership = (
    await h.owner.membership.create({
      data: {
        branchId: target!.id,
        studentId: student.id,
        enrolmentId: enrolment.id,
        planId: plan.id,
        planName: plan.name,
        durationMonths: 1,
        price: "100",
        registrationFee: "0",
        currency: "AED",
        startDate: new Date("2026-01-01"),
        endDate: new Date("2026-01-31"),
      },
    })
  ).id;
  // Finance documents (inserted directly: the matrix only checks who may reach them).
  ids.invoice = (
    await h.owner.invoice.create({
      data: {
        branchId: target!.id,
        number: `INV-MTX-${randomUUID().slice(0, 8)}`,
        studentId: student.id,
        issueDate: new Date("2026-01-01"),
        dueDate: new Date("2026-01-08"),
        currency: "AED",
        // Zero, so this unposted fixture never shows as money owed in other files' ledger checks.
        subtotal: "0",
        total: "0",
      },
    })
  ).id;
  ids.payment = (
    await h.owner.payment.create({
      data: {
        branchId: target!.id,
        receiptNo: `RCT-MTX-${randomUUID().slice(0, 8)}`,
        studentId: student.id,
        receivedOn: new Date("2026-01-02"),
        amount: "50",
        currency: "AED",
        method: "cash",
        idempotencyKey: randomUUID(),
      },
    })
  ).id;
  ids.refund = (
    await h.owner.refund.create({
      data: {
        branchId: target!.id,
        refundNo: `RFD-MTX-${randomUUID().slice(0, 8)}`,
        paymentId: ids.payment,
        studentId: student.id,
        amount: "10",
        currency: "AED",
        method: "cash",
        reason: "matrix",
        requestedBy: u.id,
      },
    })
  ).id;
  const rent = await h.owner.account.findFirstOrThrow({ where: { code: "5000" } });
  ids.account = rent.id;
  ids.expense = (
    await h.owner.expense.create({
      data: {
        branchId: target!.id,
        expenseNo: `EXP-MTX-${randomUUID().slice(0, 8)}`,
        spentOn: new Date("2026-01-03"),
        accountId: rent.id,
        amount: "20",
        currency: "AED",
        method: "cash",
        description: "matrix",
      },
    })
  ).id;
  ids.period = (
    await h.owner.accountingPeriod.upsert({
      where: { startsOn: new Date("2024-01-01") },
      create: { startsOn: new Date("2024-01-01"), endsOn: new Date("2024-01-31") },
      update: {},
    })
  ).id;
  // Payroll fixtures.
  ids.compensation = (
    await h.owner.compensation.create({
      data: {
        employeeId: emp.id,
        kind: "monthly",
        amount: "1000",
        currency: "AED",
        startsOn: new Date("2026-01-01"),
      },
    })
  ).id;
  ids.leave = (
    await h.owner.leaveRequest.create({
      data: {
        branchId: target!.id,
        employeeId: emp.id,
        kind: "annual",
        startsOn: new Date("2026-02-02"),
        endsOn: new Date("2026-02-02"),
        days: 1,
      },
    })
  ).id;
  const run = await h.owner.payrollRun.create({ data: { month: new Date("2020-01-01"), currency: "OMR" } });
  ids.run = run.id;
  ids.payLine = (
    await h.owner.payrollLine.create({
      data: {
        runId: run.id,
        branchId: target!.id,
        employeeId: emp.id,
        kind: "allowance",
        description: "matrix",
        rate: "1",
        amount: "1",
      },
    })
  ).id;
  // Facilities and inventory fixtures.
  ids.booking = (
    await h.owner.facilityBooking.create({
      data: {
        branchId: target!.id,
        facilityId: ids.facility!,
        startsAt: new Date("2031-05-01T10:00:00Z"),
        endsAt: new Date("2031-05-01T11:00:00Z"),
        kind: "internal",
        title: "Matrix booking",
        price: "0",
        currency: target!.currency,
      },
    })
  ).id;
  ids.item = (
    await h.owner.inventoryItem.create({
      data: { sku: `MX-${randomUUID().slice(0, 8)}`, name: "Matrix gi", currency: target!.currency },
    })
  ).id;
  ids.supplier = (
    await h.owner.supplier.create({ data: { name: `Matrix supplier ${randomUUID().slice(0, 8)}` } })
  ).id;
  ids.stockMove = (
    await h.owner.stockMovement.create({
      data: {
        branchId: target!.id,
        itemId: ids.item,
        kind: "receipt",
        quantity: 5,
        unitCost: "1",
        value: "5",
        currency: target!.currency,
        movedOn: new Date("2026-01-01"),
      },
    })
  ).id;
  ids.otherBranch = other!.id;
  ids.intent = (
    await h.owner.paymentIntent.create({
      data: {
        branchId: target!.id,
        studentId: student.id,
        invoiceId: ids.invoice,
        amount: "100",
        currency: "AED",
        provider: "sandbox",
        providerRef: `sbx_matrix_${randomUUID().slice(0, 8)}`,
      },
    })
  ).id;
  ids.importBatch = (
    await h.owner.importBatch.create({
      data: {
        kind: "students",
        fileName: "matrix.csv",
        totalRows: 0,
        validRows: 0,
        errorRows: 0,
        duplicateRows: 0,
        uploadedBy: u.id,
      },
    })
  ).id;
  nobody = await login(h, await makeUser(h, []));
  elsewhere = await loginAs(h, [{ role: "owner", branchId: other!.id }]);
});
afterAll(async () => {
  await h.close();
});

type Method = "get" | "post" | "patch" | "put";
interface Route {
  method: Method;
  path: () => string;
  body?: () => object;
  headers?: () => Record<string, string>;
  crossBranch: 403 | 404 | "n/a";
}

const ifMatch = { "If-Match": '"1"' };
const routes: Route[] = [
  { method: "get", path: () => "/branches", crossBranch: "n/a" },
  { method: "get", path: () => `/branches/${ids.branch}`, crossBranch: 404 },
  {
    method: "post",
    path: () => "/branches",
    body: () => ({ code: "MTX1", name: "Matrix" }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/branches/${ids.branch}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/branches/${ids.branch}/deactivate`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  { method: "post", path: () => `/branches/${ids.branch}/activate`, crossBranch: 403 },
  { method: "get", path: () => `/branches/${ids.branch}/staff`, crossBranch: 404 },
  { method: "get", path: () => "/employees", crossBranch: "n/a" },
  { method: "get", path: () => `/employees/${ids.employee}`, crossBranch: 404 },
  {
    method: "post",
    path: () => "/employees",
    body: () => ({
      employeeNo: "MTX",
      fullName: "Matrix Person",
      initialAssignment: { branchId: ids.branch, position: "Coach", startDate: "2026-12-01" },
    }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/employees/${ids.employee}`,
    body: () => ({ fullName: "Changed Name" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/employees/${ids.employee}/assignments`,
    body: () => ({ branchId: ids.branch, position: "Coach", startDate: "2026-12-01" }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/employee-assignments/${ids.assignment}`,
    body: () => ({ isManager: true }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/employee-assignments/${ids.assignment}/end`,
    body: () => ({ endDate: "2026-12-01", reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/users", crossBranch: 403 },
  { method: "get", path: () => `/users/${ids.user}`, crossBranch: 403 },
  {
    method: "post",
    path: () => "/users",
    body: () => ({ email: "matrix@example.test", fullName: "Matrix" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/users/${ids.user}/disable`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/users/${ids.user}/enable`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/users/${ids.user}/reset-password`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/users/${ids.user}/role-assignments`,
    body: () => ({ roleId: ids.role, branchId: ids.branch }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/role-assignments/${ids.roleAssignment}/revoke`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/roles", crossBranch: 403 },
  {
    method: "post",
    path: () => "/roles",
    body: () => ({ key: "matrix_role", name: "Matrix", permissions: [] }),
    crossBranch: 403,
  },
  { method: "patch", path: () => `/roles/${ids.role}`, body: () => ({ name: "x y" }), crossBranch: 403 },
  { method: "get", path: () => "/audit-log", crossBranch: "n/a" },
  { method: "get", path: () => "/overview", crossBranch: "n/a" },
  { method: "get", path: () => "/students", crossBranch: "n/a" },
  { method: "get", path: () => `/students/${ids.student}`, crossBranch: 404 },
  {
    method: "post",
    path: () => "/students",
    body: () => ({ registeredBranchId: ids.branch, firstName: "Cross", lastName: "Branch" }),
    crossBranch: 404,
  },
  { method: "patch", path: () => `/students/${ids.student}`, body: () => ({ notes: "x" }), crossBranch: 404 },
  {
    method: "post",
    path: () => `/students/${ids.student}/withdraw`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/students/${ids.student}/reactivate`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/students/${ids.student}/consent`,
    body: () => ({ guardianId: ids.guardian }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/students/${ids.student}/medical`, crossBranch: 404 },
  {
    method: "put",
    path: () => `/students/${ids.student}/medical`,
    body: () => ({ allergies: "x" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/students/${ids.student}/guardians`,
    body: () => ({ relationship: "Father", guardian: { fullName: "Cross G", phone: "+971500000003" } }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/guardian-links/${ids.guardianLink}`,
    body: () => ({ canPickup: true }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/guardian-links/${ids.guardianLink}/end`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/guardians?q=Matrix", crossBranch: "n/a" },
  {
    method: "patch",
    path: () => `/guardians/${ids.guardian}`,
    body: () => ({ fullName: "Changed" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/students/${ids.student}/emergency-contacts`,
    body: () => ({ name: "Cross C", relationship: "Uncle", phone: "+971500000004" }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/emergency-contacts/${ids.contact}`,
    body: () => ({ name: "Changed" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/emergency-contacts/${ids.contact}/remove`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  // Catalogue: organisation-wide, so a branch-only owner may read but not change it.
  { method: "get", path: () => "/activities", crossBranch: "n/a" },
  { method: "post", path: () => "/activities", body: () => ({ name: "Cross Art" }), crossBranch: 403 },
  {
    method: "patch",
    path: () => `/activities/${ids.activity}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/activities/${ids.activity}/levels`,
    body: () => ({ name: "Blue" }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/levels/${ids.level}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/age-groups", crossBranch: "n/a" },
  { method: "post", path: () => "/age-groups", body: () => ({ name: "Cross Age" }), crossBranch: 403 },
  {
    method: "patch",
    path: () => `/age-groups/${ids.ageGroup}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/programmes", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/programmes",
    body: () => ({ branchId: ids.branch, activityId: ids.activity, name: "Cross Programme" }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/programmes/${ids.programme}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/students/${ids.student}/ranks`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/students/${ids.student}/ranks`,
    body: () => ({ activityId: ids.activity, levelId: ids.level, awardedOn: "2026-12-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/student-ranks/${ids.rank}/void`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  // Facilities, classes and the timetable.
  { method: "get", path: () => "/facilities", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/facilities",
    body: () => ({ branchId: ids.branch, name: "Cross" }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/facilities/${ids.facility}`,
    body: () => ({ name: "Renamed" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/classes", crossBranch: "n/a" },
  { method: "get", path: () => `/classes/${ids.class}`, crossBranch: 404 },
  {
    method: "post",
    path: () => "/classes",
    body: () => ({ branchId: ids.branch, programmeId: ids.programme, name: "Cross", capacity: 5 }),
    crossBranch: 404,
  },
  { method: "patch", path: () => `/classes/${ids.class}`, body: () => ({ capacity: 9 }), crossBranch: 404 },
  {
    method: "post",
    path: () => `/classes/${ids.class}/close`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "post", path: () => `/classes/${ids.class}/reopen`, crossBranch: 404 },
  {
    method: "put",
    path: () => `/classes/${ids.class}/coaches`,
    body: () => ({ coaches: [] }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/classes/${ids.class}/schedules`,
    body: () => ({
      weekday: 2,
      startTime: "10:00",
      endTime: "11:00",
      validFrom: "2030-01-01",
      generateUntil: "2030-01-01",
    }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/class-schedules/${ids.schedule}/end`,
    body: () => ({ lastDate: "2030-02-01", reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/classes/${ids.class}/sessions/generate`,
    body: () => ({ until: "2030-01-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/classes/${ids.class}/sessions`,
    body: () => ({ date: "2030-03-01", startTime: "10:00", endTime: "11:00" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/sessions?from=2030-01-01&to=2030-01-31", crossBranch: "n/a" },
  {
    method: "post",
    path: () => `/sessions/${ids.session}/cancel`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/sessions/${ids.session}/reschedule`,
    body: () => ({ date: "2030-03-02", startTime: "10:00", endTime: "11:00", reason: "matrix" }),
    crossBranch: 404,
  },
  // Enrolments, class places, waiting list and attendance.
  { method: "get", path: () => `/students/${ids.student}/enrolments`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/students/${ids.student}/enrolments`,
    body: () => ({ programmeId: ids.programme, startDate: "2026-02-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/enrolments/${ids.enrolment}/end`,
    body: () => ({ endDate: "2026-12-01", reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/classes/${ids.class}/roster`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/classes/${ids.class}/members`,
    body: () => ({ enrolmentId: ids.enrolment2, joinedOn: "2026-02-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/class-members/${ids.member}/leave`,
    body: () => ({ leftOn: "2026-12-01", reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/classes/${ids.class}/waitlist`,
    body: () => ({ enrolmentId: ids.enrolment2 }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/waitlist-entries/${ids.waitlist}/place`,
    body: () => ({ joinedOn: "2026-02-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/waitlist-entries/${ids.waitlist}/remove`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/sessions/${ids.session}/register`, crossBranch: 404 },
  {
    method: "put",
    path: () => `/sessions/${ids.session}/attendance`,
    body: () => ({ marks: [{ studentId: ids.student, status: "late" }] }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/sessions/${ids.session}/makeups`,
    body: () => ({ studentId: ids.student, status: "present" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/attendance/${ids.attendance}/correct`,
    body: () => ({ status: "late", reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "get",
    path: () => `/students/${ids.student}/attendance?from=2026-01-01&to=2026-12-31`,
    crossBranch: 404,
  },
  { method: "get", path: () => "/attendance/offline-pack", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/attendance/sync",
    body: () => ({
      deviceId: "matrix",
      marks: [
        {
          clientUuid: randomUUID(),
          sessionId: ids.session,
          studentId: ids.student,
          status: "present",
          baseVersion: null,
          recordedAtDevice: new Date().toISOString(),
        },
      ],
    }),
    crossBranch: "n/a",
  },
  { method: "get", path: () => "/attendance/sync-reviews", crossBranch: "n/a" },
  {
    method: "post",
    path: () => `/attendance/sync-reviews/${ids.review}/resolve`,
    body: () => ({ action: "dismiss", reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/dashboard?branchId=${ids.branch}`, crossBranch: 403 },
  // Membership plans and memberships.
  { method: "get", path: () => "/membership-plans", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/membership-plans",
    body: () => ({
      branchId: ids.branch,
      name: "Matrix new",
      durationMonths: 1,
      price: "1.00",
      currency: "AED",
    }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/membership-plans/${ids.plan}`,
    body: () => ({ price: "2.00" }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/enrolments/${ids.enrolment}/membership-plans`, crossBranch: 404 },
  { method: "get", path: () => `/students/${ids.student}/memberships`, crossBranch: 404 },
  { method: "get", path: () => "/memberships", crossBranch: "n/a" },
  {
    method: "post",
    path: () => `/enrolments/${ids.enrolment}/memberships`,
    body: () => ({ planId: ids.plan, startDate: "2026-03-01" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/memberships/${ids.membership}/pause`,
    body: () => ({ from: "2026-01-10", reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/memberships/${ids.membership}/resume`,
    body: () => ({ on: "2026-01-20" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/memberships/${ids.membership}/cancel`,
    body: () => ({ lastDay: "2026-01-20", reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/memberships/${ids.membership}/renew`,
    body: () => ({}),
    crossBranch: 404,
  },
  // Finance (Phase 5).
  { method: "get", path: () => "/finance/settings", crossBranch: "n/a" },
  { method: "patch", path: () => "/finance/settings", body: () => ({ invoiceDueDays: 7 }), crossBranch: 403 },
  { method: "get", path: () => "/accounts", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/accounts",
    body: () => ({ code: "5999", name: "Matrix", type: "expense" }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/accounts/${ids.account}`,
    body: () => ({ name: "Rent" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/finance/periods", crossBranch: "n/a" },
  { method: "post", path: () => `/finance/periods/${ids.period}/close`, crossBranch: 403 },
  {
    method: "post",
    path: () => `/finance/periods/${ids.period}/reopen`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/invoices", crossBranch: "n/a" },
  { method: "get", path: () => `/invoices/${ids.invoice}`, crossBranch: 404 },
  { method: "post", path: () => `/memberships/${ids.membership}/invoice`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/students/${ids.student}/invoices`,
    body: () => ({ lines: [{ description: "Matrix", unitPrice: "1" }] }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/invoices/${ids.invoice}/void`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "post", path: () => `/invoices/${ids.invoice}/apply-credit`, crossBranch: 404 },
  { method: "get", path: () => "/payments", crossBranch: "n/a" },
  { method: "get", path: () => `/payments/${ids.payment}`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/students/${ids.student}/payments`,
    body: () => ({ amount: "1", method: "cash" }),
    headers: () => ({ "Idempotency-Key": randomUUID() }),
    crossBranch: 404,
  },
  { method: "get", path: () => `/students/${ids.student}/account`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/payments/${ids.payment}/refunds`,
    body: () => ({ amount: "1", method: "cash", reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/refunds", crossBranch: "n/a" },
  {
    method: "post",
    path: () => `/refunds/${ids.refund}/decide`,
    body: () => ({ approve: false }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/expenses", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/expenses",
    body: () => ({
      branchId: ids.branch,
      spentOn: "2026-01-05",
      accountId: ids.account,
      amount: "1",
      method: "cash",
      description: "matrix",
    }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/expenses/${ids.expense}/void`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/finance/summary?from=2026-01-01&to=2026-01-31", crossBranch: "n/a" },
  { method: "get", path: () => "/finance/trial-balance?asOf=2026-01-31", crossBranch: "n/a" },
  { method: "get", path: () => "/finance/receivables", crossBranch: "n/a" },
  // Payroll (organisation-wide: a branch-level holder is refused) and leave (by branch).
  { method: "get", path: () => `/employees/${ids.employee}/compensations`, crossBranch: 403 },
  {
    method: "post",
    path: () => `/employees/${ids.employee}/compensations`,
    body: () => ({ kind: "hourly", amount: "10", currency: "AED", startsOn: "2026-01-01" }),
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/compensations/${ids.compensation}/end`,
    body: () => ({ endsOn: "2026-12-31" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/leave", crossBranch: "n/a" },
  {
    method: "post",
    path: () => `/employees/${ids.employee}/leave`,
    body: () => ({ branchId: ids.branch, kind: "sick", startsOn: "2026-03-03", endsOn: "2026-03-03" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/leave/${ids.leave}/decide`,
    body: () => ({ approve: true }),
    headers: () => ifMatch,
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/leave/${ids.leave}/cancel`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  { method: "get", path: () => "/payroll-runs", crossBranch: 403 },
  {
    method: "post",
    path: () => "/payroll-runs",
    body: () => ({ month: "2020-02", currency: "OMR" }),
    crossBranch: 403,
  },
  { method: "get", path: () => `/payroll-runs/${ids.run}`, crossBranch: 403 },
  ...(["recalculate", "submit", "cancel", "approve", "finalise"] as const).map((a): Route => ({
    method: "post",
    path: () => `/payroll-runs/${ids.run}/${a}`,
    headers: () => ifMatch,
    crossBranch: 403,
  })),
  {
    method: "post",
    path: () => `/payroll-runs/${ids.run}/lines`,
    body: () => ({
      employeeId: ids.employee,
      branchId: ids.branch,
      kind: "allowance",
      description: "x",
      rate: "1",
    }),
    headers: () => ifMatch,
    crossBranch: 403,
  },
  { method: "post", path: () => `/payroll-lines/${ids.payLine}/remove`, crossBranch: 403 },
  {
    method: "post",
    path: () => `/payroll-runs/${ids.run}/return`,
    body: () => ({ reason: "matrix" }),
    headers: () => ifMatch,
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/payroll-runs/${ids.run}/pay`,
    body: () => ({ paidOn: "2020-02-01", method: "cash" }),
    headers: () => ifMatch,
    crossBranch: 403,
  },
  { method: "get", path: () => `/payroll-runs/${ids.run}/payslips/${ids.employee}`, crossBranch: 403 },
  // Facilities bookings
  {
    method: "get",
    path: () => `/bookings?branchId=${ids.branch}&from=2031-05-01&to=2031-05-01`,
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => "/bookings",
    body: () => ({
      facilityId: ids.facility,
      startsAt: "2031-05-02T10:00:00Z",
      endsAt: "2031-05-02T11:00:00Z",
      kind: "internal",
      title: "matrix",
    }),
    crossBranch: 404,
  },
  {
    method: "patch",
    path: () => `/bookings/${ids.booking}`,
    body: () => ({ title: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/bookings/${ids.booking}/cancel`,
    body: () => ({ reason: "matrix" }),
    crossBranch: 404,
  },
  // Inventory
  { method: "get", path: () => "/inventory/items", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/inventory/items",
    body: () => ({ sku: `MX-${randomUUID().slice(0, 8)}`, name: "matrix", currency: "AED" }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/inventory/items/${ids.item}`,
    body: () => ({ name: "matrix" }),
    crossBranch: 403,
  },
  { method: "get", path: () => "/inventory/suppliers", crossBranch: "n/a" },
  {
    method: "post",
    path: () => "/inventory/suppliers",
    body: () => ({ name: `matrix ${randomUUID().slice(0, 8)}` }),
    crossBranch: 403,
  },
  {
    method: "patch",
    path: () => `/inventory/suppliers/${ids.supplier}`,
    body: () => ({ name: "matrix" }),
    crossBranch: 403,
  },
  { method: "get", path: () => `/inventory/stock?branchId=${ids.branch}`, crossBranch: 403 },
  { method: "get", path: () => `/inventory/movements?branchId=${ids.branch}`, crossBranch: 403 },
  {
    method: "post",
    path: () => "/inventory/receipts",
    body: () => ({ branchId: ids.branch, itemId: ids.item, quantity: 1, unitCost: "1.00", method: "cash" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => "/inventory/adjustments",
    body: () => ({ branchId: ids.branch, itemId: ids.item, kind: "issue", quantity: 1, reason: "matrix" }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => "/inventory/transfers",
    body: () => ({ fromBranchId: ids.branch, toBranchId: ids.otherBranch, itemId: ids.item, quantity: 1 }),
    crossBranch: 404,
  },
  {
    method: "post",
    path: () => `/students/${ids.student}/sales`,
    body: () => ({ lines: [{ itemId: ids.item, quantity: 1 }] }),
    crossBranch: 404,
  },
  // Integrations (test adapters)
  { method: "get", path: () => `/messages?branchId=${ids.branch}`, crossBranch: 403 },
  {
    method: "post",
    path: () => `/students/${ids.student}/messages`,
    body: () => ({ template: "fee_reminder" }),
    crossBranch: 404,
  },
  { method: "post", path: () => `/sessions/${ids.session}/notify-cancellation`, crossBranch: 404 },
  { method: "get", path: () => `/invoices/${ids.invoice}/payment-links`, crossBranch: 404 },
  { method: "post", path: () => `/invoices/${ids.invoice}/payment-links`, crossBranch: 404 },
  { method: "get", path: () => `/payment-links/${ids.intent}`, crossBranch: 404 },
  {
    method: "post",
    path: () => `/payment-links/${ids.intent}/simulate`,
    body: () => ({ outcome: "failed" }),
    crossBranch: 404,
  },
  {
    method: "get",
    path: () => `/finance/journals/export?from=2026-01-01&to=2026-01-31&branchId=${ids.branch}`,
    crossBranch: 403,
  },
  // Imports (organisation-wide only)
  { method: "get", path: () => "/imports", crossBranch: 403 },
  { method: "get", path: () => "/imports/template", crossBranch: 403 },
  { method: "post", path: () => "/imports?kind=students&fileName=m.csv", crossBranch: 403 },
  { method: "get", path: () => `/imports/${ids.importBatch}`, crossBranch: 403 },
  { method: "get", path: () => `/imports/${ids.importBatch}/rejects`, crossBranch: 403 },
  {
    method: "post",
    path: () => `/imports/${ids.importBatch}/commit`,
    headers: () => ifMatch,
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/imports/${ids.importBatch}/discard`,
    headers: () => ifMatch,
    crossBranch: 403,
  },
  {
    method: "post",
    path: () => `/imports/${ids.importBatch}/rollback`,
    body: () => ({ reason: "matrix" }),
    headers: () => ifMatch,
    crossBranch: 403,
  },
];

const call = (c: Client, r: Route) =>
  r.method === "get"
    ? c.get(r.path())
    : c[r.method](r.path(), r.body?.() ?? {}, {
        ...(r.method === "patch" ||
        r.method === "put" ||
        r
          .path()
          .match(
            /(deactivate|activate|end|withdraw|reactivate|consent|remove|close|reopen|cancel|reschedule|leave|correct|pause|resume|renew|void)$/,
          )
          ? ifMatch
          : {}),
        ...(r.headers?.() ?? {}),
      });

describe("permission matrix", () => {
  it.each(
    routes.map(
      (r) => [`${r.method.toUpperCase()} ${r.path.toString().replace(/^\(\) => /, "")}`, r] as const,
    ),
  )("%s", async (_, r) => {
    const anon =
      r.method === "get"
        ? await h.http.get(`/api/v1${r.path()}`)
        : await h.http[r.method](`/api/v1${r.path()}`).send(r.body?.() ?? {});
    expect(anon.status, "no session").toBe(401);
    expect((await call(nobody, r)).status, "no roles").toBe(403);
    if (r.crossBranch !== "n/a")
      expect((await call(elsewhere, r)).status, "other branch").toBe(r.crossBranch);
  });

  it("list endpoints return nothing from other branches", async () => {
    const branches = await elsewhere.get("/branches").expect(200);
    expect(branches.body.data.map((b: { id: string }) => b.id)).not.toContain(ids.branch);
    const employees = await elsewhere.get("/employees").expect(200);
    expect(employees.body.data.map((e: { id: string }) => e.id)).not.toContain(ids.employee);
    const audit = await elsewhere.get("/audit-log?limit=200").expect(200);
    expect(
      audit.body.data.filter((e: { branchId: string | null }) => e.branchId === ids.branch),
    ).toHaveLength(0);
    const students = await elsewhere.get("/students?status=all&limit=200").expect(200);
    expect(students.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.student);
    const guardians = await elsewhere.get("/guardians?q=Matrix").expect(200);
    expect(guardians.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.guardian);
    const programmes = await elsewhere.get("/programmes?status=all").expect(200);
    expect(programmes.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.programme);
    const classes = await elsewhere.get("/classes?status=all").expect(200);
    expect(classes.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.class);
    const sessions = await elsewhere.get("/sessions?from=2030-01-01&to=2030-01-31").expect(200);
    expect(sessions.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.session);
    const facilities = await elsewhere.get("/facilities?status=all").expect(200);
    expect(facilities.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.facility);
    const memberships = await elsewhere.get("/memberships").expect(200);
    expect(memberships.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.membership);
    const plans = await elsewhere.get("/membership-plans?status=all").expect(200);
    expect(plans.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.plan);
    const pack = await elsewhere.get("/attendance/offline-pack").expect(200);
    expect(pack.body.data.map((x: { sessionId: string }) => x.sessionId)).not.toContain(ids.session);
    const reviews = await elsewhere.get("/attendance/sync-reviews").expect(200);
    expect(reviews.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.review);
    const synced = await elsewhere
      .post("/attendance/sync", {
        deviceId: "matrix",
        marks: [
          {
            clientUuid: randomUUID(),
            sessionId: ids.session,
            studentId: ids.student,
            status: "absent",
            baseVersion: null,
            recordedAtDevice: new Date().toISOString(),
          },
        ],
      })
      .expect(200);
    expect(synced.body.results[0]).toMatchObject({ result: "rejected", reasonCode: "NOT_FOUND" });
    for (const [path, id] of [
      ["/invoices", ids.invoice],
      ["/payments", ids.payment],
      ["/refunds", ids.refund],
      ["/expenses", ids.expense],
    ] as const) {
      const list = await elsewhere.get(path).expect(200);
      expect(
        list.body.data.map((x: { id: string }) => x.id),
        path,
      ).not.toContain(id);
    }
    const bookings = await elsewhere.get("/bookings?from=2031-05-01&to=2031-05-01&status=all").expect(200);
    expect(bookings.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.booking);
    const stock = await elsewhere.get("/inventory/stock").expect(200);
    expect(stock.body.data.map((x: { branchId: string }) => x.branchId)).not.toContain(ids.branch);
    const moves = await elsewhere.get("/inventory/movements").expect(200);
    expect(moves.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.stockMove);
    const msgs = await elsewhere.get("/messages").expect(200);
    expect(msgs.body.data.map((x: { branchId: string }) => x.branchId)).not.toContain(ids.branch);
    const leave = await elsewhere.get("/leave").expect(200);
    expect(leave.body.data.map((x: { id: string }) => x.id)).not.toContain(ids.leave);
    const aging = await elsewhere.get("/finance/receivables").expect(200);
    expect(aging.body.data.map((x: { invoiceId: string }) => x.invoiceId)).not.toContain(ids.invoice);
    const dash = await elsewhere.get("/dashboard").expect(200);
    expect(dash.body.memberships.endingSoon).toEqual([]);
    expect(dash.body.students.active).toBe(0);
    const overview = await elsewhere.get("/overview").expect(200);
    expect(overview.body.activeBranches.map((b: { id: string }) => b.id)).not.toContain(ids.branch);
  });

  it("unknown ids are 404, not 500", async () => {
    const owner = await loginAs(h, [{ role: "owner", branchId: null }]);
    for (const p of [`/branches/${randomUUID()}`, `/employees/${randomUUID()}`, `/users/${randomUUID()}`]) {
      expect((await owner.get(p)).status).toBe(404);
    }
  });

  it("matrix covers every non-auth route the app exposes", () => {
    const count = [
      BranchesController,
      StaffController,
      UsersController,
      AuditController,
      OverviewController,
      StudentsController,
      CatalogueController,
      ClassesController,
      EnrolmentsController,
      AttendanceController,
      MembershipsController,
      FinanceController,
      PayrollController,
      BookingsController,
      InventoryController,
      IntegrationsController,
      ImportsController,
    ]
      .flatMap((c) =>
        Object.getOwnPropertyNames(c.prototype).map(
          (m) => (c.prototype as unknown as Record<string, object>)[m],
        ),
      )
      .filter(
        (fn) =>
          typeof fn === "function" &&
          Reflect.getMetadata(METHOD_METADATA, fn) !== undefined &&
          // Public routes (the payment webhook) have no session to check; see integrations.int.
          Reflect.getMetadata(IS_PUBLIC, fn) !== true,
      ).length;
    expect(routes, "add the new route to the matrix").toHaveLength(count);
  });
});
