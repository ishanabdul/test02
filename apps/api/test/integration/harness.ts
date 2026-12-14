import { randomBytes, randomInt } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import request from "supertest";
import { inject } from "vitest";
import { createApp } from "../../src/app.factory.js";
import { hashPassword } from "../../src/auth/password.js";
import { loadEnv } from "../../src/config/env.js";
import { PrismaClient } from "../../src/generated/prisma/client.js";
import { seedRoles } from "../../src/seed/seed.js";

export const PASSWORD = "integration-test-passphrase";
let passwordHash: Promise<string> | undefined;

export interface Harness {
  app: INestApplication;
  http: ReturnType<typeof request>;
  /** Owner connection: bypasses RLS. Used only to arrange fixtures and inspect results. */
  owner: PrismaClient;
  close(): Promise<void>;
}

export async function startHarness(): Promise<Harness> {
  const env = loadEnv({
    NODE_ENV: "test",
    DATABASE_URL: inject("appUrl"),
    WEB_ORIGINS: "http://localhost:3000",
  });
  const app = await createApp(env, { throttle: false, logger: false });
  await app.init();
  const owner = new PrismaClient({ adapter: new PrismaPg({ connectionString: inject("ownerUrl") }) });
  await seedRoles(owner);
  return {
    app,
    http: request(app.getHttpServer()),
    owner,
    async close() {
      await owner.$disconnect();
      await app.close();
    },
  };
}

const tag = () => randomBytes(3).toString("hex").toUpperCase();

/** A random number of branches (2–6) so no test can depend on a particular count. */
export async function makeBranches(h: Harness, n = randomInt(2, 7)) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = tag();
    out.push(await h.owner.branch.create({ data: { code: `T${t}`, name: `Test Branch ${t}` } }));
  }
  return out;
}

export async function makeEmployee(h: Harness) {
  const t = tag();
  return h.owner.employee.create({ data: { employeeNo: `E${t}`, fullName: `Employee ${t}` } });
}

/** Create a user holding `roleKey` at the given branches (null = organisation-wide). */
export async function makeUser(
  h: Harness,
  grants: { role: string; branchId: string | null }[],
  opts: { mustChange?: boolean } = {},
) {
  passwordHash ??= hashPassword(PASSWORD);
  const email = `u${tag().toLowerCase()}${randomInt(1e6)}@example.test`;
  const user = await h.owner.user.create({
    data: {
      email,
      fullName: "Test User",
      passwordHash: await passwordHash,
      mustChangePassword: opts.mustChange ?? false,
    },
  });
  for (const g of grants) {
    const role = await h.owner.role.findUniqueOrThrow({ where: { key: g.role } });
    await h.owner.roleAssignment.create({ data: { userId: user.id, roleId: role.id, branchId: g.branchId } });
  }
  return { ...user, email };
}

export interface Client {
  userId: string;
  csrf: string;
  cookie: string;
  get(path: string): request.Test;
  post(path: string, body?: object, headers?: Record<string, string>): request.Test;
  patch(path: string, body?: object, headers?: Record<string, string>): request.Test;
  put(path: string, body?: object, headers?: Record<string, string>): request.Test;
}

export async function login(
  h: Harness,
  user: { id: string; email: string },
  password = PASSWORD,
): Promise<Client> {
  const res = await h.http.post("/api/v1/auth/login").send({ email: user.email, password });
  if (res.status !== 200) throw new Error(`login failed: ${res.status} ${JSON.stringify(res.body)}`);
  const setCookie = ([] as string[]).concat(res.headers["set-cookie"] ?? []);
  const cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  const csrf = res.body.csrfToken as string;
  const withAuth = (t: request.Test, headers: Record<string, string> = {}) => {
    let r = t.set("Cookie", cookie).set("X-CSRF-Token", csrf);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return r;
  };
  return {
    userId: user.id,
    csrf,
    cookie,
    get: (p) => withAuth(h.http.get(`/api/v1${p}`)),
    post: (p, body = {}, headers) => withAuth(h.http.post(`/api/v1${p}`), headers).send(body),
    patch: (p, body = {}, headers) => withAuth(h.http.patch(`/api/v1${p}`), headers).send(body),
    put: (p, body = {}, headers) => withAuth(h.http.put(`/api/v1${p}`), headers).send(body),
  };
}

export async function loginAs(h: Harness, grants: { role: string; branchId: string | null }[]) {
  const u = await makeUser(h, grants);
  return login(h, u);
}
