# Test Strategy

## Levels and tools
| Level | Tool | Scope | Runs |
|---|---|---|---|
| Unit | Vitest | Pure logic: fee/discount/proration calc (once approved), payroll calc, permission resolution, validators, money utils | Every commit |
| Property-based | fast-check | Ledger: any generated posting set balances; allocation sums; payroll allocations total 100% | Every commit |
| Integration | Vitest + real PostgreSQL 16 (CI service / Testcontainers) | Repositories, transactions, triggers, RLS, API endpoints via supertest, webhooks, imports | Every PR |
| Permission matrix | Generated tests from route metadata | Every endpoint × {anon, no-perm, other-branch, allowed} | Every PR |
| End-to-end | Playwright | 16 workflows in MP §13 (register → enrol → attend → invoice → pay → ledger → refund → reports → coach → payroll → payslip → branch restrictions → audit) | PR (smoke) + nightly (full) |
| Accessibility | @axe-core/playwright | Key screens | Nightly |
| Visual | Playwright screenshots at 1440/834/390 | Design-system pages, 10 core screens | PR (on UI change) |
| Performance | k6 | Dashboard, student search, register save, report generation at 2× planning volume | Before G5 |
| Security | ZAP baseline, `pnpm audit`, secret scan | Staging | Weekly + before release |
| Resilience | Scripted | Duplicate requests, concurrent payments, network drop during offline sync, DB failover, failed webhooks | Before G5 |

## Test data
Factories create branches dynamically (random count ≥ 2) and fictional people. No production data in
tests. A deterministic "demo" seed exists for UAT and screenshots.

## Reporting
CI publishes JUnit + HTML reports as artefacts; phase reports quote the real summary lines. Results are
summarised in RELEASE-LOG. Coverage is collected but not a gate on its own.

## Current status
No application tests yet (no application code). The database integrity spike exists:
`database/spikes/run_spike.sh` — see RELEASE-LOG for its executed result.
