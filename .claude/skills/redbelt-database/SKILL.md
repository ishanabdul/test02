---
name: redbelt-database
description: PostgreSQL/Prisma schema and migration rules for the Red Belt ERP. Use when creating or changing tables, columns, constraints, indexes, enums, Prisma models, migrations, seeds, RLS policies, or writing raw SQL.
---

# Red Belt database

Reference: `docs/DATABASE.md` (entity catalogue, naming, RLS design).

## Rules

1. Every change is a versioned migration in `database/migrations` (Prisma migrate + hand-written SQL
   for CHECK constraints, partial unique indexes, triggers, RLS). Never edit an applied migration.
2. Naming: `snake_case` plural tables, `id uuid` PK (`gen_random_uuid()`), FK `<entity>_id`,
   timestamps `timestamptz` named `created_at/updated_at`, plus `created_by/updated_by`.
3. Money: `numeric(14,2)` + `currency char(3)`. Quantities `numeric(12,3)`. Rates/percent `numeric(7,4)`.
   Never `float`/`real`/`double`.
4. Dates: business dates are `date` in the branch's timezone (`Asia/Dubai` default from branch row);
   instants are `timestamptz` (UTC).
5. Deletion: `ON DELETE RESTRICT` by default. Soft state via `status`/`is_active`/`archived_at`.
   Financial, attendance, audit and branch rows are never deleted.
6. Branch integrity: parent tables carry `UNIQUE (id, branch_id)`; children reference
   `(parent_id, branch_id)`.
7. Enums that the business may extend (activity types, lead sources, expense categories) are
   **lookup tables**, not Postgres enums. Use Postgres enums only for fixed state machines.
8. Indexes: every FK; `(branch_id, <date>)` on operational tables; partial unique indexes for
   "one active X per Y".
9. RLS: tables with `branch_id` get a policy using `current_setting('app.branch_ids')` set per
   transaction by the API. RLS is defence in depth — repositories still filter explicitly.
10. Seeds: `database/seeds` contain _sample_ data only (clearly fictional people). No production data.

## Before committing a migration

- `pnpm db:migrate:check` (migrate up on empty DB, then on DB with previous schema + seed).
- Write/adjust integration tests that hit the real Postgres (Testcontainers or the CI service).
