# Defect Register

Severity: **Critical** (security breach, financial misstatement, data loss, system unusable) ·
**High** (major function broken, no workaround) · **Medium** (function impaired, workaround exists) ·
**Low** (cosmetic/minor).

| ID | Date | Severity | Area | Description | Found by | Status | Fix ref |
|---|---|---|---|---|---|---|---|
| D-001 | 2026-12-12 | High | Database spike | Journal balance trigger used one function for both `journal_entries` and `journal_lines`; `NEW.entry_id` does not exist on entries, so posting failed. | `run_spike.sh` (8 failures) | Fixed — split into per-table trigger functions; spike 22/22 | Phase 1 commit |
