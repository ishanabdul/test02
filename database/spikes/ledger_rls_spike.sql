-- Spike: verifies the core integrity mechanisms proposed in docs/DATABASE.md.
-- Not a production migration. Run via run_spike.sh against a throwaway database.
\set ON_ERROR_STOP on
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL, name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL, name text NOT NULL,
  type text NOT NULL CHECK (type IN ('asset','liability','equity','income','expense'))
);

CREATE TABLE accounting_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  starts_on date NOT NULL, ends_on date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  EXCLUDE USING gist (daterange(starts_on, ends_on, '[]') WITH &&)
);

CREATE TABLE journal_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  posting_date date NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','reversed')),
  reverses_id uuid REFERENCES journal_entries(id),
  memo text
);

CREATE TABLE journal_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id uuid NOT NULL REFERENCES journal_entries(id) ON DELETE RESTRICT,
  account_id uuid NOT NULL REFERENCES accounts(id),
  branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  debit numeric(14,2) NOT NULL DEFAULT 0,
  credit numeric(14,2) NOT NULL DEFAULT 0,
  currency char(3) NOT NULL DEFAULT 'AED',
  CHECK (debit >= 0 AND credit >= 0 AND ((debit = 0) <> (credit = 0)))
);

-- Balanced-at-commit check for posted journals (deferred so lines can be inserted first).
CREATE FUNCTION assert_journal_balanced(eid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; n int; unbalanced int;
BEGIN
  SELECT status INTO st FROM journal_entries WHERE id = eid;
  IF st IS DISTINCT FROM 'posted' THEN RETURN; END IF;
  SELECT count(*) INTO n FROM journal_lines WHERE entry_id = eid;
  SELECT count(*) INTO unbalanced FROM (
     SELECT currency FROM journal_lines WHERE entry_id = eid
     GROUP BY currency HAVING sum(debit) <> sum(credit)) x;
  IF n < 2 OR unbalanced > 0 THEN
    RAISE EXCEPTION 'journal % is not balanced (lines=%, unbalanced currencies=%)', eid, n, unbalanced
      USING ERRCODE = 'check_violation';
  END IF;
END $$;
-- One trigger function per table: NEW has different columns on each.
CREATE FUNCTION trg_balanced_from_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW.entry_id); RETURN NULL; END $$;
CREATE FUNCTION trg_balanced_from_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW.id); RETURN NULL; END $$;
CREATE CONSTRAINT TRIGGER journal_balanced_lines AFTER INSERT OR UPDATE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_balanced_from_line();
CREATE CONSTRAINT TRIGGER journal_balanced_entry AFTER INSERT OR UPDATE ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_balanced_from_entry();

-- Immutability: posted entries/lines cannot change, except posted -> reversed status flip.
CREATE FUNCTION protect_posted_entry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND OLD.status <> 'draft' THEN
    RAISE EXCEPTION 'posted journal % cannot be deleted', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status <> 'draft' THEN
    IF NOT (OLD.status = 'posted' AND NEW.status = 'reversed'
            AND NEW.posting_date = OLD.posting_date AND NEW.memo IS NOT DISTINCT FROM OLD.memo) THEN
      RAISE EXCEPTION 'posted journal % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER journal_entry_immutable BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION protect_posted_entry();

CREATE FUNCTION protect_posted_lines() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE st text;
BEGIN
  SELECT status INTO st FROM journal_entries WHERE id = COALESCE(OLD.entry_id, NEW.entry_id);
  IF st <> 'draft' THEN
    RAISE EXCEPTION 'lines of posted journal are immutable' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER journal_lines_immutable BEFORE UPDATE OR DELETE ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION protect_posted_lines();
-- New lines may not be added to a posted entry either.
CREATE FUNCTION no_lines_on_posted() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (SELECT status FROM journal_entries WHERE id = NEW.entry_id) <> 'draft' THEN
    RAISE EXCEPTION 'cannot add lines to posted journal' USING ERRCODE = 'restrict_violation';
  END IF; RETURN NEW;
END $$;
CREATE TRIGGER journal_lines_no_insert_posted BEFORE INSERT ON journal_lines
  FOR EACH ROW EXECUTE FUNCTION no_lines_on_posted();

-- Period lock: posting into a closed (or undefined) period is rejected.
CREATE FUNCTION check_open_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'posted' AND (TG_OP = 'INSERT' OR OLD.status = 'draft') THEN
    IF NOT EXISTS (SELECT 1 FROM accounting_periods
                   WHERE NEW.posting_date BETWEEN starts_on AND ends_on AND status = 'open') THEN
      RAISE EXCEPTION 'posting date % is not in an open period', NEW.posting_date
        USING ERRCODE = 'check_violation';
    END IF;
  END IF; RETURN NEW;
END $$;
CREATE TRIGGER journal_period_open BEFORE INSERT OR UPDATE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION check_open_period();

-- Branch-owned parent/child with composite FK + RLS.
CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  number text UNIQUE NOT NULL, total numeric(14,2) NOT NULL,
  UNIQUE (id, branch_id)
);
CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  invoice_id uuid NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  external_provider text, external_ref text, idempotency_key text UNIQUE,
  UNIQUE (external_provider, external_ref),
  FOREIGN KEY (invoice_id, branch_id) REFERENCES invoices (id, branch_id) ON DELETE RESTRICT
);

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
CREATE POLICY branch_scope ON invoices USING (
  current_setting('app.all_branches', true) = 'on'
  OR branch_id = ANY (string_to_array(NULLIF(current_setting('app.branch_ids', true), ''), ',')::uuid[]));
CREATE POLICY branch_scope ON payments USING (
  current_setting('app.all_branches', true) = 'on'
  OR branch_id = ANY (string_to_array(NULLIF(current_setting('app.branch_ids', true), ''), ',')::uuid[]));

CREATE ROLE erp_app NOLOGIN NOBYPASSRLS;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO erp_app;
