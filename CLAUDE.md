# Red Belt Academy ERP — instructions for Claude Code

Product: centralised, cloud-hosted, multi-branch academy ERP for Red Belt Academy (UAE).
Developer: CoreSoft Technologies LLC. This is a commercial product, not a demo.

## Start of every session

1. Read `docs/CURRENT-STATE.md` and `docs/IMPLEMENTATION-ROADMAP.md`.
2. Check `docs/OPEN-DECISIONS.md` — never implement a rule that is still open.
3. Load the relevant `.claude/skills/redbelt-*` skill for the area you touch.

## Non-negotiables

- **Branches are data.** Never hardcode branch count, names, ids or branch-specific logic. Example
  locations (Safari Mall New Muwaileh, Muwaileh Commercial, Umm Al Quwain) appear only in seed/sample data.
- **Authorise in the backend.** Permission + branch scope checks in services and SQL (repository layer +
  Postgres RLS). Hiding a button is never security. Every endpoint gets a cross-branch denial test.
- **Money:** `NUMERIC` in the DB, decimal library in code (no JS `number` for money). Currency stored with amounts.
- **Ledger:** posted journals balance and are immutable; corrections by reversal only; closed periods locked.
- **Never delete** branch, financial, attendance or audit history. Deactivate instead.
- **No invented business rules.** Missing rule → add to OPEN-DECISIONS.md with a recommended default.
- **No fabricated results.** Never claim a test passed, a provider works or a deploy succeeded without evidence.
- **Single design authority:** `redbelt-ui-ux` skill + `design/` tokens. Do not arm taste-skill's gate here.

## Stack (baseline, see docs/ARCHITECTURE.md)

Next.js (App Router) + React + TypeScript · NestJS REST API · PostgreSQL 16 · Prisma (+ raw SQL migrations for
constraints/RLS/triggers) · Redis + BullMQ for jobs · S3-compatible private storage · pnpm workspaces.

## Repository layout

```
apps/web (Next.js + e2e/)  apps/api (NestJS + test/)  packages/{ui,shared}
database/{schema.prisma,migrations,spikes}  design/  docs/  scripts/  .github/workflows/
infrastructure/ (image, compose, backups, runbooks)  (planned: packages/{validation,configuration}; tests live next to each app/package)
```

## Workflow

Requirement id → acceptance criteria → failing test → implementation → tests run and read →
`/code-review` and `/security-review` → docs updated (traceability, CURRENT-STATE) → small commit.
Requirement ids: `BRN- STU- GRD- ACT- CLS- ATT- MEM- CRM- FIN- PGW- HR- PAY- FAC- INV- NTF- RPT- SEC- MIG- UX- NFR-`.

## Approval required before

Deleting/overwriting data, destructive DB ops, importing production records, paid infrastructure,
real messages, real payments, finalising real payroll, production deploys, credential changes,
irreversible migrations.

## Communication

The owner is not a senior engineer: explain decisions plainly — what, why, recommendation, cost, risk,
approval needed. Don't re-ask answered questions. Don't spawn subagents unless asked.
