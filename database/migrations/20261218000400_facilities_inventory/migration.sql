-- Phase 7: facility bookings (FAC-001..004) and inventory (INV-001..004). Unconfirmed rules are
-- defaults in OPEN-DECISIONS OD-045 (bookings) and OD-013 (stock valued at weighted average cost).

-- New system accounts for stock.
INSERT INTO accounts (code, name, type, system_key) VALUES
  ('1200', 'Stock (inventory)', 'asset', 'inventory'),
  ('1900', 'Transfers between branches', 'asset', 'interbranch'),
  ('4020', 'Sales of goods', 'income', 'sales_income'),
  ('5100', 'Cost of goods sold', 'expense', 'cogs'),
  ('5110', 'Stock written off', 'expense', 'stock_writeoff')
ON CONFLICT DO NOTHING;

ALTER TABLE journal_entries DROP CONSTRAINT journal_entries_source;
ALTER TABLE journal_entries ADD CONSTRAINT journal_entries_source CHECK (source_type IN
  ('invoice', 'invoice_void', 'payment', 'credit_applied', 'refund', 'expense', 'expense_void',
   'payroll', 'payroll_payment', 'stock'));

ALTER TABLE invoice_lines DROP CONSTRAINT invoice_lines_kind;
ALTER TABLE invoice_lines ADD CONSTRAINT invoice_lines_kind CHECK (kind IN ('membership', 'registration', 'other', 'product'));

-- ---------------------------------------------------------------------------------------------
-- Facility bookings. A booking never overlaps another booking or a class session in the same
-- facility (checked under a per-facility lock in both directions).
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "facility_bookings" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "facility_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "customer_name" TEXT,
    "customer_phone" TEXT,
    "employee_id" UUID,
    "price" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'booked',
    "cancel_reason" TEXT,
    "note" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_by" UUID,
    CONSTRAINT "facility_bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT facility_bookings_kind CHECK (kind IN ('internal', 'external')),
    CONSTRAINT facility_bookings_status CHECK (status IN ('booked', 'cancelled')),
    CONSTRAINT facility_bookings_times CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '24 hours'),
    CONSTRAINT facility_bookings_title CHECK (length(btrim(title)) > 0),
    CONSTRAINT facility_bookings_price CHECK (price >= 0),
    CONSTRAINT facility_bookings_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT facility_bookings_external_customer CHECK (kind = 'internal' OR customer_name IS NOT NULL),
    CONSTRAINT facility_bookings_no_overlap EXCLUDE USING gist (
      facility_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status = 'booked')
);
CREATE INDEX "facility_bookings_branch_id_starts_at_idx" ON "facility_bookings"("branch_id", "starts_at");
ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_facility_id_branch_id_fkey"
  FOREIGN KEY ("facility_id", "branch_id") REFERENCES "facilities"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "facility_bookings" ADD CONSTRAINT "facility_bookings_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE FUNCTION facility_bookings_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'cancelled' THEN
      RAISE EXCEPTION 'a cancelled booking cannot change' USING ERRCODE = 'check_violation';
    END IF;
    IF (NEW.id, NEW.branch_id, NEW.facility_id, NEW.kind, NEW.currency) IS DISTINCT FROM
       (OLD.id, OLD.branch_id, OLD.facility_id, OLD.kind, OLD.currency) THEN
      RAISE EXCEPTION 'a booking keeps its facility and kind' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF NEW.status = 'booked' THEN
    PERFORM pg_advisory_xact_lock(hashtext('facility:' || NEW.facility_id::text));
    IF EXISTS (SELECT 1 FROM class_sessions s WHERE s.facility_id = NEW.facility_id AND s.status <> 'cancelled'
               AND tstzrange(s.starts_at, s.ends_at) && tstzrange(NEW.starts_at, NEW.ends_at)) THEN
      RAISE EXCEPTION 'the facility has a class then' USING ERRCODE = '23P01', HINT = 'FACILITY_HAS_CLASS';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facility_bookings_guard BEFORE INSERT OR UPDATE ON facility_bookings
  FOR EACH ROW EXECUTE FUNCTION facility_bookings_guard();

-- The other direction: a class session may not take a facility that is booked.
CREATE FUNCTION class_sessions_check_bookings() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.facility_id IS NOT NULL AND NEW.status <> 'cancelled' THEN
    PERFORM pg_advisory_xact_lock(hashtext('facility:' || NEW.facility_id::text));
    IF EXISTS (SELECT 1 FROM facility_bookings b WHERE b.facility_id = NEW.facility_id AND b.status = 'booked'
               AND tstzrange(b.starts_at, b.ends_at) && tstzrange(NEW.starts_at, NEW.ends_at)) THEN
      RAISE EXCEPTION 'the facility is booked then' USING ERRCODE = '23P01', HINT = 'FACILITY_BOOKED';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_sessions_check_bookings BEFORE INSERT OR UPDATE OF facility_id, starts_at, ends_at, status
  ON class_sessions FOR EACH ROW EXECUTE FUNCTION class_sessions_check_bookings();

-- ---------------------------------------------------------------------------------------------
-- Inventory: an organisation-wide item catalogue and suppliers; stock per branch from an
-- append-only movement ledger. Stock never goes below zero.
-- ---------------------------------------------------------------------------------------------
CREATE TABLE "inventory_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "unit" TEXT NOT NULL DEFAULT 'each',
    "sale_price" DECIMAL(14,3),
    "currency" CHAR(3) NOT NULL,
    "reorder_level" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_by" UUID,
    CONSTRAINT "inventory_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT inventory_items_sku CHECK (sku ~ '^[A-Za-z0-9._-]{1,40}$'),
    CONSTRAINT inventory_items_name CHECK (length(btrim(name)) > 0),
    CONSTRAINT inventory_items_price CHECK (sale_price IS NULL OR sale_price >= 0),
    CONSTRAINT inventory_items_currency CHECK (currency ~ '^[A-Z]{3}$'),
    CONSTRAINT inventory_items_reorder CHECK (reorder_level >= 0)
);
CREATE UNIQUE INDEX "inventory_items_sku_key" ON "inventory_items"("sku");

CREATE TABLE "suppliers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT suppliers_name CHECK (length(btrim(name)) > 0)
);
CREATE UNIQUE INDEX "suppliers_name_key" ON "suppliers"("name");

CREATE TABLE "stock_movements" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "item_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "value" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "supplier_id" UUID,
    "student_id" UUID,
    "invoice_id" UUID,
    "transfer_id" UUID,
    "reference" TEXT,
    "reason" TEXT,
    "moved_on" DATE NOT NULL,
    "journal_entry_id" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "created_by" UUID,
    CONSTRAINT "stock_movements_pkey" PRIMARY KEY ("id"),
    CONSTRAINT stock_movements_kind CHECK (kind IN ('receipt', 'sale', 'issue', 'adjustment', 'transfer_out', 'transfer_in')),
    CONSTRAINT stock_movements_sign CHECK (
      (kind IN ('receipt', 'transfer_in') AND quantity > 0)
      OR (kind IN ('sale', 'issue', 'transfer_out') AND quantity < 0)
      OR (kind = 'adjustment' AND quantity <> 0)),
    CONSTRAINT stock_movements_cost CHECK (unit_cost >= 0),
    CONSTRAINT stock_movements_reason CHECK (kind NOT IN ('issue', 'adjustment') OR length(btrim(reason)) >= 3)
);
CREATE INDEX "stock_movements_branch_item_idx" ON "stock_movements"("branch_id", "item_id", "created_at");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_item_id_fkey"
  FOREIGN KEY ("item_id") REFERENCES "inventory_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_supplier_id_fkey"
  FOREIGN KEY ("supplier_id") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_invoice_id_fkey"
  FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_journal_entry_id_fkey"
  FOREIGN KEY ("journal_entry_id") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Stock on hand never goes below zero at a branch (checked after each movement, under a lock).
CREATE FUNCTION stock_movements_not_negative() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE q bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('stock:' || NEW.branch_id::text || ':' || NEW.item_id::text));
  SELECT coalesce(sum(quantity), 0) INTO q FROM stock_movements WHERE branch_id = NEW.branch_id AND item_id = NEW.item_id;
  IF q + NEW.quantity < 0 THEN
    RAISE EXCEPTION 'not enough stock' USING ERRCODE = 'check_violation', HINT = 'NOT_ENOUGH_STOCK';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movements_not_negative BEFORE INSERT ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stock_movements_not_negative();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['facility_bookings', 'inventory_items', 'suppliers', 'stock_movements'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION forbid_delete()',
      t || '_no_delete', t);
  END LOOP;
END $$;
-- stock_movements.journal_entry_id is set once, right after posting; nothing else changes.
CREATE FUNCTION stock_movements_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.journal_entry_id IS NOT NULL OR
     (to_jsonb(NEW) - 'journal_entry_id') IS DISTINCT FROM (to_jsonb(OLD) - 'journal_entry_id') THEN
    RAISE EXCEPTION 'stock movements cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movements_guard BEFORE UPDATE ON stock_movements FOR EACH ROW EXECUTE FUNCTION stock_movements_guard();

-- RLS: bookings and movements by branch; catalogue and suppliers readable by any signed-in user,
-- changed only by organisation-wide callers.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['facility_bookings', 'stock_movements'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id))', t || '_update', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['inventory_items', 'suppliers'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_user_id() IS NOT NULL)', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_all_branches())', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_all_branches()) WITH CHECK (app_all_branches())', t || '_update', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON facility_bookings, inventory_items, suppliers, stock_movements TO redbelt_app;
