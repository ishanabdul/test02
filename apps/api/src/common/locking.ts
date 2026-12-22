import { Prisma } from "../generated/prisma/client.js";
import type { Tx } from "../database/prisma.service.js";
import { Problems } from "./problem.js";

const TABLE = /^[a-z_]+$/;

/**
 * Row lock + optimistic version check for tables with `id uuid` and `version int`.
 * 404 when the row is not visible (RLS) or missing; 412 when the version is stale.
 */
export async function lockVersion(tx: Tx, table: string, id: string, version: number, entity: string) {
  if (!TABLE.test(table)) throw new Error(`bad table name ${table}`);
  const rows = await tx.$queryRaw<{ version: number }[]>(
    Prisma.sql`SELECT version FROM ${Prisma.raw(`"${table}"`)} WHERE id = ${id}::uuid FOR UPDATE`,
  );
  if (!rows[0]) throw Problems.notFound(entity);
  if (rows[0].version !== version) throw Problems.stale();
}
