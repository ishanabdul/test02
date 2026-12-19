import "reflect-metadata";
import { PATH_METADATA, METHOD_METADATA } from "@nestjs/common/constants.js";
import { describe, expect, it } from "vitest";
import { ALLOW_MUST_CHANGE, IS_PUBLIC, REQUIRED_PERMISSION } from "../../src/access/decorators.js";
import { AuditController } from "../../src/audit/audit.controller.js";
import { AuthController } from "../../src/auth/auth.controller.js";
import { BranchesController } from "../../src/branches/branches.controller.js";
import { CatalogueController } from "../../src/catalogue/catalogue.controller.js";
import { AttendanceController } from "../../src/attendance/attendance.controller.js";
import { ClassesController } from "../../src/classes/classes.controller.js";
import { EnrolmentsController } from "../../src/enrolments/enrolments.controller.js";
import { HealthController } from "../../src/health/health.controller.js";
import { OverviewController } from "../../src/overview/overview.controller.js";
import { StaffController } from "../../src/staff/staff.controller.js";
import { StudentsController } from "../../src/students/students.controller.js";
import { UsersController } from "../../src/users/users.controller.js";

const controllers = [
  AuthController,
  BranchesController,
  StaffController,
  UsersController,
  AuditController,
  HealthController,
  OverviewController,
  StudentsController,
  CatalogueController,
  ClassesController,
  EnrolmentsController,
  AttendanceController,
];

describe("every route declares its access rule", () => {
  const routes = controllers.flatMap((c) =>
    Object.getOwnPropertyNames(c.prototype)
      .filter((m) => m !== "constructor")
      .map((m) => ({ c, m, handler: (c.prototype as unknown as Record<string, unknown>)[m] as object }))
      .filter(({ handler }) => Reflect.getMetadata(METHOD_METADATA, handler) !== undefined),
  );

  it("found the routes", () => expect(routes.length).toBeGreaterThan(20));

  it.each(routes.map((r) => [`${r.c.name}.${r.m}`, r] as const))("%s", (_, r) => {
    const marks = [IS_PUBLIC, REQUIRED_PERMISSION, ALLOW_MUST_CHANGE].filter(
      (k) => Reflect.getMetadata(k, r.handler) !== undefined,
    );
    expect(
      marks.length,
      `${r.c.name}.${r.m} (${String(Reflect.getMetadata(PATH_METADATA, r.handler))})`,
    ).toBe(1);
  });

  it("only login and health are public", () => {
    const pub = routes
      .filter((r) => Reflect.getMetadata(IS_PUBLIC, r.handler))
      .map((r) => `${r.c.name}.${r.m}`);
    expect(pub.sort()).toEqual(["AuthController.login", "HealthController.health"]);
  });
});
