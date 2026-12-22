-- Phase 4: programme enrolments, class membership with places and a waiting list, and attendance
-- with a correction history. Requirements: CLS-004, ATT-001..005; decisions OD-006, OD-007,
-- OD-036 (enrolment at the registered branch), OD-037 (waiting list placement).

CREATE TABLE "enrolments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "programme_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "end_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "enrolments_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "enrolments_id_branch_id_key" ON "enrolments"("id", "branch_id");
CREATE INDEX "enrolments_student_id_idx" ON "enrolments"("student_id");
CREATE INDEX "enrolments_programme_id_idx" ON "enrolments"("programme_id");
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "enrolments" ADD CONSTRAINT "enrolments_programme_id_branch_id_fkey"
  FOREIGN KEY ("programme_id", "branch_id") REFERENCES "programmes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "class_members" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "joined_on" DATE NOT NULL,
    "left_on" DATE,
    "left_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "class_members_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "class_members_class_id_idx" ON "class_members"("class_id");
CREATE INDEX "class_members_student_id_idx" ON "class_members"("student_id");
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_class_id_branch_id_fkey"
  FOREIGN KEY ("class_id", "branch_id") REFERENCES "classes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_enrolment_id_branch_id_fkey"
  FOREIGN KEY ("enrolment_id", "branch_id") REFERENCES "enrolments"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "class_members" ADD CONSTRAINT "class_members_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "waitlist_entries" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "class_id" UUID NOT NULL,
    "enrolment_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "resolution_reason" TEXT,
    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "waitlist_entries_class_id_idx" ON "waitlist_entries"("class_id");
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_class_id_branch_id_fkey"
  FOREIGN KEY ("class_id", "branch_id") REFERENCES "classes"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_enrolment_id_branch_id_fkey"
  FOREIGN KEY ("enrolment_id", "branch_id") REFERENCES "enrolments"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "attendance" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "class_member_id" UUID,
    "status" TEXT NOT NULL,
    "is_makeup" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "recorded_by" UUID,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "client_uuid" UUID,
    "device_id" TEXT,
    "recorded_at_device" TIMESTAMPTZ(6),
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);
-- ATT-004: one record per student per session.
CREATE UNIQUE INDEX "attendance_session_id_student_id_key" ON "attendance"("session_id", "student_id");
CREATE UNIQUE INDEX "attendance_client_uuid_key" ON "attendance"("client_uuid");
CREATE INDEX "attendance_student_id_idx" ON "attendance"("student_id");
CREATE INDEX "attendance_branch_id_recorded_at_idx" ON "attendance"("branch_id", "recorded_at");
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_session_id_branch_id_fkey"
  FOREIGN KEY ("session_id", "branch_id") REFERENCES "class_sessions"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_class_member_id_fkey"
  FOREIGN KEY ("class_member_id") REFERENCES "class_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ATT-003: every change to a mark after it was first recorded, with who, when and (for
-- corrections after the edit window) why.
CREATE TABLE "attendance_changes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "attendance_id" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "old_status" TEXT NOT NULL,
    "new_status" TEXT NOT NULL,
    "reason" TEXT,
    "changed_by" UUID,
    "changed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "attendance_changes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "attendance_changes_attendance_id_idx" ON "attendance_changes"("attendance_id");
ALTER TABLE "attendance_changes" ADD CONSTRAINT "attendance_changes_attendance_id_fkey"
  FOREIGN KEY ("attendance_id") REFERENCES "attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Constraints Prisma cannot express
-- ---------------------------------------------------------------------------------------------
ALTER TABLE enrolments
  ADD CONSTRAINT enrolments_status_valid CHECK (status IN ('active', 'ended')),
  ADD CONSTRAINT enrolments_end_consistent CHECK (
    (status = 'active' AND end_date IS NULL) OR (status = 'ended' AND end_date IS NOT NULL AND end_date >= start_date)
  );
CREATE UNIQUE INDEX enrolments_one_active ON enrolments (student_id, programme_id) WHERE status = 'active';
ALTER TABLE class_members
  ADD CONSTRAINT class_members_dates_valid CHECK (left_on IS NULL OR left_on >= joined_on);
CREATE UNIQUE INDEX class_members_one_current ON class_members (class_id, student_id) WHERE left_on IS NULL;
ALTER TABLE waitlist_entries
  ADD CONSTRAINT waitlist_status_valid CHECK (status IN ('waiting', 'placed', 'removed')),
  ADD CONSTRAINT waitlist_resolved_consistent CHECK ((status = 'waiting') = (resolved_at IS NULL));
CREATE UNIQUE INDEX waitlist_one_waiting ON waitlist_entries (class_id, student_id) WHERE status = 'waiting';
ALTER TABLE attendance
  ADD CONSTRAINT attendance_status_valid CHECK (status IN ('present', 'absent', 'late', 'excused'));
ALTER TABLE attendance_changes
  ADD CONSTRAINT attendance_changes_kind_valid CHECK (kind IN ('edit', 'correction')),
  ADD CONSTRAINT attendance_changes_reason CHECK (kind = 'edit' OR length(btrim(coalesce(reason, ''))) > 0);

-- Attendance identity never changes; only the status, note and bookkeeping columns move.
CREATE FUNCTION attendance_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.session_id, NEW.student_id, NEW.branch_id, NEW.class_member_id, NEW.is_makeup, NEW.recorded_by, NEW.recorded_at, NEW.client_uuid)
     IS DISTINCT FROM
     (OLD.session_id, OLD.student_id, OLD.branch_id, OLD.class_member_id, OLD.is_makeup, OLD.recorded_by, OLD.recorded_at, OLD.client_uuid) THEN
    RAISE EXCEPTION 'attendance identity cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_guard BEFORE UPDATE ON attendance FOR EACH ROW EXECUTE FUNCTION attendance_guard();
CREATE FUNCTION forbid_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are history and cannot be changed', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER attendance_changes_no_update BEFORE UPDATE ON attendance_changes FOR EACH ROW EXECUTE FUNCTION forbid_update();

CREATE TRIGGER enrolments_no_delete BEFORE DELETE ON enrolments FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER class_members_no_delete BEFORE DELETE ON class_members FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER waitlist_entries_no_delete BEFORE DELETE ON waitlist_entries FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER attendance_no_delete BEFORE DELETE ON attendance FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER attendance_changes_no_delete BEFORE DELETE ON attendance_changes FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ---------------------------------------------------------------------------------------------
-- RLS: every table here belongs to a branch.
-- ---------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['enrolments', 'class_members', 'waitlist_entries', 'attendance', 'attendance_changes'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_branch_visible(branch_id))', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_branch_visible(branch_id))', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id))', t || '_update', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON enrolments, class_members, waitlist_entries, attendance TO redbelt_app;
GRANT SELECT, INSERT ON attendance_changes TO redbelt_app;
