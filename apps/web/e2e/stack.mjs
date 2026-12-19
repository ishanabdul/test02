/**
 * E2E stack: recreates a throwaway local database, migrates it, seeds role templates, sample branches
 * and an owner, then runs the built API and web app until stopped. Used as Playwright's webServer.
 *
 * Local/CI only. Refuses any admin URL that is not on loopback, and only ever drops the database
 * named in E2E_DB (default rb_e2e, must start with "rb_e2e").
 *
 * Needs: E2E_ADMIN_DATABASE_URL (owner/superuser, e.g. postgresql://postgres@127.0.0.1:55433),
 * `pnpm build` already run for apps/api and apps/web.
 */
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = dirname(fileURLToPath(import.meta.url));
const apiDir = resolve(here, "../../api");
const webDir = resolve(here, "..");
const admin = process.env.E2E_ADMIN_DATABASE_URL ?? "postgresql://postgres@127.0.0.1:55433";
const db = process.env.E2E_DB ?? "rb_e2e";
const apiPort = process.env.E2E_API_PORT ?? "4100";
const webPort = process.env.E2E_WEB_PORT ?? "3100";
const appPassword = "redbelt_app_e2e_only";
const ownerEmail = "owner@example.test";

// Next.js fixes rewrite targets at build time, so the build must point at the e2e API.
const manifest = JSON.parse(readFileSync(join(webDir, ".next", "routes-manifest.json"), "utf8"));
const target = manifest.rewrites?.afterFiles?.find((r) => r.source === "/api/v1/:path*")?.destination ?? "";
if (!target.startsWith(`http://127.0.0.1:${apiPort}/`))
  throw new Error(
    `apps/web was built for ${target || "no API"}; build it with API_URL=http://127.0.0.1:${apiPort} (pnpm test:e2e does this)`,
  );

const adminUrl = new URL(admin);
if (!["127.0.0.1", "localhost", "::1", "[::1]"].includes(adminUrl.hostname))
  throw new Error("E2E database must be on loopback");
if (!/^rb_e2e[a-z0-9_]*$/.test(db)) throw new Error("E2E_DB must start with rb_e2e");
const urlFor = (name, user) => {
  const u = new URL(admin);
  u.pathname = `/${name}`;
  if (user) {
    u.username = user.name;
    u.password = user.password;
  }
  return u.toString();
};

async function sql(database, text) {
  const c = new pg.Client({ connectionString: urlFor(database) });
  await c.connect();
  try {
    await c.query(text);
  } finally {
    await c.end();
  }
}

await sql("postgres", `DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
await sql("postgres", `CREATE DATABASE ${db}`);
const migrationUrl = urlFor(db);
execFileSync("npx", ["prisma", "migrate", "deploy"], {
  cwd: apiDir,
  stdio: "inherit",
  env: { ...process.env, MIGRATION_DATABASE_URL: migrationUrl },
});
await sql(db, `ALTER ROLE redbelt_app LOGIN PASSWORD '${appPassword}'`);
const appUrl = urlFor(db, { name: "redbelt_app", password: appPassword });

const seedOut = execFileSync("node", ["dist/seed/seed.js"], {
  cwd: apiDir,
  encoding: "utf8",
  env: {
    ...process.env,
    NODE_ENV: "test",
    MIGRATION_DATABASE_URL: migrationUrl,
    DATABASE_URL: appUrl,
    SEED_SAMPLE: "true",
    SEED_OWNER_EMAIL: ownerEmail,
  },
});
const temp = /temporary password \(shown once\): (\S+)/.exec(seedOut)?.[1];
if (!temp) throw new Error("seed did not create the owner");
const stateDir = join(here, ".state");
mkdirSync(stateDir, { recursive: true });
writeFileSync(join(stateDir, "owner.json"), JSON.stringify({ email: ownerEmail, temporaryPassword: temp }), {
  mode: 0o600,
});

const children = [
  spawn("node", ["--enable-source-maps", "dist/main.js"], {
    cwd: apiDir,
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: apiPort,
      DATABASE_URL: appUrl,
      WEB_ORIGINS: `http://localhost:${webPort}`,
      TRUST_PROXY_HOPS: "0",
      LOG_LEVEL: process.env.E2E_API_LOG_LEVEL ?? "warn",
    },
  }),
  // Run Next's CLI directly (not via npx) so SIGTERM reaches the server process itself.
  spawn(
    process.execPath,
    [join(webDir, "node_modules", "next", "dist", "bin", "next"), "start", "--port", webPort],
    {
      cwd: webDir,
      stdio: "inherit",
      env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", API_URL: `http://127.0.0.1:${apiPort}` },
    },
  ),
];
const stop = () => {
  for (const c of children) c.kill("SIGTERM");
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
for (const c of children)
  c.on("exit", (code) => {
    if (code) {
      console.error(`e2e stack: a server exited with ${code}`);
      stop();
    }
  });
