# Current State

_Last updated: 2026-12-12 (Phase 0 tooling + Phase 3 core foundation API)._

## Phase status

| Phase | Name | Status |
|---|---|---|
| 0 | Engineering setup | **Done locally**: monorepo, lint/format/typecheck, CI workflow, dev database script. First GitHub Actions run not yet observed |
| 1 | Requirements & architecture | **Draft, awaiting approval**: derived from the master prompt; approved SRS/TAIP not yet received (OD-001) |
| 2 | Design system | **Draft, awaiting design review**: tokens, components, 10 static screens |
| 3 | Core foundation | **API implemented and tested; UI not started**. Login/sessions, roles and branch scope, branch management, staff assignments, users/roles admin, audit log |
| 4–12 | Academy operations onward | Not started. Finance/fees/payroll rules blocked by open decisions |

## What exists

| Area | Location | State |
|---|---|---|
| API (NestJS 12, ESM) | `apps/api` | Phase 3 endpoints under `/api/v1` (see below) |
| Shared package | `packages/shared` | Permission catalogue, role templates, money helpers |
| Database | `database/schema.prisma`, `database/migrations` | 2 migrations: tables, CHECKs, append-only audit, no-delete triggers, RLS, grants |
| Tests | `apps/api/test`, `packages/shared/test` | 63 unit + 71 integration (real PostgreSQL 16) |
| CI | `.github/workflows/ci.yml` | Lint, format, build, typecheck, unit, drift check, integration, audit, DB spike |
| Dev database | `scripts/dev-db.sh` | start / stop / bootstrap (migrate + seed) |
| Docs, skills, design | `docs/`, `.claude/skills/`, `design/` | Draft |

### Phase 3 endpoints
`POST /auth/login` · `POST /auth/logout` · `POST /auth/change-password` · `GET /auth/me` ·
`GET|POST /branches` · `GET|PATCH /branches/{id}` · `POST /branches/{id}/deactivate|activate` ·
`GET /branches/{id}/staff` · `GET|POST /employees` · `GET|PATCH /employees/{id}` ·
`POST /employees/{id}/assignments` · `PATCH /employee-assignments/{id}` · `POST /employee-assignments/{id}/end` ·
`GET|POST /users` · `GET /users/{id}` · `POST /users/{id}/disable|enable|reset-password|role-assignments` ·
`POST /role-assignments/{id}/revoke` · `GET|POST /roles` · `PATCH /roles/{id}` · `GET /audit-log` · `GET /health`

## Classification (master prompt §19)

| Category | Items |
|---|---|
| Completed and tested (locally) | Phase 3 API above; RLS + privileges; ledger/RLS spike |
| Completed but not production-verified | Everything: there is no staging or production environment yet (OD-017) |
| Partially implemented | Auth (no MFA, OD-018; no email password reset, needs email provider OD-022); CI (first remote run pending) |
| Awaiting external provider | Payment gateway, WhatsApp Business API, email, hosting, breached-password API (OD-030) |
| Awaiting business approval | All OPEN-DECISIONS items, incl. Phase 3 defaults OD-025…OD-030 |
| Not implemented | Web app (`apps/web`), OpenAPI generation, structured logging (pino), students onward |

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
5. Next work: the open Phase 3 roadmap items (web app shell + branch/user/audit screens, OpenAPI, pino
   logging), then Phase 4.
