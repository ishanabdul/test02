---
name: redbelt-data-migration
description: Controlled Excel/CSV import and migration into the Red Belt ERP. Use when inspecting client spreadsheets, building column mappings, validating rows, detecting duplicates, running import previews, approving batches, rolling back, or producing reconciliation reports.
---

# Red Belt data migration

Use the Anthropic `xlsx` skill to read workbooks. Raw client files live outside Git (`/imports/raw/` is
git-ignored) — never commit personal data.

## Pipeline (each stage persisted in `import_batches` / `import_rows`)

1. **Profile**: sheets, columns, row counts, blanks, formats → `docs/migration/<source>-profile.md`.
2. **Map**: versioned mapping template (source column → target field, transform, required?).
3. **Validate**: types, dates (dd/mm/yyyy ambiguity flagged), UAE phone normalisation to E.164, emails,
   branch/activity references resolved against _configured_ branches/activities (unknown → reject, never
   auto-create), duplicate detection (name + DOB + guardian phone, fuzzy score).
4. **Preview**: counts of create/update/reject/duplicate; downloadable rejects file with reasons.
5. **Approve**: user with `import.batch.approve` (≠ uploader for production).
6. **Commit**: single transaction per batch (or chunked with batch id); every created row tagged
   `import_batch_id`.
7. **Rollback**: allowed while no dependent records exist; otherwise blocked with explanation.
8. **Reconcile**: totals per branch/activity vs. source; finance balances via opening-balance journals.

## Never

Silently drop rows; import historical balances as new payments; import into production without a
completed test migration and owner approval.
