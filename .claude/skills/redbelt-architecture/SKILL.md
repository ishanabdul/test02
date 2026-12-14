---
name: redbelt-architecture
description: Red Belt ERP module boundaries, layering and multi-branch design rules. Use when adding a module, creating a NestJS service/controller, deciding where code belongs, adding a cross-module dependency, or anything touching branches, organisation structure or the request lifecycle.
---

# Red Belt architecture

Full detail: `docs/ARCHITECTURE.md` (read the ADR list before changing a decision).

## Shape

Modular monolith. `apps/api` (NestJS) is split into modules that own their tables:
`identity, organisation(branches), people(students, guardians), academy(activities, programmes, classes),
attendance, membership, crm, finance(ledger, ar, ap), payments, hr, payroll, facilities, inventory,
notifications, reporting, imports, audit`.
A module calls another only through its exported service interface — never its repository or tables.
Finance is the only module that writes journal entries; others emit domain events (`InvoiceIssued`,
`PaymentReceived`, `PayrollFinalised`…) that finance posts from.

## Layering inside a module

controller (HTTP, DTO validation via zod/class-validator) → service (business rules, permission
checks, transactions) → repository (Prisma/SQL, **always** receives the `AccessScope`) → DB.

## Multi-branch checklist (run it for every new table/endpoint)

- [ ] Operational row has `branch_id NOT NULL` (or documented reason it is organisation-level).
- [ ] Child of a branch-owned parent uses composite FK `(parent_id, branch_id)`.
- [ ] Repository query takes `AccessScope` and filters `branch_id = ANY(scope.branchIds(perm))`.
- [ ] By-id fetch outside scope returns **404**, not 403.
- [ ] Writes to an **inactive** branch are rejected (409) unless the operation is a correction/report.
- [ ] Report endpoints accept `branchIds[]`, `from`, `to`, `activityId` and include inactive branches.
- [ ] No branch name/id/count literal anywhere outside seeds and tests.
- [ ] Cross-branch denial test added (see redbelt-qa).

## People span branches

Student ↔ branch via `enrolments`; employee ↔ branch via `employee_branch_assignments`; user ↔ branch
via `role_assignments` (`branch_id NULL` = organisation-wide). Never put a single `branch_id` on a person
as their "home" for access purposes.
