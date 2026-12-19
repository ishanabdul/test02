# Current State

_Last updated: 2026-12-18 (Phases 6–10 built and checked; defaults OD-044..047)._

## Phase status

| Phase | Name | Status |
|---|---|---|
| 0 | Engineering setup | **Done**: monorepo, lint/format/typecheck, dev database script; CI green on GitHub (run 48954801406, commit 24598b1) |
| 1 | Requirements & architecture | **Draft, awaiting approval**: derived from the master prompt; approved SRS/TAIP not yet received (OD-001) |
| 2 | Design system | **Draft, awaiting design review**: tokens, components, 10 static screens |
| 3 | Core foundation | **API and web app implemented and tested locally**: sign-in, forced password change, roles and branch scope, branches, staff assignments, users/roles admin, audit log, Overview summary, structured logging, OpenAPI, automated axe scan. Open: MFA (OD-018), email password reset (OD-022), manual screen-reader pass |
| 4 | Academy operations | **Built, awaiting owner review (gate G2)** (owner chose the recommended defaults for OD-004..007, OD-015a and OD-031..042): students, guardians, medical, emergency contacts, activities/levels/age groups/programmes/ranks, facilities, classes, schedules, sessions, timetable, clash detection, enrolment, class places, waiting list, attendance register with corrections, memberships (plans, sell, pause, resume, cancel, renew; no pricing rules), dashboard v1, offline attendance registers with manager review, all API + screens + tests. All Phase 4 decisions are made |
| 5 | Finance | **Built for the demo, awaiting owner review** (OD-043: unconfirmed rules are settings or defaults; OD-008..013 and OD-023 stay open until Red Belt confirms): class-count plans, chart of accounts, double-entry ledger with monthly periods (close/reopen), invoices (memberships and other items, discounts, VAT setting, printable), payments with idempotency and customer credit, refunds with a second approver, expenses, finance overview (income, expenses, received, who owes with ageing), trial balance API, finance settings, money on the dashboard. Not built: credit notes, payment gateway, bank reconciliation, P&L/balance sheet screens, deferred revenue |
| 6 | HR and payroll | **Built for the demo** (OD-044 defaults; OD-014 WPS/gratuity stays open): pay rates (monthly, hourly, per class), leave, payroll runs draft → review → approve → finalise with a second approver, payslips, branch cost split, posting to the ledger |
| 7 | Facilities and stock | **Built** (OD-045): facility bookings with clash checks against classes, stock items, suppliers, receipts, adjustments, transfers between branches, sales to students with average cost |
| 8 | Integrations | **Built in test mode only** (OD-046; providers OD-021/OD-022 open): message log with WhatsApp opt-in rule, sandbox payment gateway with signed webhooks, journal CSV export. Nothing real is sent or charged |
| 9 | Data migration | **Built** (OD-047): student and guardian CSV import with row checks, preview, approval, undo. Real Red Belt files not yet received |
| 10 | QA and security | **Done for the build** (2026-12-18): full regression (unit, integration, e2e), `/security-review` with no high-confidence findings, dependency audit clean, axe WCAG 2.2 AA sweep of every main screen on desktop and phone. Open: ZAP scan on staging, load test, UAT with Red Belt staff, manual screen-reader pass |
| 11 | Deployment | **Package ready, not deployed** (hosting OD-017 open): container image, single-server setup with HTTPS, migrations job, first-owner step, nightly backup and checked restore, runbooks (`infrastructure/README.md`). Verified in a test environment 2026-12-18 |
| 12 | Handover | **Done for the build** (2026-12-18): user manual updated for every module with new screenshots (`e2e/phase999-manual-shots.spec.ts` retakes them), `docs/HANDOVER.md` (what exists, evidence, decisions Red Belt must make, steps needing approval) |

## What exists

| Area | Location | State |
|---|---|---|
| API (NestJS 12, ESM) | `apps/api` | Phase 3 to 9 endpoints under `/api/v1` (see `docs/api/openapi.json`) |
| Web app (Next.js 16, React 19) | `apps/web` | Design direction 2 "Dojo indigo" (design/README.md). Screens: / (overview), /login, /change-password, /branches, /branches/{id} (details, staff, activity), /staff, /users, /users/{id}, /roles, /audit, /students, /students/new, /students/{id}, /programmes, /activities, /classes, /classes/{id}, /timetable, /sessions/{id} (register), /membership-plans, /attendance-reviews, /finance, /finance/settings, /invoices/{id}, /offline (works without a connection, service worker `public/sw.js`). Proxies `/api/v1` to the API (same origin) |
| UI kit | `packages/ui` | Design tokens/components from `design/`, Modal (native dialog), Field, states, toasts, icons |
| Shared package | `packages/shared` | Permission catalogue, role templates, money helpers |
| Database | `database/schema.prisma`, `database/migrations` | 15 migrations: identity/audit, RLS and grants, students, catalogue, classes and sessions (exclusion constraints), enrolment and attendance, memberships, offline attendance sync, class-count plans, finance (ledger, invoices, payments, refunds, expenses), period lock, payroll, facilities and inventory, integrations, imports |
| Tests | `apps/api/test`, `packages/shared/test`, `apps/web/e2e` | 150 unit (132 API + 18 shared) + 338 integration (real PostgreSQL 16) + 63 e2e (Playwright, real API + database, incl. an axe WCAG 2.2 AA sweep of every main screen); last full run 2026-12-18 |
| API description | `docs/api/openapi.json` | OpenAPI 3.1 generated from routes + zod schemas (`pnpm openapi`); a unit test fails when stale; served at `/api/docs` outside production |
| Logging | `apps/api/src/common/logger.ts` | pino JSON; redacts passwords, tokens, cookies, IBAN, Emirates ID, medical fields; request log without query/headers/body; `LOG_LEVEL` |
| CI | `.github/workflows/ci.yml` | Lint, format, design-asset check, build, typecheck, unit, drift check, integration, audit; web e2e job; DB spike |
| Dev database | `scripts/dev-db.sh` | start / stop / bootstrap (migrate + seed) |
| Docs, skills, design | `docs/`, `.claude/skills/`, `design/` | Draft |

### Phase 3 endpoints
`POST /auth/login` · `POST /auth/logout` · `POST /auth/change-password` · `GET /auth/me` ·
`GET|POST /branches` · `GET|PATCH /branches/{id}` · `POST /branches/{id}/deactivate|activate` ·
`GET /branches/{id}/staff` · `GET|POST /employees` · `GET|PATCH /employees/{id}` ·
`POST /employees/{id}/assignments` · `PATCH /employee-assignments/{id}` · `POST /employee-assignments/{id}/end` ·
`GET|POST /users` · `GET /users/{id}` · `POST /users/{id}/disable|enable|reset-password|role-assignments` ·
`POST /role-assignments/{id}/revoke` · `GET|POST /roles` · `PATCH /roles/{id}` · `GET /audit-log` · `GET /overview` · `GET /health` (+ `GET /api/docs` outside production)

## Classification (master prompt §19)

| Category | Items |
|---|---|
| Completed and tested (locally) | Phase 3 API above; RLS + privileges; ledger/RLS spike |
| Completed but not production-verified | Everything: there is no staging or production environment yet (OD-017) |
| Partially implemented | Auth (no MFA, OD-018; no email password reset, needs email provider OD-022) |
| Awaiting external provider | Payment gateway, WhatsApp Business API, email, hosting, breached-password API (OD-030) |
| Awaiting business approval | All OPEN-DECISIONS items, Phase 3 defaults OD-025…OD-030 approved 2026-12-12 |
| Not implemented | MFA, email password reset, response schemas in OpenAPI, proration (OD-008), automatic discounts, credit notes, payment gateway, deferred revenue (OD-023), commission pay (OD-016), WPS (OD-014), booking invoices (OD-045), purchase orders, real WhatsApp/email/payment providers (OD-021/022), scheduled reminders, Excel import and opening balances (OD-047), Phase 10 onward |

## Known blockers

| Blocker | Impact | Action |
|---|---|---|
| Approved SRS / TAIP / Excel not received (OD-001) | Requirements are derived drafts | Owner to supply |
| Gate G1 approval (docs/REVIEW-G1.md) | Phase 3 was built on the baseline stack under the owner's "continue"; finance rules stay blocked | Owner review |
| Hosting choice (OD-017) | No staging environment | Owner decision |

## How to resume

1. Read `CLAUDE.md`, then this file, then `docs/IMPLEMENTATION-ROADMAP.md`.
2. Check `docs/OPEN-DECISIONS.md` for decisions the owner has since answered.
3. Local setup: `pnpm install` → `pnpm db:dev:start` → copy `apps/api/.env.example` to `apps/api/.env`
   → `pnpm db:dev:bootstrap` → `pnpm --filter @redbelt/api dev`.
4. Tests: `pnpm test` (unit) and `pnpm test:integration` (needs Postgres; `TEST_PG_ADMIN_URL`, default
   `postgresql://postgres@127.0.0.1:55433`).
5. Web: `pnpm --filter @redbelt/api dev` (port 4000) and `pnpm --filter @redbelt/web dev` (port 3000).
   E2E: `E2E_ADMIN_DATABASE_URL=postgresql://postgres@127.0.0.1:55433 pnpm test:e2e` (recreates the local
   `rb_e2e` database; builds with the e2e API URL; needs the API built).
6. Phases 6 (staff pay, leave, payroll), 7 (facility bookings, stock) and 8 (messages, online payments and journal export, test adapters only) are built for the demo with defaults (OD-044..046), and 9 (student import from CSV, OD-047). Next work: Phase 10 QA and security review, then 11..12. Work is on branch `claude/dazzling-hawking-vwma8g`; ask before opening a PR or merging.
   Deployment note: read DEPLOYMENT §5a/5b (client IP behind the Next.js proxy; `API_URL` is build-time).
