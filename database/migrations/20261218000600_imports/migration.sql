-- Phase 9: controlled spreadsheet import (MIG-001..006). Upload → validate → preview → approve/commit →
-- undo while nothing depends on the imported records. Nothing is deleted: an undo withdraws.

CREATE TABLE "import_batches" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "kind" TEXT NOT NULL,
    "file_name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'validated',
    "total_rows" INTEGER NOT NULL,
    "valid_rows" INTEGER NOT NULL,
    "error_rows" INTEGER NOT NULL,
    "duplicate_rows" INTEGER NOT NULL,
    "created_count" INTEGER,
    "uploaded_by" UUID NOT NULL,
    "committed_by" UUID,
    "committed_at" TIMESTAMPTZ(6),
    "rolled_back_by" UUID,
    "rolled_back_at" TIMESTAMPTZ(6),
    "rollback_reason" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "import_batches_kind" CHECK (kind IN ('students')),
    CONSTRAINT "import_batches_status" CHECK (status IN ('validated', 'committed', 'rolled_back', 'discarded')),
    CONSTRAINT "import_batches_committed" CHECK ((status IN ('committed', 'rolled_back')) = (committed_at IS NOT NULL)),
    CONSTRAINT "import_batches_rolled_back" CHECK ((status = 'rolled_back') = (rolled_back_at IS NOT NULL AND rollback_reason IS NOT NULL))
);
CREATE INDEX "import_batches_created_at_idx" ON "import_batches"("created_at");

CREATE TABLE "import_rows" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "batch_id" UUID NOT NULL,
    "row_number" INTEGER NOT NULL,
    "raw" JSONB NOT NULL,
    "data" JSONB,
    "status" TEXT NOT NULL,
    "messages" JSONB NOT NULL DEFAULT '[]',
    "student_id" UUID,
    "guardian_id" UUID,
    "guardian_reused" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "import_rows_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "import_rows_status" CHECK (status IN ('valid', 'error', 'duplicate'))
);
CREATE UNIQUE INDEX "import_rows_batch_id_row_number_key" ON "import_rows"("batch_id", "row_number");
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_batch_id_fkey"
  FOREIGN KEY ("batch_id") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "import_rows" ADD CONSTRAINT "import_rows_guardian_id_fkey"
  FOREIGN KEY ("guardian_id") REFERENCES "guardians"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Every record an import creates is tagged with its batch.
ALTER TABLE "students" ADD COLUMN "import_batch_id" UUID;
ALTER TABLE "guardians" ADD COLUMN "import_batch_id" UUID;
CREATE INDEX "students_import_batch_id_idx" ON "students"("import_batch_id");
CREATE INDEX "guardians_import_batch_id_idx" ON "guardians"("import_batch_id");
ALTER TABLE "students" ADD CONSTRAINT "students_import_batch_id_fkey"
  FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "guardians" ADD CONSTRAINT "guardians_import_batch_id_fkey"
  FOREIGN KEY ("import_batch_id") REFERENCES "import_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Status moves only forward: validated → committed | discarded; committed → rolled_back.
CREATE FUNCTION import_batches_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> OLD.status AND NOT (
       (OLD.status = 'validated' AND NEW.status IN ('committed', 'discarded'))
    OR (OLD.status = 'committed' AND NEW.status = 'rolled_back')) THEN
    RAISE EXCEPTION 'import batch cannot go from % to %', OLD.status, NEW.status USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.uploaded_by <> OLD.uploaded_by OR NEW.file_name <> OLD.file_name OR NEW.kind <> OLD.kind THEN
    RAISE EXCEPTION 'import batch details cannot change' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER import_batches_guard BEFORE UPDATE ON import_batches FOR EACH ROW EXECUTE FUNCTION import_batches_guard();

CREATE TRIGGER import_batches_no_delete BEFORE DELETE ON import_batches FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER import_rows_no_delete BEFORE DELETE ON import_rows FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- Imports span branches, so they are organisation-wide work (OD-047).
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['import_batches', 'import_rows'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR SELECT USING (app_all_branches())', t || '_select', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR INSERT WITH CHECK (app_all_branches())', t || '_insert', t);
    EXECUTE format('CREATE POLICY %I ON %I FOR UPDATE USING (app_all_branches()) WITH CHECK (app_all_branches())', t || '_update', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON import_batches, import_rows TO redbelt_app;
