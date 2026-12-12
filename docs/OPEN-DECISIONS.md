# Open Decisions

Each item: what is missing, why it matters, recommended default, and whether work is blocked.
**Blocking** = no implementation of the affected rule until decided. Defaults are proposals, not decisions.

| ID | Decision needed | Why it matters | Recommended default | Blocks | Owner |
|---|---|---|---|---|---|
| OD-001 | Provide the approved SRS, Technical Architecture & Implementation Plan, amendments, and sample Excel records | They are the requirements baseline; current SRS is derived from the master prompt only | Share files (repo `docs/source/` for documents; Excel via a private channel, not Git) | Phase 1 sign-off | Owner |
| OD-002 | Confirm the complete current branch list and which branch (if any) acts as head office for overheads | Seed data and expense allocation | Seed the three known locations as sample data; add a `head_office` kind branch for overheads | Seed data only | Owner |
| OD-003 | Confirm technology baseline: Next.js + NestJS + PostgreSQL + Prisma | Fixes stack for all later phases | Approve as proposed (ARCHITECTURE.md ADR-001…006) | Phase 3 | Owner |
| OD-004 | Student ID format | Printed on cards/invoices | `RB-` + 6-digit sequence, organisation-wide (not per branch, since students span branches) | STU-001 | Owner |
| OD-005 | Rank/belt progression and gradings in scope? | Data model for ranks, grading events, fees | Include rank history per activity in release 1; grading fees as invoice lines | ACT-003 | Owner |
| OD-006 | Attendance edit window for coaches | Integrity vs. convenience | Coaches may edit until 23:59 same day (branch time); afterwards receptionist/manager correction with reason | ATT-003 | Owner |
| OD-007 | Do students receive attendance for classes outside their enrolled programme (drop-ins, make-ups)? | Validation rule | Allowed only as "make-up" with receptionist permission | ATT-001 | Owner |
| OD-008 | Proration rules for mid-period joins, pauses, cancellations | Invoice amounts | No proration by default; manual adjustment line with reason; optional daily proration per plan | MEM-005 | Owner + accountant |
| OD-009 | Discount rules: sibling discount %, stacking, promotions, who can approve manual discounts | Revenue integrity | Discounts are configured rules; max one automatic + one manual; manual > X% needs manager approval | MEM-002 | Owner + accountant |
| OD-010 | Refund policy (eligibility, notice, fees, method) and approval levels | Financial control | Refund requires approval by a second user with `finance.refund.approve`; amount ≤ paid; method = original | MEM-004, FIN-006 | Owner + accountant |
| OD-011 | VAT: is Red Belt VAT-registered? Which supplies are standard-rated/exempt? Tax invoice format | Invoice layout, tax accounts, FTA compliance | Model tax codes per line; default "no tax" until confirmed by tax adviser | FIN-016 | Owner + tax adviser |
| OD-012 | Rounding method and currency: AED only? | Arithmetic | AED only in v1; round half-up to 2 dp per line | FIN-005 | Accountant |
| OD-013 | Inventory valuation method | COGS/stock value | Weighted average cost | INV-004 | Accountant |
| OD-014 | UAE payroll obligations (WPS SIF, gratuity, leave accrual, MOHRE rules) | Legal compliance | Build components configurable; produce WPS SIF only after adviser confirms format | PAY-007 | Owner + HR/legal adviser |
| OD-015 | Data protection: PDPL applicability, data residency, retention periods, consent for minors' data and photos | Legal, hosting region | Host in a UAE region; retain financial records ≥ 5 years (confirm); explicit guardian consent captured | Hosting, STU | Owner + legal |
| OD-016 | Commission rules for staff | Payroll calc | Out of v1 unless rules supplied | PAY-001 (commission) | Owner |
| OD-017 | Hosting provider and budget | Cost, latency, residency | Shortlist: AWS me-central-1 (UAE) vs Azure UAE North; see DEPLOYMENT.md | Phase 11 | Owner |
| OD-018 | MFA policy | Security vs. convenience | Mandatory TOTP for owner, GM, accountant, HR/payroll, admins; optional for others | SEC-007 | Owner |
| OD-019 | Arabic language / RTL required? | i18n architecture & layout | English v1, i18n-ready strings and logical CSS properties so Arabic can follow | NFR-009 | Owner |
| OD-020 | MVP scope for first release | Delivery time | Phases 3–5 core (branches, RBAC, students, guardians, classes, attendance, memberships, invoicing, payments, ledger, core reports) → then payroll, facilities, inventory, CRM | Roadmap | Owner |
| OD-021 | Payment gateway provider | Integration | Choose after shortlist (e.g. providers licensed in UAE); interface built provider-neutral | PGW | Owner |
| OD-022 | WhatsApp Business provider (Meta Cloud API direct or BSP) and email provider | Integration | Meta Cloud API + transactional email service; templates approved by owner | NTF | Owner |
| OD-023 | Revenue recognition: recognise membership fees on invoice or spread over the period (deferred revenue)? | P&L accuracy | Invoice-date recognition for monthly plans; deferred revenue for quarterly/annual, recognised monthly | FIN-011 | Accountant |
| OD-024 | Who may create branches and change branch fee structures? | Governance | Branch create/activate: Owner + GM (org scope). Branch fee override: Branch Manager may propose; GM/Owner approves | BRN-001, BRN-007 | Owner |
| OD-025 | May a branch's code or currency change after creation? | Codes appear on documents; currency on every amount | **Implemented default (reversible):** both fixed after creation. Stricter than BR-BRN-04 (fixed after first financial document); can relax once finance exists | BRN-002 | Owner |
| OD-026 | Who may add an existing employee to another branch? | Exposes the employee's details to that branch | **Implemented default:** branch managers may assign only employees they can already see (current or past assignment in their scope); organisation-wide HR may assign anyone | BRN-004 | Owner |
| OD-027 | May the built-in role templates be edited? | A mistake could lock everyone out | **Implemented default:** the nine system roles are read-only; customise by creating a custom role. Custom roles are editable and may start empty | SEC-001 | Owner |
| OD-028 | May administrators change their own account (disable, reset, revoke own roles)? | Self-lockout; separation of duties | **Implemented default:** no; another administrator must do it. Own password via change-password | SEC-002 | Owner |
| OD-029 | Do staff assigned to an inactive branch keep access to its records? | History must stay reachable | **Implemented default:** yes for reading and correcting history; no new assignments at an inactive branch (BR-BRN-03). Per-module rules (e.g. no new invoices) arrive with each module | BRN-003 | Owner |
| OD-030 | Account lockout and breached-password check | Brute force vs. denial of service; breached check needs an external service | **Implemented default:** lock 15 min after 5 consecutive failures; local deny-list of common passwords. A k-anonymity breached-password API (sends only a hash prefix) needs owner approval as an external service | SEC-007 | Owner |

## Conflicts between sources

| ID | Conflict | Impact | Recommendation |
|---|---|---|---|
| CF-001 | MB lists 7 roles; MP §8 lists 9 (adds HR/Payroll, Inventory Administrator) | Role catalogue | Use MP's 9 as default role templates; roles are configurable anyway |
| CF-002 | MP §6.13 "external bookings where authorised" vs. "no separate portals" | External bookers have no login | External bookings entered by staff on the customer's behalf; no public booking page in v1 |

## Decided

_(Move items here with date and decision-maker when answered.)_
