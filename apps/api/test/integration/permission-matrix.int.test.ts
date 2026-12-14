/**
 * Permission matrix (CLAUDE.md: every endpoint gets a cross-branch denial test).
 * For each route: no session → 401; a user with no roles → 403; and for branch-owned
 * resources, a user holding every branch-level permission at ANOTHER branch → 403/404.
 */
import { randomUUID } from "node:crypto";
import { METHOD_METADATA } from "@nestjs/common/constants.js";
import { AuditController } from "../../src/audit/audit.controller.js";
import { BranchesController } from "../../src/branches/branches.controller.js";
import { OverviewController } from "../../src/overview/overview.controller.js";
import { StaffController } from "../../src/staff/staff.controller.js";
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
  nobody = await login(h, await makeUser(h, []));
  elsewhere = await loginAs(h, [{ role: "owner", branchId: other!.id }]);
});
afterAll(async () => {
  await h.close();
});

type Method = "get" | "post" | "patch";
interface Route {
  method: Method;
  path: () => string;
  body?: () => object;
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
];

const call = (c: Client, r: Route) =>
  r.method === "get"
    ? c.get(r.path())
    : c[r.method](
        r.path(),
        r.body?.() ?? {},
        r.method === "patch" || r.path().match(/(deactivate|activate|end)$/) ? ifMatch : {},
      );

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
    const count = [BranchesController, StaffController, UsersController, AuditController, OverviewController]
      .flatMap((c) =>
        Object.getOwnPropertyNames(c.prototype).map(
          (m) => (c.prototype as unknown as Record<string, object>)[m],
        ),
      )
      .filter(
        (fn) => typeof fn === "function" && Reflect.getMetadata(METHOD_METADATA, fn) !== undefined,
      ).length;
    expect(routes, "add the new route to the matrix").toHaveLength(count);
  });
});
