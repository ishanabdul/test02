# Open Decisions

Each item: what is missing, why it matters, recommended default, and whether work is blocked.
**Blocking** = no implementation of the affected rule until decided. Defaults are proposals, not decisions.

| ID | Decision needed | Why it matters | Recommended default | Blocks | Owner |
|---|---|---|---|---|---|
| OD-001 | Provide the approved SRS, Technical Architecture & Implementation Plan, amendments, and sample Excel records | They are the requirements baseline; current SRS is derived from the master prompt only | Share files (repo `docs/source/` for documents; Excel via a private channel, not Git) | Phase 1 sign-off | Owner |
| OD-002 | Confirm the complete current branch list and which branch (if any) acts as head office for overheads | Seed data and expense allocation | Seed the three known locations as sample data; add a `head_office` kind branch for overheads | Seed data only | Owner |
| OD-003 | Confirm technology baseline: Next.js + NestJS + PostgreSQL + Prisma | Fixes stack for all later phases | Approve as proposed (ARCHITECTURE.md ADR-001…006) | Phase 3 | Owner |
| OD-008 | Proration rules for mid-period joins, pauses, cancellations | Invoice amounts | No proration by default; manual adjustment line with reason; optional daily proration per plan | MEM-005 | Owner + accountant |
| OD-009 | Discount rules: sibling discount %, stacking, promotions, who can approve manual discounts | Revenue integrity | Discounts are configured rules; max one automatic + one manual; manual > X% needs manager approval | MEM-002 | Owner + accountant |
| OD-010 | Refund policy (eligibility, notice, fees, method) and approval levels | Financial control | Refund requires approval by a second user with `finance.refund.approve`; amount ≤ paid; method = original | MEM-004, FIN-006 | Owner + accountant |
| OD-011 | VAT: is Red Belt VAT-registered? Which supplies are standard-rated/exempt? Tax invoice format | Invoice layout, tax accounts, FTA compliance | Model tax codes per line; default "no tax" until confirmed by tax adviser | FIN-016 | Owner + tax adviser |
| OD-012 | Rounding method and currency: AED only? | Arithmetic | AED only in v1; round half-up to 2 dp per line | FIN-005 | Accountant |
| OD-013 | Inventory valuation method | COGS/stock value | Weighted average cost | INV-004 | Accountant |
| OD-014 | UAE payroll obligations (WPS SIF, gratuity, leave accrual, MOHRE rules) | Legal compliance | Build components configurable; produce WPS SIF only after adviser confirms format | PAY-007 | Owner + HR/legal adviser |
| OD-015 | Data protection: PDPL applicability, data residency, retention periods, consent for photos (guardian consent for minors' data decided, see OD-015a) | Legal, hosting region | Host in a UAE region; retain financial records ≥ 5 years (confirm); photo consent captured separately | Hosting, retention | Owner + legal |
| OD-016 | Commission rules for staff | Payroll calc | Out of v1 unless rules supplied | PAY-001 (commission) | Owner |
| OD-017 | Hosting provider and budget | Cost, latency, residency | Shortlist: AWS me-central-1 (UAE) vs Azure UAE North; see DEPLOYMENT.md | Phase 11 | Owner |
| OD-018 | MFA policy | Security vs. convenience | Mandatory TOTP for owner, GM, accountant, HR/payroll, admins; optional for others | SEC-007 | Owner |
| OD-019 | Arabic language / RTL required? | i18n architecture & layout | English v1, i18n-ready strings and logical CSS properties so Arabic can follow | NFR-009 | Owner |
| OD-020 | MVP scope for first release | Delivery time | Phases 3–5 core (branches, RBAC, students, guardians, classes, attendance, memberships, invoicing, payments, ledger, core reports) → then payroll, facilities, inventory, CRM | Roadmap | Owner |
| OD-021 | Payment gateway provider | Integration | Choose after shortlist (e.g. providers licensed in UAE); interface built provider-neutral | PGW | Owner |
| OD-022 | WhatsApp Business provider (Meta Cloud API direct or BSP) and email provider | Integration | Meta Cloud API + transactional email service; templates approved by owner | NTF | Owner |
| OD-023 | Revenue recognition: recognise membership fees on invoice or spread over the period (deferred revenue)? | P&L accuracy | Invoice-date recognition for monthly plans; deferred revenue for quarterly/annual, recognised monthly | FIN-011 | Accountant |
| OD-024 | Who may create branches and change branch fee structures? | Governance | Branch create/activate: Owner + GM (org scope). Branch fee override: Branch Manager may propose; GM/Owner approves | BRN-001, BRN-007 | Owner |
| OD-031 | Duplicate detection for students (BR-STU-03): which records count as a possible duplicate, and may a user learn that a match exists at a branch they cannot see? | A missed duplicate splits one child's history; a cross-branch hint reveals that a person is registered elsewhere | Implemented as a warning only (staff can register anyway): same name + date of birth, or same family name + a current guardian's phone. Matches at hidden branches are counted, never shown, and each such answer is written to the audit log. Owner may switch the hint off | STU-007 (warning only, changeable) | Owner |
| OD-032 | Who may record and void rank (belt) awards, and are gradings/exams needed before an award? | Ranks are a record parents and students care about; a wrong award or a missing grading step causes disputes | New permission `rank.award` given to Owner, General Manager and Branch Manager (not coaches or reception yet). Awards are recorded directly, with no grading workflow; mistakes are voided with a reason and stay in history. Owner may give coaches the permission by editing roles | ACT-003 (implemented with this default, changeable) | Owner |
| OD-033 | How far ahead should class sessions be created from a weekly timetable? | Too short and staff must keep extending it; too long and holiday changes mean cancelling many sessions | Sessions are created 8 weeks ahead when a weekly slot is added; staff can extend up to 26 weeks ahead at a time. No automatic monthly extension yet (would be a scheduled job) | CLS-002 (implemented with this default, changeable) | Owner |
| OD-034 | When a class's coach changes, which sessions change, and who may coach a class? | Wrong coach on a register affects attendance and later per-class pay | A coach change applies to every upcoming session; sessions already started or finished keep their coach. A coach must have a current assignment at the class's branch. A coach can never be booked into two sessions at the same time, at any branch | CLS-001, CLS-006 (implemented with this default, changeable) | Owner |
| OD-035 | Should guardians be told automatically when a session is cancelled or moved? | Parents arriving for a cancelled class | Not yet: cancel and reschedule record the reason and keep the original session; messages come with the notifications module (NTF) and will need your approval of wording and channel | CLS-003 (notification part waits for NTF) | Owner |
| OD-036 | Can a student be enrolled at a branch other than the one they are registered at? | Seeing a student's record from another branch exposes guardian and medical details there | Not yet: a student enrols only in programmes of their registered branch. Moving or sharing students between branches will need a decision on what the other branch may see | CLS-004 (implemented with this default) | Owner |
| OD-037 | When a place frees up in a full class, who gets it? | Fairness to waiting families; staff workload | Staff choose: the waiting list is shown in the order people joined, and staff place someone by hand. Nothing is offered or placed automatically, and no message is sent | CLS-004 (implemented with this default) | Owner |
| OD-038 | Can reception fill in a register after the day, and may coaches correct? | Forgotten registers; trust in attendance figures | Reception (attendance.write) may still fill in marks nobody recorded; changing an existing mark after the day is a correction with a reason, by managers (attendance.correct). Coaches work only on the day of their own sessions. Registers open on the session's day, not before | ATT-001, ATT-003 (implemented with this default, extends OD-006) | Owner |
| OD-039 | Membership pauses: who may pause, how long, how often, and does a pause push the end date out? | Families who travel; revenue and fairness | Staff with enrolment.write (reception, managers) pause from a date with a reason and resume on a date; the paused days are added to the end date. No limit on length or number of pauses yet; no fee or proration for pauses (OD-008) | MEM-003 (implemented with this default, changeable) | Owner |
| OD-040 | Cancelling and renewing memberships | Refunds and money owed depend on it | Cancel sets the last covered day (any day from the day before it starts to its end) with a reason; nothing is refunded or invoiced here (OD-010, Phase 5). Renewal starts the day after the current one ends, on the same or another plan, once per membership; a paused membership must be resumed first. The registration fee is recorded only on the first sale, not on renewals. An enrolment cannot be ended while a membership runs past the end date: staff cancel the membership first | MEM-003 (implemented with this default, changeable) | Owner + accountant |
| OD-041 | Membership plans: who sets them, are they per branch or organisation-wide, and are there class-pack (per-session) plans? | Price lists per branch; plan types | Plans are set by fee.manage holders (Owner, GM, Accountant; branch-scoped holders for their own branch only; organisation-wide plans need organisation-wide fee.manage). A plan is organisation-wide or for one branch, optionally for one programme, and lasts a whole number of months (1 to 36). The price is fixed on each membership when sold; changing a plan later never changes memberships already sold. Class packs (e.g. 10 sessions) are not supported yet | MEM-001 (implemented with this default, changeable) | Owner |

## Conflicts between sources

| ID | Conflict | Impact | Recommendation |
|---|---|---|---|
| CF-001 | MB lists 7 roles; MP §8 lists 9 (adds HR/Payroll, Inventory Administrator) | Role catalogue | Use MP's 9 as default role templates; roles are configurable anyway |
| CF-002 | MP §6.13 "external bookings where authorised" vs. "no separate portals" | External bookers have no login | External bookings entered by staff on the customer's behalf; no public booking page in v1 |

## Decided

_(Move items here with date and decision-maker when answered.)_

| ID | Decision | Decided | Applies to | Decided by |
|---|---|---|---|---|
| OD-025 | Branch code and currency are fixed after creation (stricter than BR-BRN-04; can be relaxed once finance exists) | 2026-12-12 | BRN-002 | Owner |
| OD-026 | Branch managers may assign only employees they can already see; organisation-wide HR may assign anyone | 2026-12-12 | BRN-004 | Owner |
| OD-027 | The nine system roles are read-only; customise by creating custom roles (editable, may start empty) | 2026-12-12 | SEC-001 | Owner |
| OD-028 | Administrators cannot disable, reset or revoke roles on their own account; another administrator must. Own password via change-password | 2026-12-12 | SEC-002 | Owner |
| OD-029 | Staff assigned to an inactive branch keep access to read and correct its history; no new assignments there | 2026-12-12 | BRN-003 | Owner |
| OD-030 | Lock an account for 15 minutes after 5 consecutive failed logins; local deny-list of common passwords | 2026-12-12 | SEC-007 | Owner |
| OD-004 | Student ID: `RB-` + 6-digit sequence, organisation-wide (students can span branches) | 2026-12-14 | STU-001 | Owner (accepted recommended default) |
| OD-005 | Rank/belt history per student per activity is in release 1; grading fees later as invoice lines (finance, Phase 5) | 2026-12-14 | ACT-003 | Owner (accepted recommended default) |
| OD-006 | Coaches may edit attendance until 23:59 same day (branch time zone); afterwards a receptionist/manager correction with reason | 2026-12-14 | ATT-003 | Owner (accepted recommended default) |
| OD-007 | Attendance outside a student's enrolled class is allowed only as a "make-up", recorded by a user with receptionist-level permission | 2026-12-14 | ATT-001 | Owner (accepted recommended default) |
| OD-015a | Guardian consent for storing a minor's data is captured explicitly (who, when) before the record is complete | 2026-12-14 | STU, GRD | Owner (accepted recommended default) |

Note on OD-030: approval covers the lockout and the local deny-list. The external breached-password
check is **not** enabled; it would be a separate approval for an outside service.
