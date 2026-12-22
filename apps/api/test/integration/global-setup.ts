/**
 * Creates a fresh database for the run, applies migrations as the owner, gives redbelt_app a
 * test-only login, and seeds role templates. Requires a PostgreSQL 16 server:
 *   TEST_PG_ADMIN_URL (default postgresql://postgres@127.0.0.1:55433) — superuser/owner URL without db.
 * Start one locally with `pnpm db:dev:start`.
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import pg from "pg";
import type { TestProject } from "vitest/node";

const apiDir = fileURLToPath(new URL("../..", import.meta.url));

export default async function setup(project: TestProject) {
  const admin = (process.env.TEST_PG_ADMIN_URL ?? "postgresql://postgres@127.0.0.1:55433").replace(/\/$/, "");
  const db = `rb_test_${Date.now()}_${randomBytes(3).toString("hex")}`;
  const appPassword = randomBytes(18).toString("base64url");

  const root = new pg.Client({ connectionString: `${admin}/postgres` });
  await root.connect();
  await root.query(`CREATE DATABASE ${db}`);
  await root.end();

  const ownerUrl = `${admin}/${db}`;
  execFileSync("npx", ["prisma", "migrate", "deploy"], {
    cwd: apiDir,
    env: { ...process.env, MIGRATION_DATABASE_URL: ownerUrl },
    stdio: "pipe",
  });

  const owner = new pg.Client({ connectionString: ownerUrl });
  await owner.connect();
  await owner.query(`ALTER ROLE redbelt_app LOGIN PASSWORD '${appPassword}'`);
  await owner.end();

  const u = new URL(ownerUrl);
  u.username = "redbelt_app";
  u.password = appPassword;
  project.provide("ownerUrl", ownerUrl);
  project.provide("appUrl", u.toString());

  return async () => {
    if (process.env.KEEP_TEST_DB === "true") return;
    const c = new pg.Client({ connectionString: `${admin}/postgres` });
    await c.connect();
    await c.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
    await c.end();
  };
}

declare module "vitest" {
  export interface ProvidedContext {
    ownerUrl: string;
    appUrl: string;
  }
}
