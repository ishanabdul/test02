-- Phase 5: finance (FIN-*). Double-entry ledger, invoices, receipts, refunds and expenses.
-- Business rules that are not yet confirmed by Red Belt are settings (finance_settings) with
-- defaults recorded in docs/OPEN-DECISIONS.md (OD-008..OD-012, OD-023, OD-043).
-- Invariants enforced here as well as in the API:
--   * a posted journal balances per currency and has at least two lines (deferred trigger);
--   * posted journals and their lines never change; corrections are reversal journals;
--   * posting needs an open accounting period (months are opened on first use, closed by staff);
--   * financial documents are never deleted; invoice amounts and lines never change after issue.

-- ---------------------------------------------------------------------------------------------
-- Settings (one row). Every rule Red Belt may want to change lives here.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "finance_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "vat_registered" BOOLEAN NOT NULL DEFAULT false,
    "vat_rate" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "prices_include_vat" BOOLEAN NOT NULL DEFAULT true,
    "tax_registration_no" TEXT,
    "invoice_due_days" INTEGER NOT NULL DEFAULT 7,
    "max_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "finance_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT finance_settings_single CHECK (id = 1),
    CONSTRAINT finance_settings_vat_rate CHECK (vat_rate >= 0 AND vat_rate <= 100),
    CONSTRAINT finance_settings_due_days CHECK (invoice_due_days BETWEEN 0 AND 365),
    CONSTRAINT finance_settings_discount CHECK (max_discount_percent >= 0 AND max_discount_percent <= 100)
);
INSERT INTO finance_settings (id) VALUES (1);

-- ---------------------------------------------------------------------------------------------
-- Chart of accounts. `system_key` marks the accounts the API posts to automatically.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "accounts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "system_key" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT accounts_type_valid CHECK (type IN ('asset', 'liability', 'equity', 'income', 'expense')),
    CONSTRAINT accounts_code_format CHECK (code ~ '^[0-9]{3,6}$'),
    CONSTRAINT accounts_name_present CHECK (length(btrim(name)) > 0)
);
CREATE UNIQUE INDEX "accounts_code_key" ON "accounts"("code");
CREATE UNIQUE INDEX "accounts_system_key_key" ON "accounts"("system_key");

-- A starting chart; administrators rename, add and deactivate accounts.
INSERT INTO accounts (code, name, type, system_key) VALUES
  ('1000', 'Cash on hand', 'asset', 'cash'),
  ('1010', 'Card payments to settle', 'asset', 'card'),
  ('1020', 'Bank', 'asset', 'bank_transfer'),
  ('1030', 'Cheques to deposit', 'asset', 'cheque'),
  ('1100', 'Fees owed by students', 'asset', 'receivable'),
  ('2100', 'VAT payable', 'liability', 'vat_payable'),
  ('2200', 'Customer credit', 'liability', 'customer_credit'),
  ('3000', 'Owner''s equity', 'equity', NULL),
  ('4000', 'Membership fees', 'income', 'membership_income'),
  ('4010', 'Registration fees', 'income', 'registration_income'),
  ('4090', 'Other income', 'income', 'other_income'),
  ('4900', 'Refunds', 'income', 'refunds'),
  ('5000', 'Rent', 'expense', NULL),
  ('5010', 'Salaries', 'expense', NULL),
  ('5020', 'Utilities', 'expense', NULL),
  ('5030', 'Equipment and supplies', 'expense', NULL),
  ('5090', 'Other expenses', 'expense', NULL);

-- ---------------------------------------------------------------------------------------------
-- Accounting periods (calendar months). Opened automatically on first posting; closing locks them.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "accounting_periods" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "closed_by" UUID,
    "closed_at" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("id"),
    CONSTRAINT accounting_periods_status CHECK (status IN ('open', 'closed')),
    CONSTRAINT accounting_periods_month CHECK (
      starts_on = date_trunc('month', starts_on)::date
      AND ends_on = (date_trunc('month', starts_on) + interval '1 month - 1 day')::date),
    CONSTRAINT accounting_periods_no_overlap EXCLUDE USING gist (daterange(starts_on, ends_on + 1) WITH &&)
);
CREATE UNIQUE INDEX "accounting_periods_starts_on_key" ON "accounting_periods"("starts_on");

-- ---------------------------------------------------------------------------------------------
-- Journals. Created as draft, lines added, then posted in the same transaction.
-- ---------------------------------------------------------------------------------------------
CREATE SEQUENCE journal_no_seq;
CREATE TABLE "journal_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "number" BIGINT NOT NULL DEFAULT nextval('journal_no_seq'),
    "branch_id" UUID NOT NULL,
    "posting_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "source_type" TEXT NOT NULL,
    "source_id" UUID,
    "reverses_id" UUID,
    "memo" TEXT NOT NULL,
    "posted_by" UUID,
    "posted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "journal_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT journal_entries_status CHECK (status IN ('draft', 'posted', 'reversed')),
    CONSTRAINT journal_entries_source CHECK (source_type IN
      ('invoice', 'invoice_void', 'payment', 'credit_applied', 'refund', 'expense', 'expense_void'))
);
CREATE UNIQUE INDEX "journal_entries_number_key" ON "journal_entries"("number");
CREATE UNIQUE INDEX "journal_entries_reverses_id_key" ON "journal_entries"("reverses_id");
CREATE INDEX "journal_entries_branch_id_posting_date_idx" ON "journal_entries"("branch_id", "posting_date");
CREATE INDEX "journal_entries_source_idx" ON "journal_entries"("source_type", "source_id");
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_entries" ADD CONSTRAINT "journal_entries_reverses_id_fkey"
  FOREIGN KEY ("reverses_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "journal_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "entry_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "debit" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "credit" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "description" TEXT,
    CONSTRAINT "journal_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT journal_lines_one_side CHECK (debit >= 0 AND credit >= 0 AND ((debit = 0) <> (credit = 0))),
    CONSTRAINT journal_lines_currency CHECK (currency ~ '^[A-Z]{3}$')
);
CREATE INDEX "journal_lines_entry_id_idx" ON "journal_lines"("entry_id");
CREATE INDEX "journal_lines_account_id_branch_id_idx" ON "journal_lines"("account_id", "branch_id");
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_entry_id_fkey"
  FOREIGN KEY ("entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "journal_lines" ADD CONSTRAINT "journal_lines_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION assert_journal_balanced(eid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; n int; unbalanced int;
BEGIN
  SELECT status INTO st FROM journal_entries WHERE id = eid;
  IF st IS NULL OR st = 'draft' THEN RETURN; END IF;
  SELECT count(*) INTO n FROM journal_lines WHERE entry_id = eid;
  SELECT count(*) INTO unbalanced FROM (
    SELECT currency FROM journal_lines WHERE entry_id = eid GROUP BY currency HAVING sum(debit) <> sum(credit)) x;
  IF n < 2 OR unbalanced > 0 THEN
    RAISE EXCEPTION 'journal % is not balanced (lines=%, unbalanced currencies=%)', eid, n, unbalanced
      USING ERRCODE = 'check_violation';
  END IF;
END $$;
CREATE FUNCTION journal_balanced_from_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW.entry_id); RETURN NULL; END $$;
CREATE FUNCTION journal_balanced_from_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW.id); RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER journal_balanced_lines AFTER INSERT ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balanced_from_line();
CREATE CONSTRAINT TRIGGER journal_balanced_entry AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_balanced_from_entry();

-- A draft may become posted (in an open period); a posted journal may only be marked reversed.
CREATE FUNCTION journal_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'draft' THEN
      RAISE EXCEPTION 'journals are created as drafts and then posted' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.number, NEW.branch_id, NEW.posting_date, NEW.source_type, NEW.source_id, NEW.reverses_id, NEW.memo)
     IS DISTINCT FROM
     (OLD.id, OLD.number, OLD.branch_id, OLD.posting_date, OLD.source_type, OLD.source_id, OLD.reverses_id, OLD.memo) THEN
    RAISE EXCEPTION 'journal % cannot change', OLD.number USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'draft' AND NEW.status = 'posted' THEN
    -- Open the month on first use; refuse a closed month.
    INSERT INTO accounting_periods (starts_on, ends_on)
      VALUES (date_trunc('month', NEW.posting_date)::date,
              (date_trunc('month', NEW.posting_date) + interval '1 month - 1 day')::date)
      ON CONFLICT (starts_on) DO NOTHING;
    SELECT status INTO p FROM accounting_periods WHERE NEW.posting_date BETWEEN starts_on AND ends_on;
    IF p IS DISTINCT FROM 'open' THEN
      RAISE EXCEPTION 'posting date % is in a closed period', NEW.posting_date USING ERRCODE = 'P0001',
        HINT = 'PERIOD_CLOSED';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.status = 'posted' AND NEW.status = 'reversed' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'journal % cannot change from % to %', OLD.number, OLD.status, NEW.status
    USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER journal_entries_guard BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION journal_entries_guard();

CREATE FUNCTION journal_lines_only_on_draft() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM journal_entries WHERE id = NEW.entry_id) <> 'draft' THEN
    RAISE EXCEPTION 'lines cannot be added to a posted journal' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER journal_lines_only_on_draft BEFORE INSERT ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION journal_lines_only_on_draft();

-- ---------------------------------------------------------------------------------------------
-- Gap-free document numbers per branch, kind and year (BR-FIN-14).
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "document_counters" (
    "branch_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last_value" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "document_counters_pkey" PRIMARY KEY ("branch_id", "kind", "year"),
    CONSTRAINT document_counters_kind CHECK (kind IN ('invoice', 'receipt', 'refund', 'expense'))
);
ALTER TABLE "document_counters" ADD CONSTRAINT "document_counters_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION next_document_no(b uuid, k text, y int) RETURNS int LANGUAGE sql AS $$
  INSERT INTO document_counters (branch_id, kind, year, last_value) VALUES (b, k, y, 1)
  ON CONFLICT (branch_id, kind, year) DO UPDATE SET last_value = document_counters.last_value + 1
  RETURNING last_value
$$;

-- ---------------------------------------------------------------------------------------------
-- Invoices.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "invoices" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "membership_id" UUID,
    "issue_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "subtotal" DECIMAL(14,3) NOT NULL,
    "discount_total" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "tax_total" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,3) NOT NULL,
    "is_tax_invoice" BOOLEAN NOT NULL DEFAULT false,
    "tax_registration_no" TEXT,
    "discount_reason" TEXT,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'issued',
    "void_reason" TEXT,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" UUID,
    "journal_entry_id" UUID,
    "void_journal_entry_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id"),
    CONSTRAINT invoices_status CHECK (status IN ('issued', 'void')),
    CONSTRAINT invoices_amounts CHECK (subtotal >= 0 AND discount_total >= 0 AND tax_total >= 0
      AND total = subtotal + tax_total),
    CONSTRAINT invoices_dates CHECK (due_date >= issue_date),
    CONSTRAINT invoices_void_reason CHECK ((status = 'void') = (void_reason IS NOT NULL)),
    CONSTRAINT invoices_discount_reason CHECK (discount_total = 0 OR discount_reason IS NOT NULL)
);
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");
CREATE UNIQUE INDEX "invoices_id_branch_id_key" ON "invoices"("id", "branch_id");
CREATE INDEX "invoices_student_id_idx" ON "invoices"("student_id");
CREATE INDEX "invoices_branch_id_issue_date_idx" ON "invoices"("branch_id", "issue_date");
-- A membership is invoiced once (a void invoice may be replaced).
CREATE UNIQUE INDEX "invoices_one_per_membership" ON "invoices"("membership_id") WHERE status <> 'void';
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_membership_id_fkey"
  FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_void_journal_entry_id_fkey"
  FOREIGN KEY ("void_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "invoice_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "invoice_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(14,3) NOT NULL,
    "discount" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "net_amount" DECIMAL(14,3) NOT NULL,
    "tax_rate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,3) NOT NULL,
    "account_id" UUID NOT NULL,
    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT invoice_lines_kind CHECK (kind IN ('membership', 'registration', 'other')),
    CONSTRAINT invoice_lines_amounts CHECK (quantity >= 1 AND unit_price >= 0 AND discount >= 0
      AND discount <= quantity * unit_price AND net_amount >= 0 AND tax_amount >= 0
      AND total = net_amount + tax_amount)
);
CREATE UNIQUE INDEX "invoice_lines_invoice_id_position_key" ON "invoice_lines"("invoice_id", "position");
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoice_id_branch_id_fkey"
  FOREIGN KEY ("invoice_id", "branch_id") REFERENCES "invoices"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Issued invoices keep their amounts; the only change is voiding with a reason.
CREATE FUNCTION invoices_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.branch_id, NEW.number, NEW.student_id, NEW.membership_id, NEW.issue_date, NEW.due_date,
      NEW.currency, NEW.subtotal, NEW.discount_total, NEW.tax_total, NEW.total, NEW.is_tax_invoice,
      NEW.tax_registration_no, NEW.discount_reason, NEW.journal_entry_id)
     IS DISTINCT FROM
     (OLD.id, OLD.branch_id, OLD.number, OLD.student_id, OLD.membership_id, OLD.issue_date, OLD.due_date,
      OLD.currency, OLD.subtotal, OLD.discount_total, OLD.tax_total, OLD.total, OLD.is_tax_invoice,
      OLD.tax_registration_no, OLD.discount_reason, OLD.journal_entry_id)
     AND OLD.journal_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'an issued invoice cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a void invoice cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER invoices_guard BEFORE UPDATE ON invoices FOR EACH ROW EXECUTE FUNCTION invoices_guard();

-- ---------------------------------------------------------------------------------------------
-- Payments (receipts) and how they are applied to invoices. What is not applied is customer credit.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "receipt_no" TEXT NOT NULL,
    "student_id" UUID NOT NULL,
    "received_on" DATE NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reference" TEXT,
    "note" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "journal_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT payments_amount CHECK (amount > 0),
    CONSTRAINT payments_method CHECK (method IN ('cash', 'card', 'bank_transfer', 'cheque'))
);
CREATE UNIQUE INDEX "payments_receipt_no_key" ON "payments"("receipt_no");
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");
CREATE UNIQUE INDEX "payments_id_branch_id_key" ON "payments"("id", "branch_id");
CREATE INDEX "payments_student_id_idx" ON "payments"("student_id");
CREATE INDEX "payments_branch_id_received_on_idx" ON "payments"("branch_id", "received_on");
ALTER TABLE "payments" ADD CONSTRAINT "payments_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payments" ADD CONSTRAINT "payments_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "payment_allocations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "payment_id" UUID NOT NULL,
    "invoice_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "allocated_on" DATE NOT NULL,
    "journal_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT payment_allocations_amount CHECK (amount > 0)
);
CREATE INDEX "payment_allocations_payment_id_idx" ON "payment_allocations"("payment_id");
CREATE INDEX "payment_allocations_invoice_id_idx" ON "payment_allocations"("invoice_id");
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_payment_id_branch_id_fkey"
  FOREIGN KEY ("payment_id", "branch_id") REFERENCES "payments"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoice_id_branch_id_fkey"
  FOREIGN KEY ("invoice_id", "branch_id") REFERENCES "invoices"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Never apply more than an invoice's total, or more than a payment has left after refunds from credit.
CREATE FUNCTION payment_allocations_within_limits() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT coalesce(sum(amount), 0) FROM payment_allocations WHERE invoice_id = NEW.invoice_id)
     > (SELECT total FROM invoices WHERE id = NEW.invoice_id) THEN
    RAISE EXCEPTION 'more than the invoice total would be paid' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT status FROM invoices WHERE id = NEW.invoice_id) = 'void' THEN
    RAISE EXCEPTION 'a void invoice cannot be paid' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT coalesce(sum(amount), 0) FROM payment_allocations WHERE payment_id = NEW.payment_id)
     + (SELECT coalesce(sum(from_credit), 0) FROM refunds WHERE payment_id = NEW.payment_id AND status = 'approved')
     > (SELECT amount FROM payments WHERE id = NEW.payment_id) THEN
    RAISE EXCEPTION 'more than the payment would be applied' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------------------------
-- Refunds: requested by one person, approved by another (BR-FIN-07).
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "refunds" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "refund_no" TEXT NOT NULL,
    "payment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'requested',
    "from_credit" DECIMAL(14,3),
    "from_paid" DECIMAL(14,3),
    "requested_by" UUID NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by" UUID,
    "decided_at" TIMESTAMPTZ(6),
    "decision_note" TEXT,
    "paid_on" DATE,
    "journal_entry_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
    CONSTRAINT refunds_amount CHECK (amount > 0),
    CONSTRAINT refunds_method CHECK (method IN ('cash', 'card', 'bank_transfer', 'cheque')),
    CONSTRAINT refunds_status CHECK (status IN ('requested', 'approved', 'rejected')),
    CONSTRAINT refunds_four_eyes CHECK (decided_by IS NULL OR decided_by <> requested_by),
    CONSTRAINT refunds_decided CHECK ((status = 'requested') = (decided_by IS NULL)),
    CONSTRAINT refunds_split CHECK (status <> 'approved'
      OR (from_credit >= 0 AND from_paid >= 0 AND from_credit + from_paid = amount AND paid_on IS NOT NULL))
);
CREATE UNIQUE INDEX "refunds_refund_no_key" ON "refunds"("refund_no");
CREATE INDEX "refunds_payment_id_idx" ON "refunds"("payment_id");
CREATE INDEX "refunds_branch_id_status_idx" ON "refunds"("branch_id", "status");
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_branch_id_fkey"
  FOREIGN KEY ("payment_id", "branch_id") REFERENCES "payments"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION refunds_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'requested' THEN
    RAISE EXCEPTION 'a decided refund cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.branch_id, NEW.refund_no, NEW.payment_id, NEW.student_id, NEW.amount, NEW.currency,
      NEW.method, NEW.reason, NEW.requested_by, NEW.requested_at)
     IS DISTINCT FROM
     (OLD.id, OLD.branch_id, OLD.refund_no, OLD.payment_id, OLD.student_id, OLD.amount, OLD.currency,
      OLD.method, OLD.reason, OLD.requested_by, OLD.requested_at) THEN
    RAISE EXCEPTION 'refund request details cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refunds_guard BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION refunds_guard();

-- Requested and approved refunds never exceed the payment.
CREATE FUNCTION refunds_within_payment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT coalesce(sum(amount), 0) FROM refunds WHERE payment_id = NEW.payment_id AND status <> 'rejected')
     > (SELECT amount FROM payments WHERE id = NEW.payment_id) THEN
    RAISE EXCEPTION 'refunds would exceed the payment' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER refunds_within_payment AFTER INSERT OR UPDATE ON refunds
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refunds_within_payment();
CREATE CONSTRAINT TRIGGER payment_allocations_within_limits AFTER INSERT ON payment_allocations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION payment_allocations_within_limits();

-- ---------------------------------------------------------------------------------------------
-- Expenses (paid from a branch's cash, card or bank). Voided with a reason, never deleted.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "expense_no" TEXT NOT NULL,
    "spent_on" DATE NOT NULL,
    "account_id" UUID NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "method" TEXT NOT NULL,
    "supplier" TEXT,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'recorded',
    "void_reason" TEXT,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" UUID,
    "journal_entry_id" UUID,
    "void_journal_entry_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT expenses_amount CHECK (amount > 0),
    CONSTRAINT expenses_method CHECK (method IN ('cash', 'card', 'bank_transfer', 'cheque')),
    CONSTRAINT expenses_status CHECK (status IN ('recorded', 'void')),
    CONSTRAINT expenses_void_reason CHECK ((status = 'void') = (void_reason IS NOT NULL))
);
CREATE UNIQUE INDEX "expenses_expense_no_key" ON "expenses"("expense_no");
CREATE INDEX "expenses_branch_id_spent_on_idx" ON "expenses"("branch_id", "spent_on");
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_account_id_fkey"
  FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_void_journal_entry_id_fkey"
  FOREIGN KEY ("void_journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION expenses_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'void' THEN
    RAISE EXCEPTION 'a void expense cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.id, NEW.branch_id, NEW.expense_no, NEW.spent_on, NEW.account_id, NEW.amount, NEW.currency,
      NEW.method, NEW.supplier, NEW.description, NEW.journal_entry_id)
     IS DISTINCT FROM
     (OLD.id, OLD.branch_id, OLD.expense_no, OLD.spent_on, OLD.account_id, OLD.amount, OLD.currency,
      OLD.method, OLD.supplier, OLD.description, OLD.journal_entry_id)
     AND OLD.journal_entry_id IS NOT NULL THEN
    RAISE EXCEPTION 'a recorded expense cannot change; void it instead' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER expenses_guard BEFORE UPDATE ON expenses FOR EACH ROW EXECUTE FUNCTION expenses_guard();

-- ---------------------------------------------------------------------------------------------
-- No deletes and no edits of append-only rows.
-- ---------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['finance_settings', 'accounts', 'accounting_periods', 'journal_entries',
    'journal_lines', 'document_counters', 'invoices', 'invoice_lines', 'payments', 'payment_allocations',
    'refunds', 'expenses'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_delete()',
      t || '_no_delete', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['journal_lines', 'invoice_lines', 'payments', 'payment_allocations'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_update()',
      t || '_no_update', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------------------------
-- RLS: branch documents by branch; settings, accounts and periods are organisation-wide and only
-- organisation-wide callers change them (the API checks the permission).
-- ---------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['journal_entries', 'journal_lines', 'invoices', 'invoice_lines', 'payments',
    'payment_allocations', 'refunds', 'expenses', 'document_counters'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id))', t || '_update', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['finance_settings', 'accounts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_user_id() IS NOT NULL)', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_all_branches())', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_all_branches()) WITH CHECK (app_all_branches())', t || '_update', t);
  END LOOP;
END $$;
-- Any posting may open a month; only organisation-wide callers close or reopen one.
ALTER TABLE accounting_periods ENABLE ROW LEVEL SECURITY;
CREATE POLICY accounting_periods_select ON accounting_periods FOR SELECT USING (app_user_id() IS NOT NULL);
CREATE POLICY accounting_periods_insert ON accounting_periods FOR INSERT WITH CHECK (status = 'open');
CREATE POLICY accounting_periods_update ON accounting_periods FOR UPDATE
  USING (app_all_branches()) WITH CHECK (app_all_branches());

GRANT SELECT, INSERT, UPDATE ON finance_settings, accounts, accounting_periods, journal_entries,
  document_counters, invoices, refunds, expenses TO redbelt_app;
GRANT SELECT, INSERT ON journal_lines, invoice_lines, payments, payment_allocations TO redbelt_app;
GRANT USAGE ON SEQUENCE journal_no_seq TO redbelt_app;
GRANT EXECUTE ON FUNCTION next_document_no(uuid, text, int) TO redbelt_app;
