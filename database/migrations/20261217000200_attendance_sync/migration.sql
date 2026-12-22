-- Offline attendance sync (ATT-007, ATT-008). Every mark a device sends is kept here once, keyed by
-- the device's client_uuid, so a replayed sync returns the same answer and nothing is applied twice.
-- Marks that would overwrite someone else's change are held for review, never applied silently (OD-042).

CREATE TABLE "attendance_sync_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "client_uuid" UUID NOT NULL,
    "branch_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "student_id" UUID NOT NULL,
    "status" TEXT NOT NULL,
    "base_version" INTEGER,
    "device_id" TEXT NOT NULL,
    "recorded_at_device" TIMESTAMPTZ(6) NOT NULL,
    "user_id" UUID NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" TEXT NOT NULL,
    "reason_code" TEXT,
    "attendance_id" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "resolution" TEXT,
    "resolution_reason" TEXT,
    CONSTRAINT "attendance_sync_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "attendance_sync_items_client_uuid_key" ON "attendance_sync_items"("client_uuid");
CREATE INDEX "attendance_sync_items_branch_id_result_idx" ON "attendance_sync_items"("branch_id", "result");
ALTER TABLE "attendance_sync_items" ADD CONSTRAINT "attendance_sync_items_session_id_branch_id_fkey"
  FOREIGN KEY ("session_id", "branch_id") REFERENCES "class_sessions"("id", "branch_id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sync_items" ADD CONSTRAINT "attendance_sync_items_student_id_fkey"
  FOREIGN KEY ("student_id") REFERENCES "students"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "attendance_sync_items" ADD CONSTRAINT "attendance_sync_items_attendance_id_fkey"
  FOREIGN KEY ("attendance_id") REFERENCES "attendance"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE attendance_sync_items
  ADD CONSTRAINT attendance_sync_status_valid CHECK (status IN ('present', 'absent', 'late', 'excused')),
  ADD CONSTRAINT attendance_sync_result_valid CHECK (result IN ('applied', 'unchanged', 'needs_review', 'rejected')),
  ADD CONSTRAINT attendance_sync_device_id CHECK (length(device_id) BETWEEN 1 AND 100),
  ADD CONSTRAINT attendance_sync_resolution_valid CHECK (
    (resolved_at IS NULL AND resolved_by IS NULL AND resolution IS NULL AND resolution_reason IS NULL)
    OR (result = 'needs_review' AND resolved_at IS NOT NULL AND resolution IN ('applied', 'dismissed')
        AND length(btrim(coalesce(resolution_reason, ''))) > 0)
  );

-- What the device sent and what happened never change; only a review may be resolved, once.
CREATE FUNCTION attendance_sync_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.client_uuid, NEW.branch_id, NEW.session_id, NEW.student_id, NEW.status, NEW.base_version, NEW.device_id,
      NEW.recorded_at_device, NEW.user_id, NEW.received_at, NEW.result, NEW.reason_code)
     IS DISTINCT FROM
     (OLD.client_uuid, OLD.branch_id, OLD.session_id, OLD.student_id, OLD.status, OLD.base_version, OLD.device_id,
      OLD.recorded_at_device, OLD.user_id, OLD.received_at, OLD.result, OLD.reason_code) THEN
    RAISE EXCEPTION 'synced attendance cannot change' USING ERRCODE = 'check_violation';
  END IF;
  IF OLD.resolved_at IS NOT NULL THEN
    RAISE EXCEPTION 'this review is already resolved' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_sync_items_guard BEFORE UPDATE ON attendance_sync_items
  FOR EACH ROW EXECUTE FUNCTION attendance_sync_items_guard();
CREATE TRIGGER attendance_sync_items_no_delete BEFORE DELETE ON attendance_sync_items
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();

ALTER TABLE attendance_sync_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY attendance_sync_items_select ON attendance_sync_items FOR SELECT USING (app_branch_visible(branch_id));
CREATE POLICY attendance_sync_items_insert ON attendance_sync_items FOR INSERT WITH CHECK (app_branch_visible(branch_id));
CREATE POLICY attendance_sync_items_update ON attendance_sync_items FOR UPDATE
  USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id));
GRANT SELECT, INSERT, UPDATE ON attendance_sync_items TO redbelt_app;
