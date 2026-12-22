import { Inject, Injectable, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";
import type { AccessContext } from "../access/access-context.js";
import { ENV, type Env } from "../config/env.js";

export type Tx = Prisma.TransactionClient;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Database access. The API connects as `redbelt_app`, which is subject to row-level security.
 * Branch-owned tables return no rows unless the request runs inside `scoped()`, which sets the
 * RLS settings for the caller with `set_config(..., true)` (transaction-local, so nothing leaks
 * to the next request that reuses the pooled connection).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(@Inject(ENV) env: Env) {
    super({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Run `fn` in a transaction scoped to the caller's branches (RLS). */
  scoped<T>(access: AccessContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
    const all = access.rlsScope === "all";
    const ids = all ? "" : [...access.rlsScope].filter((b) => UUID.test(b)).join(",");
    return this.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT set_config('app.user_id', ${access.userId}, true),
                                  set_config('app.all_branches', ${all ? "on" : "off"}, true),
                                  set_config('app.branch_ids', ${ids}, true)`;
        return fn(tx);
      },
      { maxWait: 5_000, timeout: 15_000 },
    );
  }

  /**
   * Run `fn` with only the user identity set: enough to read that user's own role assignments
   * (to build their AccessContext), nothing else branch-owned.
   */
  asPrincipal<T>(userId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return this.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT set_config('app.user_id', ${userId}, true)`;
      return fn(tx);
    });
  }
}
