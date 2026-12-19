/**
 * Seed: role templates (always, idempotent), the initial activity list (only into an empty
 * catalogue) and, when SEED_SAMPLE=true outside production, the
 * fictional sample branches. Optionally bootstraps the first owner (SEED_OWNER_EMAIL) with a
 * one-time temporary password that must be changed at first login.
 *
 * Runs as the database owner (MIGRATION_DATABASE_URL), not as redbelt_app.
 */
import "dotenv/config";
import { realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { PrismaPg } from "@prisma/adapter-pg";
import { DEFAULT_ROLE_TEMPLATES } from "@redbelt/shared";
import { hashPassword } from "../auth/password.js";
import { temporaryPassword } from "../auth/tokens.js";
import { PrismaClient } from "../generated/prisma/client.js";

/** Sample data only (CLAUDE.md: branch names appear only in seed/sample data). */
export const SAMPLE_BRANCHES = [
  { code: "SMNM", name: "Safari Mall New Muwaileh", city: "Sharjah", region: "Sharjah" },
  { code: "MWC", name: "Muwaileh Commercial", city: "Sharjah", region: "Sharjah" },
  { code: "UAQ", name: "Umm Al Quwain", city: "Umm Al Quwain", region: "Umm Al Quwain" },
];

export async function seedRoles(prisma: PrismaClient): Promise<void> {
  for (const t of DEFAULT_ROLE_TEMPLATES) {
    await prisma.role.upsert({
      where: { key: t.key },
      create: {
        key: t.key,
        name: t.name,
        description: t.description,
        permissions: t.permissions,
        isSystem: true,
      },
      update: { name: t.name, description: t.description, permissions: t.permissions, isSystem: true },
    });
  }
}

/** SRS ACT-001 initial activity list. Editable data: seeded once into an empty catalogue only. */
export const INITIAL_ACTIVITIES = [
  "Karate",
  "Taekwondo",
  "Kung Fu",
  "Kalari",
  "MMA",
  "Kickboxing",
  "Badminton",
  "Inline skating",
  "Roller skating",
];

/** Seeds the initial activities only when none exist, so renames and deactivations are never undone. */
export async function seedActivities(prisma: PrismaClient): Promise<number> {
  if ((await prisma.activity.count()) > 0) return 0;
  const r = await prisma.activity.createMany({ data: INITIAL_ACTIVITIES.map((name) => ({ name })) });
  return r.count;
}

async function main(): Promise<void> {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error("MIGRATION_DATABASE_URL (database owner) is required to seed");
  const isProduction = process.env.NODE_ENV === "production";
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  try {
    await seedRoles(prisma);
    console.log(`roles: ${DEFAULT_ROLE_TEMPLATES.length} templates upserted`);
    console.log(`activities: ${await seedActivities(prisma)} initial activities added`);

    if (process.env.SEED_SAMPLE === "true") {
      if (isProduction) throw new Error("Refusing to seed sample branches in production");
      for (const b of SAMPLE_BRANCHES) {
        await prisma.branch.upsert({ where: { code: b.code }, create: b, update: {} });
      }
      console.log(`sample branches: ${SAMPLE_BRANCHES.length} ensured`);
    }

    const ownerEmail = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
    if (ownerEmail) {
      const existing = await prisma.user.findUnique({ where: { email: ownerEmail } });
      if (existing) {
        console.log("owner: already exists, unchanged");
      } else {
        const temp = temporaryPassword();
        const owner = await prisma.role.findUniqueOrThrow({ where: { key: "owner" } });
        const user = await prisma.user.create({
          data: {
            email: ownerEmail,
            fullName: "Organisation Owner",
            passwordHash: await hashPassword(temp),
            mustChangePassword: true,
          },
        });
        await prisma.roleAssignment.create({ data: { userId: user.id, roleId: owner.id, branchId: null } });
        await prisma.auditLog.create({
          data: {
            action: "user.bootstrapped",
            entity: "user",
            entityId: user.id,
            after: { email: ownerEmail, role: "owner" },
          },
        });
        // Shown once so the operator can sign in; it must be changed at first login.
        console.log(`owner: created ${ownerEmail}; temporary password (shown once): ${temp}`);
      }
    }
  } finally {
    await prisma.$disconnect();
  }
}

const invokedDirectly =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
if (invokedDirectly) {
  main().catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
