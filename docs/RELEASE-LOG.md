# Release Log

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
