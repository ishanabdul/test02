# Release Log

## 2026-12-12 — Phase 3 web app (not deployed)

Added: `apps/web` (Next.js 16 / React 19) and `packages/ui`. Screens: sign-in, forced and voluntary
password change, app shell (sidebar, icon rail on tablet, bottom nav on mobile, branch scope in the top
bar), branches list and detail (details, staff, activity), staff/employees, users (one-time temporary
password, role grants per branch or organisation-wide, disable/enable, reset), roles (permission checklist),
audit log (filters, diff, load more). API: audit entries now include the actor's name and email.

### Tests executed (local container, PostgreSQL 16, Node 22, Chromium)
| Suite | Command | Result |
|---|---|---|
| Lint / format / design assets / typecheck | `pnpm lint`, `pnpm format:check`, `pnpm design:check`, `pnpm typecheck` | Clean |
| Unit | `pnpm test` | **63 passed** (shared 12, api 51) |
| Integration (real Postgres) | `pnpm test:integration` | **71 passed** |
| E2E (real API + database, Playwright) | `pnpm test:e2e` | **11 passed**: sign-in errors, forced change, create/edit/deactivate/activate branch, add employee + manager, create user + branch role, branch-scoped user sees one branch and is refused another, audit viewer; 6 screens × 3 viewports with zero console errors and no horizontal scroll |
| Dependency audit | `pnpm audit --prod --audit-level high` | No known vulnerabilities |

GitHub Actions: run 48957427397 on commit 32d8bad, all three jobs **success** (checks, web e2e, DB spike).
Not run: axe accessibility scan, screen-reader pass, load tests.

### Defects found and fixed
D-002 closed drawers visible; D-003 10 px mobile overflow; D-004 root build script; D-006 build-time
`API_URL`. D-005 (client IP behind the Next.js proxy) is mitigated by a deployment rule, to verify in staging.

## 2026-12-12 — Phase 0 tooling + Phase 3 core foundation API (not deployed)

Added: pnpm monorepo, CI workflow, `packages/shared`, `apps/api`, database schema and migrations (identity,
branches, staff assignments, audit, RLS). See CURRENT-STATE.md for endpoints.

### Tests executed (local container, PostgreSQL 16, Node 22)
| Suite | Command | Result |
|---|---|---|
| Lint / format / typecheck | `pnpm lint`, `pnpm format:check`, `pnpm typecheck` | Clean |
| Unit (shared) | `pnpm test` | **12 passed** |
| Unit (api) | `pnpm test` | **51 passed** |
| Integration (api, real Postgres) | `pnpm test:integration` | **71 passed** |
| Prisma schema vs SQL migrations | `pnpm db:drift` | No difference (and exit 2 confirmed on a deliberate mismatch) |
| Dependency audit | `pnpm audit --prod --audit-level high` | No known vulnerabilities (after `effect` override, GHSA-7589-6fvf-x4pw) |
| DB spike | `database/spikes/run_spike.sh` | **22 passed, 0 failed** |
| Mutation checks | CSRF check removed; RLS scope widened; repository filter removed | Each caught by at least one test (filter-only/RLS-only removal intentionally still safe: defence in depth) |

GitHub Actions: run 48954801406 on commit 24598b1, both jobs **success** (checks + DB spike).
Not run: e2e/UI tests (no web app yet), load tests.

### Reviews
- Security review (manual, against the security-review checklist): fixed CSRF token not recoverable after
  reload (now HMAC-derived from the session); documented `TRUST_PROXY_HOPS` and seed handling.
- Code review (8 findings): all fixed. Empty-permission roles caused 500; a manager could assign an
  invisible employee; DB constraint errors mapped to 500; seed entry guard could silently skip;
  employee visibility mismatch; unknown branch staff list 200; unbounded locked-login audit rows;
  proposed rules recorded as OD-025…OD-030.

## 2026-12-12 — Phase 0–2 deliverables (documentation, design; no application release)

Added: repository audit, tooling inventory, project skills, CLAUDE.md, draft SRS and business analysis,
architecture/database/API/security/deployment/DR docs, design system and ten screen prototypes,
database integrity spike.

### Tests executed
| Suite | Command | Result |
|---|---|---|
| DB integrity spike (PostgreSQL 16.15, local throwaway cluster) | `database/spikes/run_spike.sh` | First run: 14 passed, 8 failed (defect D-001). After fix: **22 passed, 0 failed** |
| Prototype screenshots: 11 pages × 3 viewports | `node scripts/design-screenshots.js design/screenshots design/screens/*.html design/index.html` | **33/33 captures: 0 console errors, 0 px horizontal overflow** (after fixes listed in design/README.md) |
| Token contrast (WCAG AA) | inline Python check | 12/12 pairs ≥ 4.5:1 after `--stone-500` change |

Not run: application unit/integration/e2e tests (no application code yet).
