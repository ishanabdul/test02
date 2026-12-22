-- Phase 4: students, guardians, emergency contacts, medical information.
-- Requirements: STU-001..004, STU-007, GRD-001..003; decisions OD-004, OD-015a.

-- Student number: 'RB-' + 6-digit organisation-wide sequence (OD-004).
CREATE SEQUENCE student_no_seq AS integer START 1 MINVALUE 1 MAXVALUE 999999 NO CYCLE;

CREATE TABLE "students" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "student_no" TEXT NOT NULL DEFAULT ('RB-' || lpad(nextval('student_no_seq')::text, 6, '0')),
    "first_name" TEXT NOT NULL,
    "last_name" TEXT NOT NULL,
    "date_of_birth" DATE,
    "gender" TEXT,
    "nationality" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "registered_branch_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "consent_guardian_id" UUID,
    "consent_recorded_at" TIMESTAMPTZ(6),
    "consent_recorded_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "students_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "students_student_no_key" ON "students"("student_no");
CREATE INDEX "students_registered_branch_id_idx" ON "students"("registered_branch_id");
CREATE INDEX "students_last_name_first_name_idx" ON "students"("last_name", "first_name");
ALTER TABLE "students" ADD CONSTRAINT "students_registered_branch_id_fkey"
  FOREIGN KEY ("registered_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "student_status_history" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "student_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT,
    "at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "by" UUID,
    CONSTRAINT "student_status_history_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "student_status_history_student_id_at_idx" ON "student_status_history"("student_id", "at");
ALTER TABLE "student_status_history" ADD CONSTRAINT "student_status_history_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "student_medical" (
    "student_id" UUID NOT NULL,
    "conditions" TEXT,
    "allergies" TEXT,
    "medication" TEXT,
    "notes" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "student_medical_pkey" PRIMARY KEY ("student_id")
);
ALTER TABLE "student_medical" ADD CONSTRAINT "student_medical_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "guardians" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "alt_phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "preferred_channel" TEXT,
    "whatsapp_opt_in" BOOLEAN NOT NULL DEFAULT false,
    "created_branch_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "guardians_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "guardians_phone_idx" ON "guardians"("phone");
CREATE INDEX "guardians_created_branch_id_idx" ON "guardians"("created_branch_id");
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_created_branch_id_fkey"
  FOREIGN KEY ("created_branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "student_guardians" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "student_id" UUID NOT NULL,
    "guardian_id" UUID NOT NULL,
    "relationship" TEXT NOT NULL,
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "is_billing" BOOLEAN NOT NULL DEFAULT false,
    "is_emergency" BOOLEAN NOT NULL DEFAULT false,
    "can_pickup" BOOLEAN NOT NULL DEFAULT false,
    "ended_at" TIMESTAMPTZ(6),
    "ended_by" UUID,
    "end_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "student_guardians_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "student_guardians_student_id_idx" ON "student_guardians"("student_id");
CREATE INDEX "student_guardians_guardian_id_idx" ON "student_guardians"("guardian_id");
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "student_guardians" ADD CONSTRAINT "student_guardians_guardian_id_fkey"
  FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "students" ADD CONSTRAINT "students_consent_guardian_id_fkey"
  FOREIGN KEY ("consent_guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "emergency_contacts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "student_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "relationship" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "emergency_contacts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "emergency_contacts_student_id_idx" ON "emergency_contacts"("student_id");
ALTER TABLE "emergency_contacts" ADD CONSTRAINT "emergency_contacts_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Constraints Prisma cannot express
-- ---------------------------------------------------------------------------------------------
ALTER TABLE students
  ADD CONSTRAINT students_no_format CHECK (student_no ~ '^RB-[0-9]{6}$'),
  ADD CONSTRAINT students_names_present CHECK (length(btrim(first_name)) > 0 AND length(btrim(last_name)) > 0),
  ADD CONSTRAINT students_status_valid CHECK (status IN ('active', 'withdrawn')),
  ADD CONSTRAINT students_gender_valid CHECK (gender IS NULL OR gender IN ('female', 'male')),
  ADD CONSTRAINT students_email_lowercase CHECK (email IS NULL OR email = lower(email)),
  ADD CONSTRAINT students_dob_sane CHECK (date_of_birth IS NULL OR date_of_birth > DATE '1900-01-01'),
  ADD CONSTRAINT students_consent_complete CHECK (
    (consent_guardian_id IS NULL AND consent_recorded_at IS NULL AND consent_recorded_by IS NULL)
    OR (consent_guardian_id IS NOT NULL AND consent_recorded_at IS NOT NULL)
  ),
  ADD CONSTRAINT students_version_positive CHECK (version > 0);

ALTER TABLE student_status_history
  ADD CONSTRAINT ssh_status_valid CHECK (status IN ('active', 'withdrawn'));

ALTER TABLE guardians
  ADD CONSTRAINT guardians_name_present CHECK (length(btrim(full_name)) > 0),
  ADD CONSTRAINT guardians_phone_e164 CHECK (phone ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT guardians_alt_phone_e164 CHECK (alt_phone IS NULL OR alt_phone ~ '^\+[1-9][0-9]{6,14}$'),
  ADD CONSTRAINT guardians_email_lowercase CHECK (email IS NULL OR email = lower(email)),
  ADD CONSTRAINT guardians_channel_valid CHECK (preferred_channel IS NULL OR preferred_channel IN ('phone', 'whatsapp', 'email'));

ALTER TABLE student_guardians
  ADD CONSTRAINT sg_relationship_present CHECK (length(btrim(relationship)) > 0),
  ADD CONSTRAINT sg_end_consistent CHECK (
    (ended_at IS NULL AND ended_by IS NULL AND end_reason IS NULL)
    OR (ended_at IS NOT NULL AND length(btrim(coalesce(end_reason, ''))) > 0)
  );
-- One open link per student/guardian pair; one open primary contact per student.
CREATE UNIQUE INDEX sg_one_open_link ON student_guardians (student_id, guardian_id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX sg_one_primary ON student_guardians (student_id) WHERE ended_at IS NULL AND is_primary;

ALTER TABLE emergency_contacts
  ADD CONSTRAINT ec_fields_present CHECK (length(btrim(name)) > 0 AND length(btrim(relationship)) > 0),
  ADD CONSTRAINT ec_phone_e164 CHECK (phone ~ '^\+[1-9][0-9]{6,14}$');

-- People records are never deleted (withdraw, end-date or deactivate instead).
CREATE TRIGGER students_no_delete BEFORE DELETE ON students FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER ssh_no_delete BEFORE DELETE ON student_status_history FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER student_medical_no_delete BEFORE DELETE ON student_medical FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER guardians_no_delete BEFORE DELETE ON guardians FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER sg_no_delete BEFORE DELETE ON student_guardians FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER ec_no_delete BEFORE DELETE ON emergency_contacts FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ---------------------------------------------------------------------------------------------
-- Duplicate detection (STU-007, BR-STU-03 proposed): a normalised name key.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION person_name_key(first text, last text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT regexp_replace(lower(btrim(first) || ' ' || btrim(last)), '[^[:alnum:]]+', ' ', 'g')
$$;
CREATE INDEX students_name_key_idx ON students (person_name_key(first_name, last_name), date_of_birth);

-- Counts possible duplicates in ALL branches without revealing them: the caller learns only how many
-- matches exist outside the rows RLS lets it see. SECURITY DEFINER runs as the table owner.
CREATE FUNCTION student_duplicate_count(p_first text, p_last text, p_dob date, p_guardian_phone text)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT count(DISTINCT s.id)::integer
  FROM students s
  WHERE (
      (p_dob IS NOT NULL AND s.date_of_birth = p_dob
        AND person_name_key(s.first_name, s.last_name) = person_name_key(p_first, p_last))
      OR (p_guardian_phone IS NOT NULL AND lower(btrim(s.last_name)) = lower(btrim(p_last))
        AND EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
                    WHERE sg.student_id = s.id AND sg.ended_at IS NULL AND g.phone = p_guardian_phone))
    )
$$;
REVOKE ALL ON FUNCTION student_duplicate_count(text, text, date, text) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------
-- Row-level security. A student is visible when its registered branch is visible. (Enrolments at
-- other branches will widen this in a later migration by replacing student_visible.)
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION student_visible(p_student uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM students s WHERE s.id = p_student AND app_branch_visible(s.registered_branch_id))
$$;

ALTER TABLE students ENABLE ROW LEVEL SECURITY;
CREATE POLICY students_select ON students FOR SELECT USING (app_branch_visible(registered_branch_id));
CREATE POLICY students_insert ON students FOR INSERT WITH CHECK (app_branch_visible(registered_branch_id));
CREATE POLICY students_update ON students FOR UPDATE
  USING (app_branch_visible(registered_branch_id)) WITH CHECK (app_branch_visible(registered_branch_id));

ALTER TABLE student_status_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY ssh_select ON student_status_history FOR SELECT USING (student_visible(student_id));
CREATE POLICY ssh_insert ON student_status_history FOR INSERT WITH CHECK (student_visible(student_id));

ALTER TABLE student_medical ENABLE ROW LEVEL SECURITY;
CREATE POLICY sm_select ON student_medical FOR SELECT USING (student_visible(student_id));
CREATE POLICY sm_insert ON student_medical FOR INSERT WITH CHECK (student_visible(student_id));
CREATE POLICY sm_update ON student_medical FOR UPDATE
  USING (student_visible(student_id)) WITH CHECK (student_visible(student_id));

-- A guardian is visible from the branch that created it and wherever one of their students is visible.
ALTER TABLE guardians ENABLE ROW LEVEL SECURITY;
CREATE POLICY guardians_select ON guardians FOR SELECT USING (
  app_branch_visible(created_branch_id)
  OR EXISTS (SELECT 1 FROM student_guardians sg WHERE sg.guardian_id = guardians.id AND student_visible(sg.student_id))
);
CREATE POLICY guardians_insert ON guardians FOR INSERT WITH CHECK (app_branch_visible(created_branch_id));
CREATE POLICY guardians_update ON guardians FOR UPDATE USING (
  app_branch_visible(created_branch_id)
  OR EXISTS (SELECT 1 FROM student_guardians sg WHERE sg.guardian_id = guardians.id AND student_visible(sg.student_id))
);

ALTER TABLE student_guardians ENABLE ROW LEVEL SECURITY;
CREATE POLICY sg_select ON student_guardians FOR SELECT USING (student_visible(student_id));
CREATE POLICY sg_insert ON student_guardians FOR INSERT WITH CHECK (student_visible(student_id));
CREATE POLICY sg_update ON student_guardians FOR UPDATE
  USING (student_visible(student_id)) WITH CHECK (student_visible(student_id));

ALTER TABLE emergency_contacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY ec_select ON emergency_contacts FOR SELECT USING (student_visible(student_id));
CREATE POLICY ec_insert ON emergency_contacts FOR INSERT WITH CHECK (student_visible(student_id));
CREATE POLICY ec_update ON emergency_contacts FOR UPDATE
  USING (student_visible(student_id)) WITH CHECK (student_visible(student_id));

GRANT SELECT, INSERT, UPDATE ON students, student_medical, guardians, student_guardians, emergency_contacts TO redbelt_app;
GRANT SELECT, INSERT ON student_status_history TO redbelt_app;
GRANT USAGE ON SEQUENCE student_no_seq TO redbelt_app;
GRANT EXECUTE ON FUNCTION student_visible(uuid), person_name_key(text, text),
  student_duplicate_count(text, text, date, text) TO redbelt_app;
