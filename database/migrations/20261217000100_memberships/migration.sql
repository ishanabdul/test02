-- Phase 4: membership plans and the membership lifecycle (MEM-001, MEM-003).
-- No invoicing, discounts, proration or refunds here: those wait for finance (Phase 5) and
-- OD-008..OD-012. Decisions: OD-039 (pauses), OD-040 (cancel and renew), OD-041 (plans; class_count
-- NULL = unlimited classes in the period, otherwise a number of classes to use within it).

CREATE TABLE "membership_plans" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID,
    "programme_id" UUID,
    "name" TEXT NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "class_count" INTEGER,
    "price" DECIMAL(14,3) NOT NULL,
    "registration_fee" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "currency" CHAR(3) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "membership_plans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "membership_plans_branch_id_idx" ON "membership_plans"("branch_id");
ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "membership_plans" ADD CONSTRAINT "membership_plans_programme_id_branch_id_fkey"
  FOREIGN KEY ("programme_id", "branch_id") REFERENCES "programmes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "memberships" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "plan_id" UUID NOT NULL,
    "plan_name" TEXT NOT NULL,
    "duration_months" INTEGER NOT NULL,
    "class_count" INTEGER,
    "price" DECIMAL(14,3) NOT NULL,
    "registration_fee" DECIMAL(14,3) NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "paused_from" DATE,
    "cancelled_on" DATE,
    "cancel_reason" TEXT,
    "renewed_from_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "memberships_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "memberships_renewed_from_id_idx" ON "memberships"("renewed_from_id");
CREATE INDEX "memberships_student_id_idx" ON "memberships"("student_id");
CREATE INDEX "memberships_enrolment_id_idx" ON "memberships"("enrolment_id");
CREATE INDEX "memberships_branch_id_end_date_idx" ON "memberships"("branch_id", "end_date");
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_enrolment_id_branch_id_fkey"
  FOREIGN KEY ("enrolment_id", "branch_id") REFERENCES "enrolments"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_plan_id_fkey"
  FOREIGN KEY ("plan_id") REFERENCES "membership_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_renewed_from_id_fkey"
  FOREIGN KEY ("renewed_from_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- What happened to a membership and when. Rows are history: never changed or deleted.
CREATE TABLE "membership_events" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "membership_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "from_date" DATE,
    "to_date" DATE,
    "reason" TEXT,
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "membership_events_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "membership_events_membership_id_idx" ON "membership_events"("membership_id");
ALTER TABLE "membership_events" ADD CONSTRAINT "membership_events_membership_id_fkey"
  FOREIGN KEY ("membership_id") REFERENCES "memberships"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Constraints Prisma cannot express
-- ---------------------------------------------------------------------------------------------
ALTER TABLE membership_plans
  ADD CONSTRAINT membership_plans_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT membership_plans_duration CHECK (duration_months BETWEEN 1 AND 36),
  ADD CONSTRAINT membership_plans_class_count CHECK (class_count IS NULL OR class_count BETWEEN 1 AND 500),
  ADD CONSTRAINT membership_plans_amounts CHECK (price >= 0 AND registration_fee >= 0),
  ADD CONSTRAINT membership_plans_currency CHECK (currency ~ '^[A-Z]{3}$'),
  -- A plan for one programme belongs to that programme's branch.
  ADD CONSTRAINT membership_plans_programme_needs_branch CHECK (programme_id IS NULL OR branch_id IS NOT NULL);
ALTER TABLE memberships
  ADD CONSTRAINT memberships_status_valid CHECK (status IN ('active', 'paused', 'cancelled')),
  ADD CONSTRAINT memberships_amounts CHECK (price >= 0 AND registration_fee >= 0),
  ADD CONSTRAINT memberships_class_count CHECK (class_count IS NULL OR class_count BETWEEN 1 AND 500),
  ADD CONSTRAINT memberships_currency CHECK (currency ~ '^[A-Z]{3}$'),
  -- end_date is the last day covered. A membership cancelled before it began ends the day before.
  ADD CONSTRAINT memberships_dates CHECK (end_date >= start_date - 1),
  ADD CONSTRAINT memberships_pause_consistent CHECK (
    (status = 'paused') = (paused_from IS NOT NULL)
    AND (paused_from IS NULL OR paused_from BETWEEN start_date AND end_date)
  ),
  ADD CONSTRAINT memberships_cancel_consistent CHECK (
    (status = 'cancelled') = (cancelled_on IS NOT NULL)
    AND (status <> 'cancelled' OR length(btrim(coalesce(cancel_reason, ''))) > 0)
  ),
  -- One membership at a time per enrolment: covered days never overlap.
  ADD CONSTRAINT memberships_no_overlap EXCLUDE USING gist (
    enrolment_id WITH =, daterange(start_date, end_date + 1) WITH &&
  );
-- At most one renewal that still stands per membership (a cancelled renewal can be replaced).
CREATE UNIQUE INDEX memberships_one_renewal ON memberships (renewed_from_id) WHERE status <> 'cancelled';
ALTER TABLE membership_events
  ADD CONSTRAINT membership_events_kind_valid CHECK (kind IN ('sold', 'paused', 'resumed', 'cancelled', 'renewed')),
  ADD CONSTRAINT membership_events_reason CHECK (
    kind NOT IN ('paused', 'cancelled') OR length(btrim(coalesce(reason, ''))) > 0
  );

-- Who bought what, for how much and from when never changes after the sale.
CREATE FUNCTION memberships_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.branch_id, NEW.student_id, NEW.enrolment_id, NEW.plan_id, NEW.plan_name, NEW.duration_months, NEW.class_count,
      NEW.price, NEW.registration_fee, NEW.currency, NEW.start_date, NEW.renewed_from_id)
     IS DISTINCT FROM
     (OLD.branch_id, OLD.student_id, OLD.enrolment_id, OLD.plan_id, OLD.plan_name, OLD.duration_months, OLD.class_count,
      OLD.price, OLD.registration_fee, OLD.currency, OLD.start_date, OLD.renewed_from_id) THEN
    RAISE EXCEPTION 'membership sale details cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.status = 'cancelled' THEN
    RAISE EXCEPTION 'a cancelled membership cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER memberships_guard BEFORE UPDATE ON memberships FOR EACH ROW EXECUTE FUNCTION memberships_guard();
CREATE TRIGGER membership_events_no_update BEFORE UPDATE ON membership_events FOR EACH ROW EXECUTE FUNCTION forbid_update();

CREATE TRIGGER membership_plans_no_delete BEFORE DELETE ON membership_plans FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER memberships_no_delete BEFORE DELETE ON memberships FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER membership_events_no_delete BEFORE DELETE ON membership_events FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ---------------------------------------------------------------------------------------------
-- RLS. Organisation-wide plans (branch_id NULL) are visible to everyone; only an
-- organisation-wide caller may write them.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE membership_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY membership_plans_select ON membership_plans FOR SELECT
  USING (branch_id IS NULL OR app_branch_visible(branch_id));
CREATE POLICY membership_plans_insert ON membership_plans FOR INSERT
  WITH CHECK (CASE WHEN branch_id IS NULL THEN app_all_branches() ELSE app_branch_visible(branch_id) END);
CREATE POLICY membership_plans_update ON membership_plans FOR UPDATE
  USING (CASE WHEN branch_id IS NULL THEN app_all_branches() ELSE app_branch_visible(branch_id) END)
  WITH CHECK (CASE WHEN branch_id IS NULL THEN app_all_branches() ELSE app_branch_visible(branch_id) END);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['memberships', 'membership_events'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id))', t || '_update', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON membership_plans, memberships TO redbelt_app;
GRANT SELECT, INSERT ON membership_events TO redbelt_app;
