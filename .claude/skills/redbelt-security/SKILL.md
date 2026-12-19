---
name: redbelt-security
description: Authentication, RBAC with branch scope, data protection and OWASP rules for the Red Belt ERP. Use when touching login, sessions, passwords, permissions, roles, guards, any new endpoint, file uploads, logging, secrets, or sensitive data (medical, HR, payroll, financial, guardian contact).
---

# Red Belt security

Reference: `docs/SECURITY.md`.

## Access model

- Permissions are strings `module.resource.action` (e.g. `student.record.read`, `finance.refund.approve`).
- Roles are data (`roles.permissions`). Code checks **permissions**, never role names.
- `role_assignments(user_id, role_id, branch_id NULL|uuid)`: NULL = organisation-wide incl. future branches.
- Some permissions are organisation-only (branch.create, security.manage, finance.period.close…): ignored
  when granted at branch scope.
- Coach scope narrows further: `class.read.assigned`, `student.read.assigned` → only classes where the
  employee is assigned coach and students actively enrolled in them; restricted DTO (no financial data; medical
  only if `student.medical.read`).

## Every endpoint

1. `@RequirePermission('x.y.z')` guard + service-level scope filter in the query (not after fetching).
2. Validate input with a schema; reject unknown fields.
3. Return DTOs that whitelist fields; sensitive fields need explicit permission.
4. Audit log mutating actions (who, when, branch, before/after diff with sensitive fields masked).
5. Tests: unauthenticated 401, wrong permission 403, other-branch 404, own-branch 2xx.

## Auth

Argon2id password hashing; server-side sessions in httpOnly Secure SameSite=Lax cookies; CSRF token for
state-changing requests; rate-limit login/reset (per IP + per account); TOTP MFA required for roles with
finance/payroll/security permissions (OD-018 confirms); reset tokens single-use, hashed, 30-min expiry.

## Never

Log passwords, tokens, full card data, medical notes; put secrets in the repo or frontend bundle; trust
client-supplied `branch_id` without scope check; use string-concatenated SQL.
