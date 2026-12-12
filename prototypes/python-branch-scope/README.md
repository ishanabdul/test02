# Reference prototype: branch-scoped access model (Python) — SUPERSEDED

Status: **reference only, not part of the product.** Not built, run or tested.

This was an early scaffold written before the CoreSoft master prompt fixed the
baseline stack as Next.js + NestJS + PostgreSQL. It is kept (not deleted)
because three of its design ideas carry forward into `docs/DATABASE.md` and
`docs/SECURITY.md`:

1. Permission catalogue + roles as data; assignments are organisation-scoped
   (`branch_id IS NULL`) or branch-scoped. Code checks permissions, never role
   names or branch ids (`app/permissions.py`, `app/security.py`).
2. Query-level scoping: `ctx.scope(stmt, Model.branch_id, perm)` adds
   `WHERE branch_id IN (...)` so out-of-scope rows are never loaded; by-id
   lookups go through the same scope and return 404 (`app/services/common.py`).
3. Composite foreign keys `(parent_id, branch_id) -> parent(id, branch_id)` so a
   child record can never belong to a different branch than its parent
   (`app/models.py`).

Delete this folder once the NestJS implementation of the same model is merged
and tested (tracked in docs/IMPLEMENTATION-ROADMAP.md, Phase 3).
