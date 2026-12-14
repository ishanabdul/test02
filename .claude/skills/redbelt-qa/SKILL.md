---
name: redbelt-qa
description: Testing and quality-gate procedure for the Red Belt ERP. Use before marking any feature done, when writing unit/integration/e2e tests, adding permission tests, running Playwright, or updating test reports, the defect register or traceability.
---

# Red Belt QA

Strategy: `docs/TEST-STRATEGY.md`. Gates: `docs/QUALITY-GATES.md`.

## Definition of done

1. Requirement id(s) listed in the PR/commit and in `docs/REQUIREMENTS-TRACEABILITY.md` with test names.
2. Tests written first for business logic (TDD); all tests executed **and the output read**.
3. Permission matrix test for each new endpoint: 401 / 403 / cross-branch 404 / allowed 2xx.
4. Integration tests run against real PostgreSQL (not SQLite, not mocks) for anything transactional.
5. Finance: balance + immutability + reconciliation assertions.
6. UI: Playwright at 1440×900, 834×1112, 390×844; axe-core: no serious/critical violations; keyboard path.
7. `/code-review` and `/security-review` run; findings fixed or logged in DEFECT-REGISTER with severity.
8. Docs updated: CURRENT-STATE, traceability, RELEASE-LOG.

## Reporting truthfully

Paste the actual command and summary line (e.g. `Tests: 142 passed, 0 failed`) into the phase report.
If something was not run, say "not run" and why. Coverage % is informative, not proof.

## Fixtures

Tests create branches dynamically (random count ≥ 2, random codes) so no test can pass only because a
particular branch exists.
