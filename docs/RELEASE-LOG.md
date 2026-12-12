# Release Log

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
