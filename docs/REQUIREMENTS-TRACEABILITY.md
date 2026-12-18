# Requirements Traceability

Links every SRS requirement to design, implementation and tests. Update in the same commit as the code/tests.

Status: `Designed` (documented, not built) · `Prototyped` (static screen) · `In progress` · `Implemented` · `Verified` (tests executed and passing).

| ID | Requirement (short) | Design | Implementation | Tests | Status |
|---|---|---|---|---|---|
| BRN-001 | Authorised admins create branches with code, name, address, contact, t | ARCHITECTURE §4, DATABASE §3.1 | apps/api/src/branches | branches.int: create, duplicate code, new branch covered by org roles; e2e phase3: create branch in UI | Verified |
| BRN-002 | Edit branch details; changes audited. | ARCHITECTURE §4, DATABASE §3.1 | apps/api/src/branches | branches.int: If-Match 428/412, audit entry; e2e: edit with If-Match | Verified |
| BRN-003 | Activate/deactivate a branch with reason; deactivation never deletes d | ARCHITECTURE §4, DATABASE §3.1 | apps/api/src/branches; migration 0200 (no-delete trigger, CHECK) | branches.int: deactivate/activate, history kept; rls.int: delete blocked; e2e: deactivate needs reason + name, history kept, assignments blocked | Verified |
| BRN-004 | Assign branch managers, receptionists, coaches and other employees thr | ARCHITECTURE §4, DATABASE §3.1 | apps/api/src/staff | staff-users-audit.int: multi-branch, end with history, manager flag; e2e: add employee, make manager | Verified |
| BRN-005 | Configure activities/programmes offered per branch. | ARCHITECTURE §4, DATABASE §3.1 | — | — | Designed |
| BRN-006 | Configure facilities per branch. | ARCHITECTURE §4, DATABASE §3.1 | — | — | Designed |
| BRN-007 | Configure branch-level fee structures where authorised (overrides orga | ARCHITECTURE §4, DATABASE §3.1 | — | — | Designed |
| BRN-008 | Branch reports, selected-branch comparison and consolidated reports. | ARCHITECTURE §4, DATABASE §3.1 | — | — | Designed |
| BRN-009 | No code change needed to open a branch: no hardcoded branch count, nam | ARCHITECTURE §4, DATABASE §3.1 | AccessContext (no branch constants); seed sample data only | random branch counts in every integration suite; e2e: new branch opened through the UI | Verified |
| SEC-001 | Configurable role-based permissions covering view, create, edit, appro | SECURITY §2–4, DATABASE §3.2 | packages/shared/permissions.ts; roles table; users.service | route-guards.test; permission-matrix.int | Verified |
| SEC-002 | Role assignments are organisation-wide or per branch; a user may hold  | SECURITY §2–4, DATABASE §3.2 | role_assignments (NULL branch = org-wide); access-context.ts | access-context.test; auth.int /auth/me | Verified |
| SEC-003 | Branch scope enforced in backend services and database queries; fronte | SECURITY §2–4, DATABASE §3.2 | auth.guard + services + branchWhere + RLS (migration 0200) | permission-matrix.int (cross-branch per endpoint); rls.int; e2e: branch-scoped user sees one branch, other branch URL denied | Verified |
| SEC-004 | Coaches access only assigned classes and permitted student information | SECURITY §2–4, DATABASE §3.2 | — | — | Designed |
| SEC-005 | Accountants do not automatically receive HR or administration access. | SECURITY §2–4, DATABASE §3.2 | — | — | Designed |
| SEC-006 | Auditor: read-only within authorised scope. | SECURITY §2–4, DATABASE §3.2 | auditor role template (read-only permissions) | staff-users-audit.int audit scoping | In progress |
| SEC-007 | Secure authentication: hashed passwords, session management, secure re | SECURITY §2–4, DATABASE §3.2 | apps/api/src/auth (Argon2id, sessions, lockout, CSRF); MFA pending OD-018 | auth-primitives.test; auth.int | In progress |
| SEC-008 | Audit log of all create/update/approve/finalise/export actions with us | SECURITY §2–4, DATABASE §3.2 | audit_log (append-only trigger, no UPDATE/DELETE grant); audit.service | rls.int; staff-users-audit.int; e2e: audit viewer shows actor, reason, diff | In progress |
| SEC-009 | Medical/safety, HR, payroll and financial data restricted by dedicated | SECURITY §2–4, DATABASE §3.2 | — | — | Designed |
| SEC-010 | OWASP Top 10 controls (input validation, output encoding, CSRF, header | SECURITY §2–4, DATABASE §3.2 | zod validation, problem+json, helmet, CSRF, Origin check, parameterised SQL lint | auth.int; problem-filter.test | In progress |
| STU-001 | Create student records with unique, human-readable student ID. | DATABASE §3.3 | — | — | Prototyped |
| STU-002 | Profile: name, DOB, gender, contact, address, photo, notes, documents. | DATABASE §3.3 | — | — | Prototyped |
| STU-003 | Emergency contacts. | DATABASE §3.3 | — | — | Designed |
| STU-004 | Medical and safety information with restricted access. | DATABASE §3.3 | — | — | Designed |
| STU-005 | Enrolments per branch × programme; a student may hold enrolments at se | DATABASE §3.3 | — | — | Designed |
| STU-006 | Attendance history, fee history, registration and withdrawal history o | DATABASE §3.3 | — | — | Designed |
| STU-007 | Duplicate detection on create/import. | DATABASE §3.3 | — | — | Designed |
| STU-008 | Controlled merge of duplicate records (authorised, audited, reversible | DATABASE §3.3 | — | — | Designed |
| GRD-001 | Guardians stored separately from students; many students per guardian; | DATABASE §3.3 | — | — | Designed |
| GRD-002 | Relationship flags per link: primary contact, billing contact, emergen | DATABASE §3.3 | — | — | Designed |
| GRD-003 | No parent portal. | DATABASE §3.3 | — | — | Designed |
| ACT-001 | Configurable activities (initial list: Karate, Taekwondo, Kung Fu, Kal | DATABASE §3.4 | catalogue.service, seed.ts | catalogue.int, permission-matrix.int | Implemented (API) |
| ACT-002 | Programmes, levels, age groups, class types, skill categories configur | DATABASE §3.4 | catalogue.service (programmes, levels, age groups) | catalogue.int, permission-matrix.int, rls.int | Partial: class types and skill categories not yet |
| ACT-003 | Rank/grade progression per activity (e.g. belts) | DATABASE §3.4, OD-032 | catalogue.service (ranks) | catalogue.int, permission-matrix.int | Implemented (API) |
| CLS-001 | Create classes with branch, programme, coach(es), facility, capacity. | DATABASE §3.5, OD-034 | classes.service | classes.int, permission-matrix.int | Implemented (API) |
| CLS-002 | Recurring schedules and one-time classes; sessions generated from sche | DATABASE §3.5, OD-033 | classes.service (schedules, generate, one-off) | classes.int | Implemented (API) |
| CLS-003 | Cancel and reschedule sessions with reason; notify affected guardians  | DATABASE §3.5, OD-035 | classes.service (cancel, reschedule); integrations/messages.service notifyCancellation; "Tell guardians" on /sessions/{id} | classes.int, integrations.int, permission-matrix.int | Implemented (messages in test mode, OD-046) |
| CLS-004 | Enrol students into classes within capacity; waiting list when full. | DATABASE §3.5, OD-036, OD-037 | enrolments.service; student profile "Programmes and classes", class page "Students" card | attendance.int, permission-matrix.int, e2e phase4-zattendance | Implemented |
| CLS-005 | Coach availability. | DATABASE §3.5 | — | — | Designed |
| CLS-006 | Conflict detection preventing coach, facility and class double-booking | DATABASE §3.5 | migration 20261214000300 (exclusion constraints), classes.service | classes.int, rls.int | Implemented (API) |
| ATT-001 | Record attendance per session: present, absent, late, excused. | DATABASE §3.6, OD-007, OD-038 | attendance.service; /sessions/{id} register | attendance.int, e2e phase4-zattendance | Implemented |
| ATT-002 | Class register with bulk entry. | DATABASE §3.6 | attendance.service (bulk PUT); register "Mark the rest present" | attendance.int, e2e phase4-zattendance | Implemented |
| ATT-003 | Corrections with mandatory reason; user + timestamp tracked; history k | OD-006, OD-038 | attendance.service (edit history, corrections); register Correct dialog and change history | attendance.int, e2e phase4-zattendance | Implemented |
| ATT-004 | Duplicate attendance entries prevented. | DATABASE §3.6 | unique (session, student) | attendance.int, rls.int | Implemented |
| ATT-005 | Restrictions: coaches → assigned classes; receptionists → authorised b | OD-006 | attendance.service (assigned coaches, branch scope) | attendance.int, permission-matrix.int | Implemented (API) |
| ATT-006 | Attendance reports and history. | — | GET /students/:id/attendance | attendance.int | Partial: per-student history; reports later |
| ATT-007 | PWA offline attendance: view cached schedules/class lists, record offl | DATABASE §3.6, ARCHITECTURE §6 | attendance.service (offline-pack, sync, sync-reviews); migration 20261217000200; /offline page, public/sw.js, src/lib/offline-store.ts; /attendance-reviews | attendance-sync.int, permission-matrix.int, e2e phase4-zoffline | Implemented |
| ATT-008 | Offline mode excludes all financial, refund, payroll and approval acti | DATABASE §3.6, ARCHITECTURE §6 | sw.js caches only /offline and static files, never API responses; offline pack holds attendance only; sign-out clears the device store | e2e phase4-zoffline, attendance-sync.int | Implemented |
| MEM-001 | Membership plans (monthly, quarterly, annual, as configured), registra | DATABASE §3.7 | apps/api/src/memberships (plans per branch or organisation-wide, price and registration fee as NUMERIC with currency); /membership-plans | memberships.int, permission-matrix.int, rls.int, e2e phase4-zmemberships | Implemented (class-count plans; invoiced from Phase 5) |
| MEM-002 | Discounts, sibling discounts, promotions — rules Open (OD-009). | DATABASE §3.7 | — | — | Designed |
| MEM-003 | Pause, suspension, renewal, expiry, cancellation lifecycle. | DATABASE §3.7 | memberships.service: sell, pause, resume, cancel, renew; append-only membership_events; overlap exclusion constraint (OD-039, OD-040) | memberships.int, e2e phase4-zmemberships | Implemented (expiry is by end date; suspension = pause) |
| MEM-004 | Refund rules — Open (OD-010). | DATABASE §3.7 | — | — | Designed |
| MEM-005 | Proration — Open (OD-008). | DATABASE §3.7 | — | — | Designed |
| MEM-006 | Outstanding balances and fee reminders. | DATABASE §3.7 | — | — | Designed |
| CRM-001 | Enquiries with lead source, branch, activity interest, assigned employ | DATABASE §3.8 | — | — | Designed |
| CRM-002 | Trial classes, follow-ups, reminders, lead history. | DATABASE §3.8 | — | — | Designed |
| CRM-003 | Convert enquiry to student + guardian + enrolment without retyping. | DATABASE §3.8 | — | — | Designed |
| CRM-004 | Lost-lead reasons and conversion reports. | DATABASE §3.8 | — | — | Designed |
| FIN-001 | Configurable chart of accounts. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/finance.service.ts (accounts; system accounts cannot be switched off); /finance/settings | finance.int, permission-matrix.int, e2e phase5-finance | Implemented |
| FIN-002 | Double-entry journals; posted journals must balance. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/ledger.ts post(); deferred balance triggers in migration 20261218000100 | finance.int (every journal balances) | Implemented |
| FIN-003 | Transactional posting. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/billing.service.ts (posting in the same transaction as the document) | finance.int | Implemented |
| FIN-004 | Posted transactions immutable; corrections by reversal/adjustment. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/ledger.ts reverse(); guard triggers, forbid_update/forbid_delete | finance.int (database refuses changes) | Implemented |
| FIN-005 | Student invoices, receipts, payment allocation, credit notes. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/billing.service.ts invoices, receipts, allocation, credit; /students/{id} account card, /invoices/{id} | finance.int, permission-matrix.int, e2e phase5-finance | Implemented (no credit notes yet) |
| FIN-006 | Refunds with authorisation. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/billing.service.ts requestRefund/decideRefund (second approver); /finance refunds tab | finance.int, permission-matrix.int, e2e phase5-finance | Implemented |
| FIN-007 | Expenses, suppliers, accounts payable. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/billing.service.ts expenses; /finance expenses tab | finance.int, permission-matrix.int, e2e phase5-finance | Partial (no suppliers or payables) |
| FIN-008 | Bank and cash accounts; cash reconciliation. | DATABASE §3.9, redbelt-finance | Cash, card, bank transfer and cheque accounts in the chart | finance.int | Partial (no reconciliation) |
| FIN-009 | Accounting periods; closed periods protected. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/finance.service.ts setPeriod; journal_entries_guard (migrations 20261218000100, 20261218000200) | finance.int | Implemented |
| FIN-010 | Branch accounting dimension on every ledger line. | DATABASE §3.9, redbelt-finance | journal_lines.branch_id on every line | finance.int, rls.int | Implemented |
| FIN-011 | Trial balance, P&L, balance sheet, cash flow; reconcile to ledger. | DATABASE §3.9, redbelt-finance | apps/api/src/finance/finance.service.ts summary, trialBalance, receivables; /finance overview | finance.int, e2e phase5-finance | Partial (no P&L/balance sheet/cash flow screens) |
| FIN-012 | Duplicate payment prevention. | DATABASE §3.9, redbelt-finance | Idempotency-Key on POST /students/{id}/payments (unique key) | finance.int | Implemented |
| FIN-013 | Every financial action auditable; original references retained. | DATABASE §3.9, redbelt-finance | audit log on every finance action; numbered documents kept | finance.int | Implemented |
| FIN-014 | Controlled Excel import/export of financial data. | DATABASE §3.9, redbelt-finance | — | — | Designed |
| FIN-015 | Provider-neutral accounting software export adapter. | DATABASE §3.9, redbelt-finance | — | — | Designed |
| FIN-016 | VAT handling — Open (OD-011). | DATABASE §3.9, redbelt-finance | finance_settings VAT registered/rate/inclusive/TRN; tax invoice when on (OD-043) | finance.int, e2e phase5-finance | Implemented as a setting (OD-011 open) |
| PGW-001 | Provider-independent interface: initiate, status, refund. | ARCHITECTURE §7 | apps/api/src/integrations/ports.ts PaymentGateway; adapters.ts SandboxGateway (test only); online-payments.service | integrations.int, e2e phase8 | Implemented with test gateway only (provider OD-021; no online refunds yet) |
| PGW-002 | Webhooks with signature verification, idempotency, replay protection. | ARCHITECTURE §7 | apps/api/src/integrations/adapters.ts HMAC + 5-minute tolerance; webhook_events unique per event id; POST /webhooks/payments/:provider | integrations.int (forged, stale, replayed) | Implemented |
| PGW-003 | Payment success only from verified server-side confirmation, never bro | ARCHITECTURE §7 | apps/api/src/integrations/online-payments.service handleWebhook; checkout page records nothing | integrations.int, e2e phase8 | Implemented |
| PGW-004 | Pending/failed payment handling; reconciliation with settlement report | ARCHITECTURE §7 | payment_intents status (pending, succeeded, failed, cancelled) with DB guard | integrations.int | Partial: no settlement reconciliation until a provider is chosen |
| HR-001 | Employee and coach profiles, employment info, status, emergency contac | DATABASE §3.10 | — | — | Designed |
| HR-002 | Branch assignments (multi-branch), activities and qualifications. | DATABASE §3.10 | — | — | Designed |
| HR-003 | Availability and class allocations. | DATABASE §3.10 | — | — | Designed |
| HR-004 | Leave and staff attendance. | DATABASE §3.10 | apps/api/src/payroll/payroll.service.ts leave requests (second person approves); /staff/{id} leave card | payroll.int, permission-matrix.int, e2e phase6-payroll | Implemented (leave only; no staff clock-in) |
| HR-005 | Sensitive HR information restricted. | DATABASE §3.10 | — | — | Designed |
| PAY-001 | Compensation: fixed monthly, hourly, per-class, commission, allowances | DATABASE §3.11, redbelt-payroll | packages/shared/src/payroll.ts; apps/api/src/payroll/payroll.service.ts pay rates; /staff/{id} pay card | payroll.test (unit), payroll.int, e2e phase6-payroll | Implemented (no commission rules, OD-016) |
| PAY-002 | Workflow Draft → Review → Approval → Finalisation → Payslip. | DATABASE §3.11, redbelt-payroll | apps/api/src/payroll/payroll.service.ts transitions + payroll_runs status trigger; /payroll/{id} | payroll.int, e2e phase6-payroll | Implemented |
| PAY-003 | Finalised payroll immutable. | DATABASE §3.11, redbelt-payroll | payroll_lines/payroll_runs triggers (migration 20261218000300) | payroll.int | Implemented |
| PAY-004 | Payslips, salary history, payroll reports. | DATABASE §3.11, redbelt-payroll | /payroll/{id}/payslips/{employeeId}; pay rate history on /staff/{id} | payroll.int, e2e phase6-payroll | Implemented (no payroll reports export) |
| PAY-005 | Payroll cost allocated to branches. | DATABASE §3.11, redbelt-payroll | splitByWeight in packages/shared/src/payroll.ts | payroll.test (unit), payroll.int | Implemented (by days assigned, OD-044) |
| PAY-006 | Journal integration. | DATABASE §3.11, redbelt-payroll | apps/api/src/payroll/payroll.service.ts finalise (salaries / salaries payable) and pay | payroll.int | Implemented |
| PAY-007 | WPS / statutory compliance — requires adviser confirmation (OD-014). | DATABASE §3.11, redbelt-payroll | — | — | Designed |
| FAC-001 | Facilities/courts per branch; bookable slots. | DATABASE §3.12 | facilities (Phase 4) + apps/api/src/facilities/bookings.service.ts; /bookings | facilities-inventory.int, e2e phase7 | Implemented |
| FAC-002 | Internal and authorised external bookings, pricing, cancellations. | DATABASE §3.12 | bookings.service.ts create/update/cancel (price recorded, not invoiced, OD-045) | facilities-inventory.int, permission-matrix.int, e2e phase7 | Implemented (no invoicing of bookings, OD-045) |
| FAC-003 | Coach/referee allocation to bookings. | DATABASE §3.12 | bookings.service.ts checkCoach (branch-local day) | facilities-inventory.int | Implemented (API only) |
| FAC-004 | Conflict prevention (no overlapping bookings). | DATABASE §3.12 | facility_bookings gist exclusion + class-session triggers (migration 20261218000400) | facilities-inventory.int, e2e phase7 | Implemented |
| INV-001 | Items, categories, suppliers. | DATABASE §3.13 | apps/api/src/inventory/inventory.service.ts catalogue; /inventory | facilities-inventory.int, e2e phase7 | Implemented (suppliers via API only) |
| INV-002 | Purchases, receipts, issues, adjustments, transfers between branches. | DATABASE §3.13 | inventory.service.ts receive/adjust/transfer/sell, posted to the ledger | facilities-inventory.int, permission-matrix.int, e2e phase7 | Implemented (no purchase orders) |
| INV-003 | Branch-level stock from an append-only movement ledger. | DATABASE §3.13 | stock_movements (append-only, never negative) | facilities-inventory.int | Implemented |
| INV-004 | Reorder levels; valuation (method Open OD-013). | DATABASE §3.13 | weighted average cost in inventory.service.ts costOut; Low badge on /inventory | facilities-inventory.int, e2e phase7 | Implemented (weighted average default, OD-013) |
| NTF-001 | Integration-ready WhatsApp (official API) and email services with temp | ARCHITECTURE §7 | apps/api/src/integrations/ports.ts MessageChannel; LogMessageChannel (test only); templates.ts | integrations.int, e2e phase8 | Implemented with test adapter only (providers OD-022) |
| NTF-002 | Fee reminders, admission follow-ups, class, attendance, booking, payme | ARCHITECTURE §7 | fee reminder, membership ending, class cancelled | integrations.int, e2e phase8 | Partial: no admission, attendance, booking or automatic messages yet |
| NTF-003 | Opt-in/out and send log; no real sends without approval. | ARCHITECTURE §7 | notification_log (append-only), WhatsApp only with opt-in, /messages | integrations.int, permission-matrix.int | Implemented |
| RPT-001 | Executive dashboard: active students, admissions, attendance, revenue  | ARCHITECTURE §8 | overview/dashboard.service GET /dashboard; dashboard-stats on the Overview page | overview.int, permission-matrix.int, e2e phase3 overview | Partial: students, today, attendance, memberships; revenue after Phase 5 |
| RPT-002 | Reports: students, admissions, attendance, fees, revenue, outstanding, | ARCHITECTURE §8 | — | — | Designed |
| RPT-003 | Filters: branch (single/multi/all), date range, activity; historical i | ARCHITECTURE §8 | — | — | Designed |
| RPT-004 | Controlled exports (permission `report.export`, audited). | ARCHITECTURE §8 | — | — | Designed |
| MIG-001 | Import pipeline: profile, map, validate, preview, approve, commit, rol | redbelt-data-migration | apps/api/src/imports (CSV upload, header matching, validate, preview, approve/commit, undo); /imports | imports.int, csv.test (unit), permission-matrix.int, e2e phase9 | Implemented for students and guardians (CSV only; no Excel reader, no column-mapping screen; OD-047) |
| MIG-002 | Rejected rows recorded with reasons; nothing discarded silently. | redbelt-data-migration | import_rows keep every row with its messages; rejects CSV download | imports.int, e2e phase9 | Implemented |
| MIG-003 | Historical balances imported as opening balances, never as payments. | redbelt-data-migration | — | — | Not built: opening balances import waits for the accountant (OD-047) |
| MIG-004 | Test migration before production migration. | redbelt-data-migration | approval by a different person in production; undo while nothing depends on it | imports.int | Process: run on a test copy first (Phase 11 runbook) |
| UX-001 | Premium minimal design system (tokens + shared components) defined bef | design/README.md | packages/ui (tokens synced from design/, components) | design:check in CI | Implemented |
| UX-002 | Collapsible sidebar navigation with progressive disclosure. | design/README.md | — | — | Prototyped |
| UX-003 | Desktop-first, tablet-friendly, mobile-responsive. | design/README.md | apps/web responsive shell (sidebar, icon rail, bottom nav) | e2e: 6 screens × 390/834/1440 px, no horizontal scroll, zero console errors | Verified |
| UX-004 | WCAG 2.2 AA contrast, keyboard navigation, visible focus. | design/README.md | design tokens (tertiary text ≥ 4.5:1) | e2e: axe WCAG 2.2 A/AA scan of all Phase 3 screens + sign-in | In progress (manual keyboard/screen-reader pass pending) |
| UX-005 | Ten initial screens prototyped and reviewed before full build. | design/README.md | — | — | Prototyped |
| NFR-001 | Proposed availability 99.9% monthly (target, not guarantee) | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-002 | Proposed RPO ≤ 15 min, RTO ≤ 4 h | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-003 | p95 API latency < 500 ms for common reads at 2× planning volumes (prop | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-004 | Separate dev, staging, production with separate credentials and data | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-005 | Automated backups with tested restores | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-006 | Structured logging, error tracking, uptime monitoring | DEPLOYMENT, DISASTER-RECOVERY | apps/api/src/common/logger.ts (pino + redaction) | logger.test | In progress (error tracking, uptime monitoring need hosting, OD-017) |
| NFR-007 | Precise monetary types; no floating point money | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-008 | Consistent time zones (branch timezone, UTC storage) and currencies | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
| NFR-009 | English UI; Arabic/RTL readiness — Open (OD-019) | DEPLOYMENT, DISASTER-RECOVERY | — | — | Designed |
