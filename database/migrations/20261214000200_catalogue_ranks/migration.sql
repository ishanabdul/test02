-- Phase 4: academy catalogue (activities, levels, age groups, programmes) and rank history.
-- Requirements: ACT-001..003; decision OD-005 (rank history per student per activity).

CREATE TABLE "activities" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "activities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "activities_name_key" ON "activities"("name");

CREATE TABLE "levels" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "activity_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "levels_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "levels_activity_id_name_key" ON "levels"("activity_id", "name");
CREATE UNIQUE INDEX "levels_id_activity_id_key" ON "levels"("id", "activity_id");
ALTER TABLE "levels" ADD CONSTRAINT "levels_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "age_groups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" TEXT NOT NULL,
    "min_age" INTEGER,
    "max_age" INTEGER,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "age_groups_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "age_groups_name_key" ON "age_groups"("name");

CREATE TABLE "programmes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "branch_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "level_id" UUID,
    "age_group_id" UUID,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_by" UUID,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" UUID,
    CONSTRAINT "programmes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "programmes_branch_id_name_key" ON "programmes"("branch_id", "name");
CREATE UNIQUE INDEX "programmes_id_branch_id_key" ON "programmes"("id", "branch_id");
CREATE INDEX "programmes_activity_id_idx" ON "programmes"("activity_id");
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_age_group_id_fkey"
  FOREIGN KEY ("age_group_id") REFERENCES "age_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- A programme's level must belong to the programme's activity.
ALTER TABLE "programmes" ADD CONSTRAINT "programmes_level_id_activity_id_fkey"
  FOREIGN KEY ("level_id", "activity_id") REFERENCES "levels"("id", "activity_id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "student_ranks" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "student_id" UUID NOT NULL,
    "activity_id" UUID NOT NULL,
    "level_id" UUID NOT NULL,
    "awarded_on" DATE NOT NULL,
    "branch_id" UUID NOT NULL,
    "notes" TEXT,
    "recorded_by" UUID,
    "recorded_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "voided_at" TIMESTAMPTZ(6),
    "voided_by" UUID,
    "void_reason" TEXT,
    CONSTRAINT "student_ranks_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "student_ranks_student_id_activity_id_idx" ON "student_ranks"("student_id", "activity_id");
CREATE INDEX "student_ranks_branch_id_idx" ON "student_ranks"("branch_id");
ALTER TABLE "student_ranks" ADD CONSTRAINT "student_ranks_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "student_ranks" ADD CONSTRAINT "student_ranks_activity_id_fkey"
  FOREIGN KEY ("activity_id") REFERENCES "activities"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "student_ranks" ADD CONSTRAINT "student_ranks_level_id_activity_id_fkey"
  FOREIGN KEY ("level_id", "activity_id") REFERENCES "levels"("id", "activity_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "student_ranks" ADD CONSTRAINT "student_ranks_branch_id_fkey"
  FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------
-- Constraints Prisma cannot express
-- ---------------------------------------------------------------------------------------------
ALTER TABLE activities ADD CONSTRAINT activities_name_present CHECK (length(btrim(name)) > 0);
ALTER TABLE levels
  ADD CONSTRAINT levels_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT levels_sort_nonneg CHECK (sort_order >= 0);
ALTER TABLE age_groups
  ADD CONSTRAINT age_groups_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT age_groups_range_valid CHECK (
    (min_age IS NULL OR min_age BETWEEN 0 AND 120) AND (max_age IS NULL OR max_age BETWEEN 0 AND 120)
    AND (min_age IS NULL OR max_age IS NULL OR min_age <= max_age)
  );
ALTER TABLE programmes ADD CONSTRAINT programmes_name_present CHECK (length(btrim(name)) > 0);
ALTER TABLE student_ranks ADD CONSTRAINT student_ranks_void_consistent CHECK (
  (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
  OR (voided_at IS NOT NULL AND length(btrim(coalesce(void_reason, ''))) > 0)
);

-- Rank awards are history: only voiding is allowed, never editing what was awarded.
CREATE FUNCTION student_ranks_void_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.student_id, NEW.activity_id, NEW.level_id, NEW.awarded_on, NEW.branch_id, NEW.notes, NEW.recorded_by, NEW.recorded_at)
     IS DISTINCT FROM
     (OLD.student_id, OLD.activity_id, OLD.level_id, OLD.awarded_on, OLD.branch_id, OLD.notes, OLD.recorded_by, OLD.recorded_at)
     OR OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'student_ranks rows can only be voided once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER student_ranks_void_only BEFORE UPDATE ON student_ranks
  FOR EACH ROW EXECUTE FUNCTION student_ranks_void_only();

CREATE TRIGGER activities_no_delete BEFORE DELETE ON activities FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER levels_no_delete BEFORE DELETE ON levels FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER age_groups_no_delete BEFORE DELETE ON age_groups FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER programmes_no_delete BEFORE DELETE ON programmes FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER student_ranks_no_delete BEFORE DELETE ON student_ranks FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ---------------------------------------------------------------------------------------------
-- RLS. Activities, levels and age groups are an organisation-wide catalogue (no branch): access is
-- by permission in services. Programmes belong to a branch; rank rows follow the student.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE programmes ENABLE ROW LEVEL SECURITY;
CREATE POLICY programmes_select ON programmes FOR SELECT USING (app_branch_visible(branch_id));
CREATE POLICY programmes_insert ON programmes FOR INSERT WITH CHECK (app_branch_visible(branch_id));
CREATE POLICY programmes_update ON programmes FOR UPDATE
  USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id));

ALTER TABLE student_ranks ENABLE ROW LEVEL SECURITY;
CREATE POLICY sr_select ON student_ranks FOR SELECT USING (student_visible(student_id));
CREATE POLICY sr_insert ON student_ranks FOR INSERT WITH CHECK (student_visible(student_id) AND app_branch_visible(branch_id));
CREATE POLICY sr_update ON student_ranks FOR UPDATE
  USING (student_visible(student_id)) WITH CHECK (student_visible(student_id));

GRANT SELECT, INSERT, UPDATE ON activities, levels, age_groups, programmes, student_ranks TO redbelt_app;
