import "dotenv/config";
import { defineConfig } from "prisma/config";

// Migrations run as the database OWNER (MIGRATION_DATABASE_URL). The running API connects as the
// non-owner role redbelt_app (DATABASE_URL), which is subject to row-level security.
export default defineConfig({
  schema: "../../database/schema.prisma",
  migrations: { path: "../../database/migrations" },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? "",
    // Scratch database used by `pnpm db:drift` to replay migrations (wiped by Prisma; dev/CI only).
    ...(process.env.SHADOW_DATABASE_URL ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL } : {}),
  },
});
