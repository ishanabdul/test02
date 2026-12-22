# Security Model

## 1. Data classification
| Class | Examples | Controls |
|---|---|---|
| Restricted | Medical/safety notes, HR sensitive (passport, visa, IBAN), payroll, passwords/MFA secrets | Separate tables, dedicated permissions, field-level encryption for secrets/IBAN, never logged, export audited |
| Confidential | Student/guardian PII, minors' photos, invoices, payments, ledger | Branch scope + permission, audit on export |
| Internal | Schedules, programmes, facilities | Authenticated users with permission |

## 2. Authentication
- Email + password (Argon2id, memory ≥ 64 MB, per-hash salt); minimum 12 chars, breached-password check
  (k-anonymity range API or local list) — no forced periodic rotation.
- TOTP MFA mandatory for privileged permissions (OD-018). Recovery codes hashed.
- Server-side sessions: 12 h absolute, 30 min idle for privileged roles, 8 h idle otherwise; rotation on
  login and privilege change; revoke all on password change.
- Reset: single-use token (hashed in DB), 30 min expiry, generic responses (no account enumeration).
- Rate limits: login 5/min per account + 20/min per IP with progressive delay; reset 3/hour per account.

## 3. Authorisation (RBAC + branch scope)
- Permission strings `module.resource.action`; catalogue in `packages/shared/permissions.ts`.
- Roles = named permission sets stored in DB (seeded templates for the nine roles; editable).
- `role_assignments.branch_id NULL` → organisation-wide (includes future branches); otherwise that branch.
- Organisation-only permissions are ignored at branch scope: `branch.create`, `branch.activate`,
  `security.*`, `finance.period.close|reopen`, `finance.coa.manage`, `inventory.catalogue.manage`.
- Coach narrowing: `*.assigned` permissions restrict to `class_coaches` links.
- Enforcement points: (1) Nest guard checks the permission exists somewhere; (2) service checks it at the
  target branch; (3) repository adds `branch_id = ANY(:ids)`; (4) Postgres RLS. Tests cover each.
- Maker–checker for refunds, write-offs, payroll approval, import approval, period close (OD-010).

### Default role templates (summary)
| Role | Scope | Highlights |
|---|---|---|
| Owner / Director | Org | Everything incl. security admin |
| General Manager | Org (assigned) | Operations + finance read/approve; no security admin unless granted |
| Branch Manager | Branch | Students, classes, attendance, branch finance ops, staff assignment at branch, reports |
| Receptionist | Branch | Register/enrol, attendance, invoices, payments, bookings, stock issue |
| Coach / Instructor | Branch | Assigned classes, attendance for them, limited student view |
| Accountant | Org or branch | Finance full; no HR sensitive, no security |
| HR / Payroll | Org | Employees, leave, payroll; no finance posting except via payroll finalisation |
| Inventory Administrator | Org or branch | Items, suppliers, purchases, movements, transfers |
| Auditor | As assigned | Read-only incl. audit log; no exports of restricted data unless granted |

## 4. Application security controls (OWASP Top 10 2021 mapping)
| Risk | Control |
|---|---|
| A01 Broken access control | §3 four-layer enforcement; 404 for out-of-scope; automated permission matrix tests |
| A02 Cryptographic failures | TLS 1.2+; HSTS; Argon2id; AES-256-GCM field encryption with KMS-managed keys |
| A03 Injection | Prisma parameterisation; `$queryRaw` tagged templates only; zod validation; no dynamic SQL identifiers from input |
| A04 Insecure design | Threat model per module at design gate; maker–checker; idempotency |
| A05 Misconfiguration | Hardened headers, CSP without `unsafe-inline` scripts; no stack traces in prod; IaC-reviewed config |
| A06 Vulnerable components | `pnpm audit` + Dependabot/Renovate in CI; lockfile committed |
| A07 Auth failures | §2 |
| A08 Integrity failures | Signed webhooks; CI pipeline with protected branches; SBOM |
| A09 Logging failures | Audit log + security events (failed logins, permission denials) alerting |
| A10 SSRF | No user-supplied URLs fetched; outbound allow-list for providers |

## 5. Files
Uploads to private bucket via pre-signed URLs; size/type allow-list (PDF, JPG, PNG, XLSX); content-type
sniffing; malware scan hook before availability; downloads via short-lived signed URLs after permission check.

## 6. Secrets
Per-environment secrets in the cloud secrets manager; injected at runtime; never in repo, images or
frontend bundles. `.env.example` lists names only. Rotation procedure in DEPLOYMENT.md.

## 7. Logging & privacy
pino with redaction paths (`password`, `token`, `authorization`, `cookie`, `medical*`, `iban`, `emiratesId`).
Audit log stores before/after with restricted fields masked. Retention per OD-015.

## 8. Security testing before release
Permission matrix suite; OWASP ZAP baseline scan on staging; dependency audit; manual review of auth,
finance and payroll flows; `/security-review` on each PR. Findings tracked in DEFECT-REGISTER.

**2026-12-18, Phase 10 review of the whole branch:** no high-confidence findings. Checked: deny-by-default
guard and permission declaration on every route; session tokens (256-bit, hashed at rest, idle and absolute
expiry); CSRF token bound to the session plus Origin check; role grants limited to permissions the granter
holds organisation-wide; branch scope in services and RLS; raw SQL uses only constant identifiers; payment
webhook (HMAC-SHA256, 5-minute tolerance, unique event id, amount and currency match, acts with a
branch-limited context); CSV exports guard against spreadsheet formulas; no raw HTML rendering in the web app;
`pnpm audit --prod` clean. Still required before go-live: ZAP baseline on staging, real provider adapters reviewed.
