# Architecture

_Status: proposed, awaiting approval (OD-003)._

## 1. Summary for the project owner

We build **one web application** with two parts: a website staff open in their browser (frontend) and a
server that holds the rules and the data (backend + database). It is a **modular monolith**: one
deployable system, internally divided into clear modules (Students, Finance, Payroll…). This is cheaper
to run and simpler to maintain than many small services, and can be split later if ever needed.

Branches are **data**: opening a branch means filling in a form in Settings — no developer involved.

## 2. Context

```
 Staff browsers (desktop / tablet / phone, PWA for offline attendance)
          │ HTTPS
 ┌────────▼─────────┐     ┌──────────────────────┐
 │  apps/web        │────▶│  apps/api (NestJS)   │───▶ PostgreSQL 16 (primary + PITR backups)
 │  Next.js (SSR)   │ BFF │  REST /api/v1        │───▶ Redis (sessions cache, BullMQ jobs)
 └──────────────────┘     │  modules…            │───▶ Private object storage (documents, payslips)
                          └──────────┬───────────┘
                                     │ adapters (ports)
             Payment gateway · WhatsApp Business API · Email · Accounting export   (providers TBD)
```

## 3. Decisions (ADRs)

| ADR | Decision | Reason | Alternatives considered |
|---|---|---|---|
| ADR-001 | TypeScript end-to-end, pnpm workspace monorepo | One language for web/API/shared validation; shared types prevent drift | Python API + TS web (two ecosystems) |
| ADR-002 | Next.js (App Router) for web | SSR for fast first load on tablets, mature ecosystem, PWA support | Vite SPA (no SSR), Remix |
| ADR-003 | NestJS for API | Explicit modules, DI, guards for permissions, testability | Express/Fastify bare (less structure) |
| ADR-004 | PostgreSQL 16 | Transactions, constraints, RLS, numeric, JSONB, mature managed offerings | MySQL (weaker constraint/RLS story) |
| ADR-005 | Prisma for typed data access **+ raw SQL migrations** for CHECK constraints, triggers, RLS, partial indexes; `$queryRaw` (parameterised) for ledger reports | Developer productivity with full database integrity | Drizzle/Kysely (viable; Prisma chosen for team familiarity). Revisit if Prisma blocks RLS session settings |
| ADR-006 | Modular monolith with module-owned tables and domain events (in-process + outbox) | Right size for 1 client, ~100 concurrent users | Microservices (unjustified operational cost) |
| ADR-007 | Server-side sessions in httpOnly cookies, Next.js as BFF | No tokens in JS; simpler CSRF story | JWT in localStorage (XSS exposure) |
| ADR-008 | Branch scope enforced in repository layer **and** Postgres RLS | Defence in depth against IDOR | Frontend filtering (rejected by requirement) |
| ADR-009 | Double-entry ledger inside the ERP; other modules post via finance service only | Single source of truth; integrity rules in one place | Income/expense tracker (rejected by MP §6.9) |
| ADR-010 | Provider-independent ports for payments, messaging, accounting export | Providers undecided | Direct SDK coupling |
| ADR-011 | Redis + BullMQ for background jobs (reminders, session generation, webhooks, reports) | Retries, scheduling, visibility | pg-boss (fallback if Redis is undesirable) |
| ADR-012 | UUID primary keys; human-readable codes as separate unique columns | Safe offline id generation; no enumeration | Serial ids |

## 4. Multi-branch design

- `branches` table — any number of rows; `is_active`, `deactivated_at/by/reason`. No delete path.
- **Organisation-level** entities (no branch_id): people (students, guardians, employees, users), activity
  catalogue, item catalogue, chart of accounts, roles.
- **Branch-owned** entities (branch_id NOT NULL): programmes, classes, sessions, enrolments, attendance,
  facilities, bookings, invoices, payments, expenses, stock movements, journal lines (dimension).
- **Bridges** for many-to-many: `enrolments` (student↔branch↔programme), `employee_branch_assignments`,
  `role_assignments` (user↔role↔branch|org), `class_coaches`, `payroll_allocations`.
- **AccessScope** object built per request from the user's role assignments:
  `scope.branchIds(permission) → 'ALL' | uuid[]`. `'ALL'` comes only from organisation-wide assignments
  and therefore automatically includes branches created later.
- Every repository method takes the scope; Postgres RLS uses `app.branch_ids` set via `SET LOCAL` in the
  request transaction as a second barrier.
- Reports accept `branchIds[]`; requesting a branch outside scope → 403; omitted → all permitted branches,
  **including inactive ones** for historical periods.

## 5. Module map

| Module | Owns | Publishes events |
|---|---|---|
| identity | users, sessions, MFA, roles, role_assignments | UserCreated |
| organisation | branches, branch settings, sequences | BranchCreated, BranchDeactivated |
| people | students, guardians, links, documents, merges | StudentRegistered |
| academy | activities, programmes, levels, classes, schedules, sessions, waitlists | SessionCancelled |
| attendance | attendance, corrections, offline sync | AttendanceRecorded |
| membership | plans, fee structures, memberships, discounts | MembershipRenewed |
| crm | enquiries, trials, follow-ups | LeadConverted |
| finance | CoA, periods, journals, AR, AP, suppliers, bank/cash, reconciliation | — (consumer) |
| payments | payment intents, gateway adapters, webhooks | PaymentConfirmed |
| hr | employees, assignments, qualifications, availability, leave | — |
| payroll | periods, runs, lines, payslips | PayrollFinalised |
| facilities | facilities, bookings, pricing | BookingConfirmed |
| inventory | items, suppliers, purchases, movements, transfers | StockReceived |
| notifications | templates, channels, send log, preferences | — |
| reporting | read models/queries, exports | — |
| imports | batches, rows, mappings | ImportCommitted |
| audit | audit_log (append-only) | — |

Events are written to an `outbox` table in the same transaction and dispatched by a worker
(at-least-once; consumers idempotent).

## 6. Offline attendance (PWA)

Service worker caches the app shell and, for signed-in coaches/receptionists, schedules and class lists
(today + 7 days). Marks are stored in IndexedDB with `client_uuid`, `device_id`, `recorded_at_device`,
`base_version`. Background sync posts to `/api/v1/attendance/sync`; server is idempotent on `client_uuid`,
re-validates, and parks conflicts as `needs_review`. Finance routes are excluded from caching.

## 7. Integrations

Ports in `apps/api/src/integrations`: `PaymentGateway`, `MessageChannel` (WhatsApp, email),
`AccountingExport`. Each has a fake adapter for tests/dev, clearly labelled. Webhooks are stored raw first
(`webhook_events`, unique provider event id), verified (signature + timestamp), then processed by a job.

## 8. Reporting

Reports query ledger lines and operational tables with the scope filter applied in SQL, grouped by
branch; consolidated totals are sums of the per-branch rows (so comparison and consolidation always agree).
Heavy reports run as jobs and produce files in private storage; exports require `report.export` and are
audited.

## 9. Cross-cutting

Validation: zod schemas in `packages/validation`, shared by web and API. Errors: RFC 9457 problem+json.
Logging: pino JSON with request id, user id, branch ids; redaction of sensitive fields. Observability:
OpenTelemetry traces, Sentry-compatible error tracking. Time: UTC storage, branch timezone for business
dates. i18n-ready strings (OD-019).
