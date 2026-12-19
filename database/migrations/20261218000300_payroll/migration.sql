-- Phase 6: staff pay, leave and payroll (PAY-001..006, HR-004). Rules not confirmed by Red Belt are
-- defaults recorded in OPEN-DECISIONS OD-044 (pay calculation) and OD-014 (UAE compliance, not claimed).

-- Pay accounts: salaries expense (existing 5010) becomes a system account; wages owed to staff.
UPDATE accounts SET system_key = 'salaries' WHERE code = '5010' AND system_key IS NULL;
INSERT INTO accounts (code, name, type, system_key) VALUES ('2300', 'Salaries payable', 'liability', 'salaries_payable')
  ON CONFLICT DO NOTHING;
ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source CHECK (source_type IN
  ('invoice', 'invoice_void', 'payment', 'credit_applied', 'refund', 'expense', 'expense_void',
   'payroll', 'payroll_payment'));

-- ---------------------------------------------------------------------------------------------
-- Compensation: what an employee is paid, effective-dated. Rows never change except to set the last
-- day (ended_on) once; a new rate is a new row.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "compensations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "employee_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "compensations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT compensations_kind CHECK (kind IN ('monthly', 'hourly', 'per_class')),
    CONSTRAINT compensations_amount CHECK (amount > 0),
    CONSTRAINT compensations_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT compensations_dates CHECK (ends_on IS NULL OR ends_on >= starts_on)
);
CREATE INDEX "compensations_employee_id_idx" ON "compensations"("employee_id");
ALTER TABLE "compensations" ADD CONSTRAINT "compensations_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- One rate of each kind at a time.
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE compensations ADD CONSTRAINT compensations_no_overlap EXCLUDE USING gist (
  employee_id WITH =, kind WITH =, daterange(starts_on, ends_on, '[]') WITH &&);

CREATE FUNCTION compensations_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.employee_id, NEW.kind, NEW.amount, NEW.currency, NEW.starts_on, NEW.note)
     IS DISTINCT FROM (OLD.id, OLD.employee_id, OLD.kind, OLD.amount, OLD.currency, OLD.starts_on, OLD.note)
     OR OLD.ends_on IS NOT NULL THEN
    RAISE EXCEPTION 'a pay rate cannot change; end it and add a new one' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER compensations_guard BEFORE UPDATE ON compensations FOR EACH ROW EXECUTE FUNCTION compensations_guard();

-- ---------------------------------------------------------------------------------------------
-- Leave: requested, then approved or rejected by someone else; approved leave can be cancelled.
-- branch_id is the branch the request belongs to (for branch-scoped managers).
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "leave_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "days" INTEGER NOT NULL,
    "reason" TEXT,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "requested_by" UUID,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "leave_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT leave_kind CHECK (kind IN ('annual', 'sick', 'unpaid', 'other')),
    CONSTRAINT leave_status CHECK (status IN ('requested', 'approved', 'rejected', 'cancelled')),
    CONSTRAINT leave_dates CHECK (ends_on >= starts_on AND days = ends_on - starts_on + 1),
    CONSTRAINT leave_four_eyes CHECK (decided_by IS NULL OR requested_by IS NULL OR decided_by <> requested_by
                                      OR status = 'cancelled')
);
CREATE INDEX "leave_requests_employee_id_idx" ON "leave_requests"("employee_id");
CREATE INDEX "leave_requests_branch_id_idx" ON "leave_requests"("branch_id");
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "leave_requests" ADD CONSTRAINT "leave_requests_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Approved leave of one person never overlaps.
ALTER TABLE leave_requests ADD CONSTRAINT leave_no_overlap EXCLUDE USING gist (
  employee_id WITH =, daterange(starts_on, ends_on, '[]') WITH &&) WHERE (status IN ('requested', 'approved'));

CREATE FUNCTION leave_requests_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.branch_id, NEW.employee_id, NEW.kind, NEW.starts_on, NEW.ends_on, NEW.days, NEW.reason, NEW.requested_by)
     IS DISTINCT FROM
     (OLD.id, OLD.branch_id, OLD.employee_id, OLD.kind, OLD.starts_on, OLD.ends_on, OLD.days, OLD.reason, OLD.requested_by) THEN
    RAISE EXCEPTION 'a leave request cannot change; cancel it and ask again' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT ((OLD.status = 'requested' AND NEW.status IN ('approved', 'rejected', 'cancelled'))
       OR (OLD.status = 'approved' AND NEW.status = 'cancelled')) THEN
    RAISE EXCEPTION 'leave cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER leave_requests_guard BEFORE UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION leave_requests_guard();

-- ---------------------------------------------------------------------------------------------
-- Payroll runs: one per month and currency (cancelled drafts aside).
-- draft -> in_review -> approved -> finalised -> paid; back to draft (with a reason) before finalised.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "payroll_runs" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "month" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "prepared_by" UUID,
    "submitted_by" UUID,
    "submitted_at" TIMESTAMPTZ(6),
    "approved_by" UUID,
    "approved_at" TIMESTAMPTZ(6),
    "finalised_by" UUID,
    "finalised_at" TIMESTAMPTZ(6),
    "paid_by" UUID,
    "paid_on" DATE,
    "paid_method" TEXT,
    "returned_reason" TEXT,
    "calculated_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "payroll_runs_pkey" PRIMARY KEY ("id"),
    CONSTRAINT payroll_runs_month CHECK (extract(day FROM month) = 1),
    CONSTRAINT payroll_runs_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT payroll_runs_status CHECK (status IN ('draft', 'in_review', 'approved', 'finalised', 'paid', 'cancelled')),
    CONSTRAINT payroll_runs_paid_method CHECK (paid_method IS NULL OR paid_method IN ('cash', 'bank_transfer', 'cheque')),
    -- The person who submits a run never approves it (four eyes).
    CONSTRAINT payroll_runs_four_eyes CHECK (approved_by IS NULL OR submitted_by IS NULL OR approved_by <> submitted_by)
);
CREATE UNIQUE INDEX payroll_runs_one_per_month ON payroll_runs (month, currency) WHERE status <> 'cancelled';

CREATE FUNCTION payroll_runs_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.month, NEW.currency) IS DISTINCT FROM (OLD.id, OLD.month, OLD.currency) THEN
    RAISE EXCEPTION 'a payroll run keeps its month and currency' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status IN ('paid', 'cancelled') THEN
    RAISE EXCEPTION 'a % payroll run cannot change', OLD.status USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'finalised' AND NEW.status <> 'paid' THEN
    RAISE EXCEPTION 'a finalised payroll run can only be marked paid' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'draft' AND NEW.status IN ('in_review', 'cancelled'))
    OR (OLD.status = 'in_review' AND NEW.status IN ('approved', 'draft'))
    OR (OLD.status = 'approved' AND NEW.status IN ('finalised', 'draft'))
    OR (OLD.status = 'finalised' AND NEW.status = 'paid')) THEN
    RAISE EXCEPTION 'payroll cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payroll_runs_guard BEFORE UPDATE ON payroll_runs FOR EACH ROW EXECUTE FUNCTION payroll_runs_guard();

CREATE TABLE "payroll_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "run_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" DECIMAL(10,2) NOT NULL DEFAULT 1,
    "rate" DECIMAL(14,3) NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "auto" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "payroll_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT payroll_lines_kind CHECK (kind IN ('salary', 'per_class', 'hourly', 'unpaid_leave', 'allowance', 'deduction', 'adjustment')),
    CONSTRAINT payroll_lines_sign CHECK (
      (kind IN ('unpaid_leave', 'deduction') AND amount <= 0)
      OR (kind IN ('salary', 'per_class', 'hourly', 'allowance') AND amount >= 0)
      OR kind = 'adjustment'),
    CONSTRAINT payroll_lines_description CHECK (length(btrim(description)) > 0)
);
CREATE INDEX "payroll_lines_run_id_idx" ON "payroll_lines"("run_id");
CREATE INDEX "payroll_lines_employee_id_idx" ON "payroll_lines"("employee_id");
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_run_id_fkey"
  FOREIGN KEY ("run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll_lines" ADD CONSTRAINT "payroll_lines_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Lines are added, removed or recalculated only while the run is a draft. Removing a draft line is
-- the one delete allowed: a draft is a working sheet, not a posted record.
CREATE FUNCTION payroll_lines_only_in_draft() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s text;
BEGIN
  SELECT status INTO s FROM payroll_runs WHERE id = COALESCE(NEW.run_id, OLD.run_id);
  IF s IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'payroll lines change only while the run is a draft' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER payroll_lines_only_in_draft BEFORE INSERT OR DELETE ON payroll_lines
  FOR EACH ROW EXECUTE FUNCTION payroll_lines_only_in_draft();
CREATE TRIGGER payroll_lines_no_update BEFORE UPDATE ON payroll_lines FOR EACH ROW EXECUTE FUNCTION forbid_update();

-- Journals posted for a run: one accrual per branch on finalising, one payment per branch when paid.
CREATE TABLE "payroll_postings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "run_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "journal_entry_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "payroll_postings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT payroll_postings_kind CHECK (kind IN ('accrual', 'payment')),
    CONSTRAINT payroll_postings_unique UNIQUE (run_id, branch_id, kind)
);
ALTER TABLE "payroll_postings" ADD CONSTRAINT "payroll_postings_run_id_fkey"
  FOREIGN KEY ("run_id") REFERENCES "payroll_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll_postings" ADD CONSTRAINT "payroll_postings_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payroll_postings" ADD CONSTRAINT "payroll_postings_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['compensations', 'leave_requests', 'payroll_runs', 'payroll_postings'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_delete()',
      t || '_no_delete', t);
  END LOOP;
END $$;
CREATE TRIGGER payroll_postings_no_update BEFORE UPDATE ON payroll_postings FOR EACH ROW EXECUTE FUNCTION forbid_update();

-- ---------------------------------------------------------------------------------------------
-- RLS. Pay is organisation-wide work: runs, rates and postings need an organisation-wide caller
-- (the API also checks payroll/HR permissions). Lines and leave follow their branch.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE compensations ENABLE ROW LEVEL SECURITY;
CREATE POLICY compensations_all ON compensations FOR ALL USING (app_all_branches()) WITH CHECK (app_all_branches());
ALTER TABLE payroll_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_runs_all ON payroll_runs FOR ALL USING (app_all_branches()) WITH CHECK (app_all_branches());
ALTER TABLE payroll_postings ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_postings_all ON payroll_postings FOR ALL USING (app_all_branches()) WITH CHECK (app_all_branches());
ALTER TABLE payroll_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY payroll_lines_select ON payroll_lines FOR SELECT USING (app_branch_visible(branch_id));
CREATE POLICY payroll_lines_insert ON payroll_lines FOR INSERT WITH CHECK (app_all_branches());
CREATE POLICY payroll_lines_delete ON payroll_lines FOR DELETE USING (app_all_branches());
ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY leave_requests_select ON leave_requests FOR SELECT USING (app_branch_visible(branch_id));
CREATE POLICY leave_requests_insert ON leave_requests FOR INSERT WITH CHECK (app_branch_visible(branch_id));
CREATE POLICY leave_requests_update ON leave_requests FOR UPDATE
  USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id));

GRANT SELECT, INSERT, UPDATE ON compensations, leave_requests, payroll_runs TO redbelt_app;
GRANT SELECT, INSERT, DELETE ON payroll_lines TO redbelt_app;
GRANT SELECT, INSERT ON payroll_postings TO redbelt_app;
