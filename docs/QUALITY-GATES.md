# Quality Gates

A feature is complete only when every gate passes with evidence recorded in the PR / phase report.

| # | Gate | Evidence required |
|---|---|---|
| 1 | Requirements validation | Requirement ids; acceptance criteria agreed; no rule from OPEN-DECISIONS implemented as if decided |
| 2 | Functional testing | Unit + integration tests executed; command and summary output pasted |
| 3 | Database integrity | Migration applies on empty and previous-release DB; constraints/triggers tested; no data loss |
| 4 | Permission testing | Matrix: 401 / 403 / cross-branch 404 / allowed, per endpoint; coach/auditor cases |
| 5 | Security review | `/security-review` output; secrets scan clean; dependency audit no high/critical |
| 6 | Error handling | Problem+json errors; failure paths tested (DB error, duplicate, conflict, timeout) |
| 7 | UI/UX review | Matches design tokens/components; empty/loading/error states; copy reviewed |
| 8 | Responsive & accessibility | Playwright screenshots 1440/834/390; axe no serious/critical; keyboard path |
| 9 | Regression | Full suite green in CI |
| 10 | Documentation | Traceability, CURRENT-STATE, RELEASE-LOG, API docs updated |

## Phase gates (owner approval required)
| Gate | Between | Owner sees |
|---|---|---|
| G1 | Phase 1–2 → 3 | Architecture, open decisions, design system & screens (this review) |
| G2 | Phase 4 → 5 | Working academy operations on staging |
| G3 | Phase 5 → 6 | Finance with accountant sign-off on posting rules |
| G4 | Phase 9 → 10 | Test migration reconciliation report |
| G5 | Phase 10 → 11 | Test & security report, open defects (no Critical/High in security, finance, data loss) |
| G6 | Production go-live | Deployment checklist, DR test result, explicit approval |

## Release blockers
Any open **Critical** defect; any open **High** defect in security, financial integrity or data loss.
