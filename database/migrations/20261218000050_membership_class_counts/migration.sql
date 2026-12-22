-- Phase 5: class-count plans (OD-041 as revised by the owner, 2026-12-18). class_count NULL means
-- unlimited classes in the period; otherwise the number of classes to use within it. A sold
-- membership keeps the count it was sold with, like its price.

ALTER TABLE "membership_plans" ADD COLUMN "class_count" INTEGER;
ALTER TABLE "memberships" ADD COLUMN "class_count" INTEGER;

ALTER TABLE membership_plans
  ADD CONSTRAINT membership_plans_class_count CHECK (class_count IS NULL OR class_count BETWEEN 1 AND 500);
ALTER TABLE memberships
  ADD CONSTRAINT memberships_class_count CHECK (class_count IS NULL OR class_count BETWEEN 1 AND 500);

CREATE OR REPLACE FUNCTION memberships_guard() RETURNS trigger LANGUAGE plpgsql AS $$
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
