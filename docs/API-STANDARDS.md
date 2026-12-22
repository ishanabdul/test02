# API Standards

## Conventions
- REST over HTTPS, base path `/api/v1`. JSON, `camelCase` fields, ISO-8601 dates (`2026-12-12`) and
  instants (`2026-12-12T08:30:00Z`).
- Resources plural nouns: `/branches`, `/students/{id}/enrolments`. Actions that are state transitions use
  sub-resources: `POST /invoices/{id}/void`, `POST /payroll-runs/{id}/approve`, `POST /branches/{id}/deactivate`.
- IDs are UUIDs. Human codes (student no., invoice no.) are fields, searchable via filters.
- Money: `{ "amount": "1250.00", "currency": "AED" }` — **amount as string** to avoid float parsing.
- Every request must be authenticated except `/auth/*` and `/health`.

## Branch scope
- List endpoints accept `branchId` (repeatable). Omitted → all branches the caller may access for that
  permission. A requested branch outside scope → **403**.
- Fetching a single resource outside scope → **404**.
- Create endpoints for branch-owned resources require `branchId` in the body; the server validates the
  caller holds the permission **at that branch** and that the branch is active (409 otherwise).

## Pagination, filtering, sorting
Cursor pagination: `?limit=50&cursor=…` → `{ data: [...], nextCursor }`. Max limit 200. Filters as query
params (`status=active&from=2026-12-01&to=2026-12-31&activityId=…`). Sort `?sort=-issueDate,number`.

## Errors — RFC 9457 `application/problem+json`
```json
{ "type": "https://errors.redbelt.app/branch-inactive", "title": "Branch is inactive",
  "status": 409, "detail": "Muwaileh Commercial is inactive; new invoices cannot be issued.",
  "code": "BRANCH_INACTIVE", "requestId": "01J…", "errors": [{ "path": "branchId", "message": "…" }] }
```
400 validation · 401 unauthenticated · 403 permission · 404 not found/out of scope · 409 state conflict ·
412 stale version (`If-Match`) · 428 `If-Match` missing · 422 business rule / data-integrity rule · 429 rate limit.

## Concurrency & idempotency
- Mutable resources return `ETag` (row version); updates require `If-Match` → 412 on mismatch.
- All money-moving `POST`s (payments, refunds, payroll finalise) require `Idempotency-Key`; replay returns
  the original response; reuse with a different body → 422.

## Security headers & CSRF
Cookie session (`__Host-rb_session`, httpOnly, Secure, SameSite=Lax). State-changing requests require
`X-CSRF-Token` matching the session's token. The token is an HMAC derived from the session cookie (nothing
stored); login and `GET /auth/me` return it so the web app can recover it after a reload. State-changing
requests with an `Origin` outside `WEB_ORIGINS` are refused. CSP, HSTS, X-Content-Type-Options, Referrer-Policy,
frame-ancestors 'none'.

## Documentation
OpenAPI 3.1 generated from NestJS decorators + zod schemas, served at `/api/docs` in non-production and
exported to `docs/api/openapi.json` in CI. Each operation lists its required permission.

## Versioning
Additive changes within v1. Breaking changes → `/api/v2` with deprecation window (single client, so
coordinated releases are acceptable but must be documented in RELEASE-LOG).
