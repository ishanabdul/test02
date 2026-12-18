-- Phase 5 review fix: a month is opened automatically on its first posting, but never one that lies
-- before a closed month. Otherwise an untouched past month could take new entries after later months
-- were closed and reported (BR-FIN closed periods are locked).

CREATE OR REPLACE FUNCTION journal_entries_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
    IF NOT EXISTS (SELECT 1 FROM accounting_periods WHERE NEW.posting_date BETWEEN starts_on AND ends_on) THEN
      IF EXISTS (SELECT 1 FROM accounting_periods WHERE status = 'closed' AND starts_on > NEW.posting_date) THEN
        RAISE EXCEPTION 'posting date % is before a closed period', NEW.posting_date USING ERRCODE = 'P0001',
          HINT = 'PERIOD_CLOSED';
      END IF;
      INSERT INTO accounting_periods (starts_on, ends_on)
        VALUES (date_trunc('month', NEW.posting_date)::date,
                (date_trunc('month', NEW.posting_date) + interval '1 month - 1 day')::date)
        ON CONFLICT (starts_on) DO NOTHING;
    END IF;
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
