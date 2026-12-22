# Implementation Roadmap

Legend: ☑ done · ◐ in progress / draft awaiting approval · ☐ not started. Gates per QUALITY-GATES.md.

## Phase 0 — Engineering setup
- ☑ Repository audit (PROJECT-AUDIT, CURRENT-STATE)
- ☑ Skill inventory and third-party review (ENGINEERING-TOOLING-INVENTORY)
- ☐ Owner installs superpowers plugin locally (optional, owner action)
- ☑ Project skills + CLAUDE.md
- ☑ `.gitignore`
- ☑ Monorepo scaffold (pnpm workspaces, TS strict, ESLint, Prettier)
- ☑ CI pipeline (lint, format, typecheck, unit, drift, integration, audit, spike) — green on GitHub
- ☑ `.env.example`, env validation (`apps/api/src/config/env.ts`), `scripts/dev-db.sh`

## Phase 1 — Requirements & architecture  ◐ (gate G1)
- ◐ SRS, product requirements, business rules, open decisions, traceability (derived; awaiting OD-001 docs)
- ◐ Architecture, database, API standards, security, deployment, DR
- ☑ Database integrity spike (22/22 passing)
- ☐ Reconcile with client SRS/TAIP when received
- ☐ Owner answers blocking open decisions (OD-003, OD-020 first)

## Phase 2 — Design system  ◐ (gate G1)
- ◐ Tokens, components, 10 screen prototypes (`design/`)
- ☐ Owner design review and revisions
- ☑ Port tokens/components to `packages/ui` (plain CSS synced from `design/`, see design/README.md)
- ☐ Owner review of design direction 2

## Phase 3 — Core foundation
- ☑ Prisma schema + SQL migrations: organisation, identity, audit, staff assignments
- ◐ Auth: Argon2id, sessions, CSRF, lockout, rate limit ☑ · MFA ☐ (OD-018) · email password reset ☐ (needs email provider, OD-022)
- ☑ RBAC: permission catalogue, roles, assignments, AccessContext, guards, RLS
- ☑ Web app (`apps/web`, `packages/ui`): sign-in, forced password change, shell, branches, staff, users, roles, audit log
- ☑ Branch management API + UI
- ☑ Audit log API + viewer UI
- ☑ E2E suite (Playwright, real API + database) in CI
- ☑ Design direction 2 "Dojo indigo" (owner request): tokens, shell, sign-in, Overview home page
- ☑ Overview summary endpoint `GET /overview` (one request instead of one per branch)
- ☑ Automated accessibility scan (axe, WCAG 2.2 A/AA tags) in e2e (UX-004)
- ☐ Manual keyboard and screen-reader pass (UX-004)
- ☐ Upload e2e screenshots from CI as an artifact (needs a verified action pin)
- ☑ Permission-matrix test harness
- ☑ OpenAPI 3.1 generation (`pnpm openapi` → docs/api/openapi.json; `/api/docs` outside production). Response body schemas not yet described
- ☑ Structured logging with redaction (pino, SECURITY.md §7)
- ☑ Delete `prototypes/python-branch-scope/` (replaced by `apps/api`)

## Phase 4 — Academy operations (gate G2)
Students, guardians, duplicate detection, activities/programmes/levels, classes/schedules/sessions,
conflict detection, waitlists, attendance (online), memberships (lifecycle without unapproved pricing rules),
dashboard v1.

Progress (2026-12-17): ☑ students, guardians, duplicate detection · ☑ activities, levels, age groups,
programmes, ranks · ☑ facilities, classes, schedules, sessions, conflict detection, timetable ·
☑ enrolment, class places, waiting lists · ☑ attendance register (online) with corrections ·
☑ memberships (2026-12-17; no pricing rules) · ☑ dashboard v1 (no revenue until Phase 5) ·
☑ offline attendance (ATT-007/008). Remaining for gate G2: owner review (OD-031..042 all decided).

## Phase 5 — Finance (gate G3; requires accountant sign-off on OD-008–013, OD-023)
CoA, periods, ledger, invoices, receipts, allocation, credit notes, refunds (maker–checker), expenses,
suppliers/AP, bank/cash, reconciliation, financial reports, Excel export.
Progress (2026-12-18, OD-043: built for a demo with adjustable settings; accountant sign-off still needed):
☑ class-count plans · ☑ CoA · ☑ periods (close/reopen, no posting before a closed month) · ☑ ledger ·
☑ invoices (discounts, VAT setting, print) · ☑ receipts with allocation and credit · ☑ refunds (second approver) ·
☑ expenses · ☑ overview, ageing, trial balance (API) · ☐ credit notes · ☐ suppliers/AP · ☐ reconciliation ·
☐ P&L/balance sheet screens · ☐ Excel export.

## Phase 6 — Staff & payroll
Employees, coaches, assignments, qualifications, availability, leave, compensation, payroll workflow,
payslips, allocations, journal integration.
Progress (2026-12-18, defaults OD-044): ☑ pay rates (monthly, per class, hourly by hand) · ☑ leave with second approver ·
☑ payroll runs draft → review → approved → finalised → paid, four-eyes · ☑ branch split · ☑ journals · ☑ payslips ·
☐ commission (OD-016) · ☐ WPS file, gratuity (OD-014) · ☐ timesheets.

## Phase 7 — Facilities & inventory
Progress (2026-12-18, defaults OD-045): ☑ bookings (internal/outside hire, no clashes with bookings or classes,
cancel with reason) · ☑ item catalogue and suppliers (API) · ☑ receipts, give-outs, counts, branch transfers ·
☑ weighted average valuation, posted to the ledger · ☑ student sales on an invoice with cost of sales ·
☐ purchase orders · ☐ booking invoices · ☐ supplier screens.
## Phase 8 — Integrations (payment gateway, WhatsApp, email, accounting export) — providers per OD-021/022
Progress (2026-12-18, defaults OD-046; test adapters only, nothing real sent or charged): ☑ provider ports ·
☑ message log with opt-in rules, fee reminder, membership ending, class cancelled · ☑ test payment gateway with
signed webhooks, replay protection, payment links on invoices · ☑ journal CSV export · ☐ real WhatsApp/email
provider (OD-022) · ☐ real payment provider, online refunds, settlement reconciliation (OD-021) · ☐ background
job queue (Redis/BullMQ) for scheduled reminders.
## Phase 9 — Data migration (gate G4)
Progress (2026-12-18, defaults OD-047): ☑ student + guardian CSV import (check every row, preview, problem-rows
download, approve, undo by withdrawal) · ☐ Excel reader and column-mapping screen · ☐ enrolments/memberships
import · ☐ opening balances (MIG-003, accountant) · ☐ test migration with Red Belt's real files (needs the files, OD-001).
## Phase 10 — QA: regression, security, performance, accessibility, UAT (gate G5)
Progress (2026-12-18): ☑ full regression (150 unit, 338 integration, 63 e2e) · ☑ `/security-review` of the
whole branch (no high-confidence findings) · ☑ `pnpm audit --prod` clean · ☑ axe WCAG 2.2 AA sweep of every
main screen, desktop and phone (fixed: scrollable tables now keyboard focusable) · ☐ OWASP ZAP baseline on
staging (needs hosting, OD-017) · ☐ load test · ☐ UAT with Red Belt staff · ☐ manual screen-reader pass.
## Phase 11 — Deployment (gate G6)
Progress (2026-12-18): ☑ container image and single-server setup (`infrastructure/`), tested locally ·
☑ backup/restore scripts, tested · ☑ runbooks · ☐ choose hosting (OD-017, owner) · ☐ staging site, ZAP scan,
timed restore test · ☐ CI image build and registry · ☐ production go-live (owner approval).
## Phase 12 — Handover
Progress (2026-12-18): ☑ user manual covers every module, with screenshots · ☑ docs/HANDOVER.md · ☐ training
sessions with Red Belt staff · ☐ sign-off after UAT and go-live (owner).

## Resume instructions
Open `CLAUDE.md` → `docs/CURRENT-STATE.md` → this file; continue from the first ☐/◐ item of the
current phase; check OPEN-DECISIONS for answered items first.
