# Database Design

_Status: proposed. Conventions are binding (see `.claude/skills/redbelt-database`)._

## 1. Conventions
- PostgreSQL 16, schema `public`; `uuid` PKs (`gen_random_uuid()`), human codes in separate unique columns.
- `created_at, updated_at timestamptz`, `created_by, updated_by uuid` on mutable tables.
- Money `numeric(14,2)` + `currency char(3)`; quantities `numeric(12,3)`; percentages `numeric(7,4)`.
- Business dates `date` (branch timezone); instants `timestamptz`.
- FKs `ON DELETE RESTRICT` unless a child is pure composition (e.g. invoice lines of a draft invoice).
- Branch-owned parents expose `UNIQUE (id, branch_id)`; children reference `(parent_id, branch_id)`.
- Extensible vocabularies are lookup tables; fixed state machines are `text` + CHECK.

## 2. Integrity mechanisms
| Mechanism | Where |
|---|---|
| Composite FK branch consistency | sessions→classes, attendance→sessions/enrolments, enrolments→programmes, payments→invoices, bookings→facilities, journal source refs |
| Deferred constraint trigger: posted journal balanced | `journal_entries` / `journal_lines` |
| Immutability trigger: no UPDATE/DELETE of posted journals/lines, finalised payroll, audit log | finance, payroll, audit |
| Period lock trigger: no posting into closed period | `journal_entries.posting_date` vs `accounting_periods` |
| Exclusion constraints (btree_gist) — no overlapping bookings per facility; no overlapping sessions per coach | facilities, academy |
| Unique: attendance (session, student); payment (provider, external_ref); idempotency keys | attendance, payments |
| RLS on every branch-owned table | all branch-owned |

A working spike of the ledger triggers and RLS is in `database/spikes/` with a test script; see §5.

## 3. Entity catalogue

### 3.1 Organisation
- `branches` (id, code UNIQUE, name, kind, address, city, emirate, phone, email, timezone, currency, opened_on, is_active, deactivated_at, deactivated_by, deactivation_reason, settings jsonb)
- `branch_sequences` (branch_id, kind, year, next_value) — gap-free numbering, row-locked.

### 3.2 Identity & security
- `users` (id, email UNIQUE, full_name, password_hash, mfa_secret_enc, status, employee_id UNIQUE NULL, last_login_at)
- `sessions` (id, user_id, created_at, expires_at, ip, user_agent, revoked_at)
- `roles` (id, key UNIQUE, name, description, permissions text[], is_system)
- `role_assignments` (id, user_id, role_id, branch_id NULL = organisation-wide, valid_from, valid_to) UNIQUE(user_id, role_id, branch_id)
- `audit_log` (id, at, user_id, branch_id, action, entity, entity_id, before jsonb, after jsonb, ip, request_id) — append-only
- `password_reset_tokens` (token_hash, user_id, expires_at, used_at)

### 3.3 People
- `students` (id, student_no UNIQUE, first/last name, dob, gender, nationality, phone, email, address, photo_key, registered_branch_id, status, merged_into_id, notes)
- `student_medical` (student_id PK, conditions, allergies, medication, notes) — separate table, separate permission
- `guardians` (id, full_name, relationship_default, phone_e164, alt_phone, email, emirates_id_last4?, address, preferred_channel, whatsapp_opt_in)
- `student_guardians` (student_id, guardian_id, relationship, is_primary, is_billing, is_emergency, can_pickup)
- `emergency_contacts` (student_id, name, relationship, phone) — for non-guardian contacts
- `student_documents` (id, student_id, kind, storage_key, uploaded_by, uploaded_at)
- `student_status_history` (student_id, status, reason, at, by) — registration/withdrawal history
- `student_merges` (survivor_id, merged_id, by, at, details jsonb)

### 3.4 Academy catalogue
- `activities` (id, name UNIQUE, category, is_active)
- `levels` (id, activity_id, name, sort_order) — e.g. belts/grades
- `age_groups` (id, name, min_age, max_age)
- `programmes` (id, branch_id, activity_id, level_id, age_group_id, name, class_type, is_active) UNIQUE(id, branch_id)
- `student_ranks` (student_id, activity_id, level_id, awarded_on, awarded_by) — if OD-005 approved

### 3.5 Classes
- `classes` (id, branch_id, programme_id, name, facility_id, capacity, is_active) UNIQUE(id, branch_id)
- `class_schedules` (id, class_id, branch_id, rrule/weekday, start_time, end_time, valid_from, valid_to)
- `class_coaches` (class_id, employee_id, role: lead|assistant)
- `class_sessions` (id, branch_id, class_id, starts_at, ends_at, facility_id, status scheduled|held|cancelled, cancel_reason, rescheduled_from_id) UNIQUE(id, branch_id)
- `session_coaches` (session_id, employee_id) — materialised for conflict exclusion constraint
- `class_enrolments` (class_id, enrolment_id, branch_id, joined_on, left_on)
- `waitlist_entries` (class_id, student_id, position, created_at, status)

### 3.6 Attendance
- `attendance` (id, branch_id, session_id, student_id, enrolment_id, status, recorded_by, recorded_at, client_uuid UNIQUE NULL, device_id, recorded_at_device, version) UNIQUE(session_id, student_id)
- `attendance_corrections` (id, attendance_id, old_status, new_status, reason NOT NULL, by, at)
- `attendance_sync_conflicts` (id, client_uuid, payload jsonb, reason, status, resolved_by)

### 3.7 Membership & fees
- `membership_plans` (id, branch_id NULL=org default, activity_id, programme_id, name, period monthly|quarterly|annual|custom, price, currency, registration_fee, effective_from/to)
- `discount_rules` (id, kind sibling|promo|manual, value_type pct|amount, value, conditions jsonb, approval_threshold)
- `enrolments` (id, branch_id, student_id, programme_id, status, start_date, end_date) UNIQUE(id, branch_id)
- `memberships` (id, branch_id, enrolment_id, plan_id, status active|paused|suspended|expired|cancelled, start, end, next_billing_date)
- `membership_events` (membership_id, kind pause|resume|suspend|renew|cancel, from, to, reason, by)

### 3.8 CRM
- `lead_sources`, `lost_reasons` (lookups)
- `enquiries` (id, branch_id, name, phone, email, child_name, child_dob, activity_id, source_id, assigned_to, status, lost_reason_id, converted_student_id)
- `enquiry_activities` (enquiry_id, kind call|whatsapp|visit|trial|note, due_at, done_at, by, notes)
- `trial_bookings` (enquiry_id, session_id, outcome)

### 3.9 Finance
- `accounts` (id, code UNIQUE, name, type asset|liability|equity|income|expense, parent_id, is_postable, is_active)
- `accounting_periods` (id, starts_on, ends_on, status open|closed, closed_by, closed_at)
- `journal_entries` (id, number UNIQUE, posting_date, status draft|posted|reversed, source_type, source_id, reverses_id, memo, posted_by, posted_at)
- `journal_lines` (id, entry_id, account_id, branch_id NOT NULL, activity_id, cost_centre_id, debit, credit, currency, description) CHECK (debit ≥ 0 AND credit ≥ 0 AND (debit = 0) <> (credit = 0))
- `tax_codes` (id, code, rate, account_id) — pending OD-011
- `invoices` (id, branch_id, number UNIQUE, student_id, bill_to_guardian_id, issue_date, due_date, currency, subtotal, discount_total, tax_total, total, status draft|issued|partially_paid|paid|void, journal_entry_id) UNIQUE(id, branch_id)
- `invoice_lines` (id, invoice_id, description, qty, unit_price, discount, tax_code_id, amount, membership_id, activity_id, revenue_account_id)
- `credit_notes` (+ lines) referencing invoice; require approval
- `payments` (id, branch_id, receipt_no UNIQUE, payer_guardian_id, amount, currency, method, received_on, cash_account_id, external_provider, external_ref, idempotency_key UNIQUE, status pending|confirmed|failed|refunded, journal_entry_id) UNIQUE(external_provider, external_ref)
- `payment_allocations` (payment_id, invoice_id, branch_id, amount)
- `refunds` (id, branch_id, payment_id, amount, reason, requested_by, approved_by, status, journal_entry_id) CHECK(approved_by <> requested_by)
- `customer_credits` — overpayments
- `suppliers`, `bills` (+ lines), `bill_payments` — accounts payable
- `expenses` (id, branch_id, supplier_id, category_id, account_id, amount, currency, spent_on, receipt_key, journal_entry_id)
- `bank_accounts`, `cash_accounts` (each linked to a GL account; cash accounts per branch)
- `bank_statement_lines`, `reconciliations` (+ matches)

### 3.10 HR
- `employees` (id, employee_no, names, dob, nationality, contact, emergency contact, employment_type, status, joined_on, left_on)
- `employee_sensitive` (employee_id PK, passport/visa/EID refs, bank IBAN enc, salary history ref) — restricted
- `employee_branch_assignments` (id, employee_id, branch_id, position, is_manager, allocation_percent, start_date, end_date)
- `qualifications` (employee_id, activity_id, title, issuer, valid_to, document_key)
- `availability` (employee_id, weekday, start, end, branch_id NULL)
- `leave_types`, `leave_requests` (employee_id, type, from, to, status, approved_by)
- `staff_attendance` (employee_id, branch_id, date, check_in, check_out)

### 3.11 Payroll
- `compensation_components` (id, employee_id, kind fixed|hourly|per_class|commission|allowance|deduction, amount/rate, effective_from/to)
- `payroll_periods` (id, period YYYY-MM, starts_on, ends_on)
- `payroll_runs` (id, period_id, status draft|in_review|approved|finalised, prepared_by, reviewed_by, approved_by, finalised_by, timestamps)
- `payroll_lines` (run_id, employee_id, component_kind, description, quantity, rate, amount, source_ref)
- `payroll_allocations` (run_id, employee_id, branch_id, percent, amount)
- `payslips` (run_id, employee_id, number, storage_key, issued_at)

### 3.12 Facilities
- `facilities` (id, branch_id, name, kind court|mat|hall|rink, capacity, is_active) UNIQUE(id, branch_id)
- `facility_prices` (facility_id, customer_type, duration, price, effective_from/to)
- `bookings` (id, branch_id, facility_id, period tstzrange, kind internal|external, customer_name/phone, guardian_id, invoice_id, status, cancel_reason) EXCLUDE USING gist (facility_id WITH =, period WITH &&) WHERE (status <> 'cancelled')
- `booking_staff` (booking_id, employee_id, role coach|referee)

### 3.13 Inventory
- `item_categories`, `items` (id, sku UNIQUE, name, category_id, uom, reorder_level, is_active)
- `purchase_orders` (+ lines), `goods_receipts`
- `stock_movements` (id, branch_id, item_id, quantity ±, kind receipt|issue|sale|adjustment|transfer_out|transfer_in, unit_cost, transfer_id, reference, moved_at, by) — append-only
- `stock_transfers` (id, from_branch_id, to_branch_id, status in_transit|received|cancelled)
- `branch_item_settings` (branch_id, item_id, reorder_level override)

### 3.14 Platform
`outbox`, `webhook_events`, `idempotency_keys`, `notification_templates`, `notification_log`,
`import_batches`, `import_rows`, `import_mappings`, `files`.

## 4. Row-level security pattern
```sql
ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
CREATE POLICY branch_scope ON invoices
  USING (current_setting('app.all_branches', true) = 'on'
         OR branch_id = ANY (string_to_array(current_setting('app.branch_ids', true), ',')::uuid[]));
```
The API connects as a non-owner role (`redbelt_app`: no BYPASSRLS, no DELETE/TRUNCATE grants) and calls
`set_config('app.branch_ids' | 'app.all_branches' | 'app.user_id', …, true)` at the start of each request
transaction (`PrismaService.scoped`). The RLS scope is the union of the user's branches (all branches if
they hold any organisation-wide assignment); services then narrow per permission. Migrations and seeds run
as the owner role. Implemented in `database/migrations/20261212000200_constraints_rls_grants`.

## 5. Spike verification
`database/spikes/ledger_rls_spike.sql` + `database/spikes/run_spike.sh` exercise: balanced posting,
unbalanced rejection, immutability, closed-period rejection, RLS isolation, composite-FK branch consistency.
Results are recorded in `docs/RELEASE-LOG.md`.
