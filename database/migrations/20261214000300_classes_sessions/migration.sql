-- Phase 4: facilities (minimal, for class rooms), classes, coaches, weekly schedules and sessions,
-- with database-enforced conflict detection. Requirements: CLS-001, CLS-002, CLS-003 (without
-- notifications), CLS-006; decisions OD-033 (session horizon), OD-034 (coach changes).

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "facilities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT,
    "capacity" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "facilities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "facilities_branch_id_name_key" ON "facilities"("branch_id", "name");
CREATE UNIQUE INDEX "facilities_id_branch_id_key" ON "facilities"("id", "branch_id");
ALTER TABLE "facilities" ADD CONSTRAINT "facilities_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "classes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "programme_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "facility_id" UUID,
    "capacity" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "classes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "classes_branch_id_name_key" ON "classes"("branch_id", "name");
CREATE UNIQUE INDEX "classes_id_branch_id_key" ON "classes"("id", "branch_id");
CREATE INDEX "classes_programme_id_idx" ON "classes"("programme_id");
ALTER TABLE "classes" ADD CONSTRAINT "classes_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Branch integrity: the programme and the facility must belong to the class's branch.
ALTER TABLE "classes" ADD CONSTRAINT "classes_programme_id_branch_id_fkey"
  FOREIGN KEY ("programme_id", "branch_id") REFERENCES "programmes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "classes" ADD CONSTRAINT "classes_facility_id_branch_id_fkey"
  FOREIGN KEY ("facility_id", "branch_id") REFERENCES "facilities"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "class_coaches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "class_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'lead',
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "added_by" UUID,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by" UUID,
    CONSTRAINT "class_coaches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "class_coaches_class_id_idx" ON "class_coaches"("class_id");
CREATE INDEX "class_coaches_employee_id_idx" ON "class_coaches"("employee_id");
ALTER TABLE "class_coaches" ADD CONSTRAINT "class_coaches_class_id_branch_id_fkey"
  FOREIGN KEY ("class_id", "branch_id") REFERENCES "classes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_coaches" ADD CONSTRAINT "class_coaches_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "class_schedules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "class_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_time" TIME(0) NOT NULL,
    "end_time" TIME(0) NOT NULL,
    "valid_from" DATE NOT NULL,
    "valid_to" DATE,
    "end_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "class_schedules_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "class_schedules_class_id_idx" ON "class_schedules"("class_id");
ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_class_id_branch_id_fkey"
  FOREIGN KEY ("class_id", "branch_id") REFERENCES "classes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "class_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "schedule_id" UUID,
    "local_date" DATE NOT NULL,
    "starts_at" TIMESTAMPTZ(6) NOT NULL,
    "ends_at" TIMESTAMPTZ(6) NOT NULL,
    "facility_id" UUID,
    "status" TEXT NOT NULL DEFAULT 'scheduled',
    "cancel_reason" TEXT,
    "cancelled_at" TIMESTAMPTZ(6),
    "cancelled_by" UUID,
    "rescheduled_from_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "class_sessions_id_branch_id_key" ON "class_sessions"("id", "branch_id");
-- A schedule produces at most one session per date (a cancelled one still counts, so regenerating
-- never brings a cancelled session back).
CREATE UNIQUE INDEX "class_sessions_schedule_id_local_date_key" ON "class_sessions"("schedule_id", "local_date");
CREATE UNIQUE INDEX "class_sessions_rescheduled_from_id_key" ON "class_sessions"("rescheduled_from_id");
CREATE INDEX "class_sessions_branch_id_starts_at_idx" ON "class_sessions"("branch_id", "starts_at");
CREATE INDEX "class_sessions_class_id_starts_at_idx" ON "class_sessions"("class_id", "starts_at");
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_class_id_branch_id_fkey"
  FOREIGN KEY ("class_id", "branch_id") REFERENCES "classes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_schedule_id_fkey"
  FOREIGN KEY ("schedule_id") REFERENCES "class_schedules"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_facility_id_branch_id_fkey"
  FOREIGN KEY ("facility_id", "branch_id") REFERENCES "facilities"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_sessions" ADD CONSTRAINT "class_sessions_rescheduled_from_id_branch_id_fkey"
  FOREIGN KEY ("rescheduled_from_id", "branch_id") REFERENCES "class_sessions"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "session_coaches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "employee_id" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'lead',
    "period" TSTZRANGE NOT NULL,
    "live" BOOLEAN NOT NULL DEFAULT true,
    "added_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "added_by" UUID,
    "removed_at" TIMESTAMPTZ(6),
    "removed_by" UUID,
    CONSTRAINT "session_coaches_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "session_coaches_session_id_idx" ON "session_coaches"("session_id");
CREATE INDEX "session_coaches_employee_id_idx" ON "session_coaches"("employee_id");
ALTER TABLE "session_coaches" ADD CONSTRAINT "session_coaches_session_id_branch_id_fkey"
  FOREIGN KEY ("session_id", "branch_id") REFERENCES "class_sessions"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "session_coaches" ADD CONSTRAINT "session_coaches_employee_id_fkey"
  FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Constraints Prisma cannot express
-- ---------------------------------------------------------------------------------------------
ALTER TABLE facilities
  ADD CONSTRAINT facilities_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT facilities_capacity_positive CHECK (capacity IS NULL OR capacity > 0);
ALTER TABLE classes
  ADD CONSTRAINT classes_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT classes_capacity_positive CHECK (capacity BETWEEN 1 AND 1000);
ALTER TABLE class_coaches
  ADD CONSTRAINT class_coaches_role_valid CHECK (role IN ('lead', 'assistant'));
CREATE UNIQUE INDEX class_coaches_one_current ON class_coaches (class_id, employee_id) WHERE removed_at IS NULL;
ALTER TABLE class_schedules
  ADD CONSTRAINT class_schedules_weekday_valid CHECK (weekday BETWEEN 1 AND 7),
  ADD CONSTRAINT class_schedules_times_valid CHECK (end_time > start_time),
  -- valid_to = valid_from - 1 means the schedule was ended before it ever ran.
  ADD CONSTRAINT class_schedules_dates_valid CHECK (valid_to IS NULL OR valid_to >= valid_from - 1);
ALTER TABLE class_sessions
  ADD CONSTRAINT class_sessions_status_valid CHECK (status IN ('scheduled', 'held', 'cancelled')),
  ADD CONSTRAINT class_sessions_times_valid CHECK (ends_at > starts_at AND ends_at - starts_at <= interval '12 hours'),
  ADD CONSTRAINT class_sessions_cancel_consistent CHECK (
    (status = 'cancelled') = (cancelled_at IS NOT NULL)
    AND (status <> 'cancelled' OR length(btrim(coalesce(cancel_reason, ''))) > 0)
  ),
  -- CLS-006: a class cannot run twice at once, and a room cannot hold two classes at once.
  ADD CONSTRAINT class_sessions_no_class_overlap EXCLUDE USING gist (
    class_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status <> 'cancelled'),
  ADD CONSTRAINT class_sessions_no_facility_overlap EXCLUDE USING gist (
    facility_id WITH =, tstzrange(starts_at, ends_at) WITH &&
  ) WHERE (status <> 'cancelled' AND facility_id IS NOT NULL);
ALTER TABLE session_coaches
  ADD CONSTRAINT session_coaches_role_valid CHECK (role IN ('lead', 'assistant')),
  -- CLS-006: a coach cannot teach two sessions at once, at any branch.
  ADD CONSTRAINT session_coaches_no_overlap EXCLUDE USING gist (
    employee_id WITH =, period WITH &&
  ) WHERE (live AND removed_at IS NULL);
CREATE UNIQUE INDEX session_coaches_one_current ON session_coaches (session_id, employee_id) WHERE removed_at IS NULL;

-- session_coaches.period/live mirror the session, so the coach exclusion constraint can see them.
CREATE FUNCTION session_coaches_fill() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s record;
BEGIN
  SELECT starts_at, ends_at, status INTO s FROM class_sessions WHERE id = NEW.session_id;
  NEW.period := tstzrange(s.starts_at, s.ends_at);
  NEW.live := s.status <> 'cancelled';
  RETURN NEW;
END $$;
CREATE TRIGGER session_coaches_fill BEFORE INSERT ON session_coaches
  FOR EACH ROW EXECUTE FUNCTION session_coaches_fill();

CREATE FUNCTION class_sessions_sync_coaches() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE session_coaches
     SET period = tstzrange(NEW.starts_at, NEW.ends_at), live = NEW.status <> 'cancelled'
   WHERE session_id = NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER class_sessions_sync_coaches AFTER UPDATE OF starts_at, ends_at, status ON class_sessions
  FOR EACH ROW EXECUTE FUNCTION class_sessions_sync_coaches();

-- A cancelled session stays cancelled; its time and class never change after it is held or cancelled.
CREATE FUNCTION class_sessions_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN
    RAISE EXCEPTION 'a cancelled session cannot be reinstated' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.class_id, NEW.branch_id, NEW.schedule_id, NEW.local_date, NEW.rescheduled_from_id)
     IS DISTINCT FROM (OLD.class_id, OLD.branch_id, OLD.schedule_id, OLD.local_date, OLD.rescheduled_from_id) THEN
    RAISE EXCEPTION 'session identity cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_sessions_guard BEFORE UPDATE ON class_sessions
  FOR EACH ROW EXECUTE FUNCTION class_sessions_guard();

CREATE TRIGGER facilities_no_delete BEFORE DELETE ON facilities FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER classes_no_delete BEFORE DELETE ON classes FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER class_coaches_no_delete BEFORE DELETE ON class_coaches FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER class_schedules_no_delete BEFORE DELETE ON class_schedules FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER class_sessions_no_delete BEFORE DELETE ON class_sessions FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER session_coaches_no_delete BEFORE DELETE ON session_coaches FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- Whether a coach is already teaching in the period, at any branch. Coaches can work at several
-- branches, so the check must see sessions the caller cannot; it answers yes/no only.
CREATE FUNCTION employee_busy(p_employee uuid, p_from timestamptz, p_to timestamptz, p_except uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM session_coaches
     WHERE employee_id = p_employee AND live AND removed_at IS NULL
       AND period && tstzrange(p_from, p_to)
       AND (p_except IS NULL OR session_id <> p_except)
  );
$$;
REVOKE ALL ON FUNCTION employee_busy(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION employee_busy(uuid, timestamptz, timestamptz, uuid) TO redbelt_app;

-- ---------------------------------------------------------------------------------------------
-- RLS: every table here belongs to a branch.
-- ---------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['facilities', 'classes', 'class_coaches', 'class_schedules', 'class_sessions', 'session_coaches'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id))', t || '_update', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON facilities, classes, class_coaches, class_schedules, class_sessions, session_coaches TO redbelt_app;
