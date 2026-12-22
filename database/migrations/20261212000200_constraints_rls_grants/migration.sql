-- Hand-written: constraints Prisma cannot express, append-only audit, RLS and grants.
-- Requirements: BRN-001..009, SEC-001..010 (see docs/REQUIREMENTS-TRACEABILITY.md).

-- ---------------------------------------------------------------------------------------------
-- Application role. The API connects as redbelt_app (no BYPASSRLS, not table owner).
-- Its LOGIN/PASSWORD is set per environment outside migrations (scripts/dev-db.sh, ops runbook),
-- so no secret ever lives in a migration.
-- ---------------------------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'redbelt_app') THEN
    CREATE ROLE redbelt_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

-- ---------------------------------------------------------------------------------------------
-- CHECK constraints
-- ---------------------------------------------------------------------------------------------
ALTER TABLE branches
  ADD CONSTRAINT branches_code_format CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,15}$'),
  ADD CONSTRAINT branches_name_present CHECK (length(btrim(name)) > 0),
  ADD CONSTRAINT branches_currency_format CHECK (currency ~ '^[A-Z]{3}$'),
  ADD CONSTRAINT branches_deactivation_consistent CHECK (
    (is_active AND deactivated_at IS NULL AND deactivated_by IS NULL AND deactivation_reason IS NULL)
    OR (NOT is_active AND deactivated_at IS NOT NULL AND length(btrim(coalesce(deactivation_reason, ''))) > 0)
  ),
  ADD CONSTRAINT branches_version_positive CHECK (version > 0);

ALTER TABLE users
  ADD CONSTRAINT users_email_lowercase CHECK (email = lower(email) AND position('@' in email) > 1),
  ADD CONSTRAINT users_status_valid CHECK (status IN ('active', 'disabled')),
  ADD CONSTRAINT users_failed_login_nonneg CHECK (failed_login_count >= 0);

ALTER TABLE sessions
  ADD CONSTRAINT sessions_expiry_after_creation CHECK (absolute_expires_at > created_at);

ALTER TABLE roles
  ADD CONSTRAINT roles_key_format CHECK (key ~ '^[a-z][a-z0-9_]{1,62}$'),
  ADD CONSTRAINT roles_permissions_format CHECK (
    array_position(permissions, NULL) IS NULL
    AND (cardinality(permissions) = 0
         OR array_to_string(permissions, ',') ~ '^([a-z_]+(\.[a-z_]+)+)(,[a-z_]+(\.[a-z_]+)+)*$')
  );

ALTER TABLE role_assignments
  ADD CONSTRAINT role_assignments_revocation_consistent CHECK (
    (revoked_at IS NULL AND revoked_by IS NULL AND revoke_reason IS NULL) OR (revoked_at IS NOT NULL)
  );
-- One active assignment per (user, role, branch); NULL branch (organisation-wide) counts as a value.
CREATE UNIQUE INDEX role_assignments_one_active
  ON role_assignments (user_id, role_id, branch_id) NULLS NOT DISTINCT
  WHERE revoked_at IS NULL;

ALTER TABLE employees
  ADD CONSTRAINT employees_status_valid CHECK (status IN ('active', 'inactive')),
  ADD CONSTRAINT employees_dates_ordered CHECK (left_on IS NULL OR joined_on IS NULL OR left_on >= joined_on);

ALTER TABLE employee_branch_assignments
  ADD CONSTRAINT eba_dates_ordered CHECK (end_date IS NULL OR end_date >= start_date),
  ADD CONSTRAINT eba_position_present CHECK (length(btrim(position)) > 0);
-- One open assignment per employee per branch (history rows keep end_date).
CREATE UNIQUE INDEX eba_one_open_per_branch
  ON employee_branch_assignments (employee_id, branch_id)
  WHERE end_date IS NULL;

ALTER TABLE audit_log
  ADD CONSTRAINT audit_action_present CHECK (length(btrim(action)) > 0);

-- ---------------------------------------------------------------------------------------------
-- Audit log is append-only, even for the owner role (defence against accidental edits).
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION audit_log_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_append_only();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only();

-- Branch rows are never deleted (deactivate instead).
CREATE FUNCTION forbid_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are never deleted; deactivate or end-date instead', TG_TABLE_NAME
    USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER branches_no_delete BEFORE DELETE ON branches
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER role_assignments_no_delete BEFORE DELETE ON role_assignments
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();
CREATE TRIGGER eba_no_delete BEFORE DELETE ON employee_branch_assignments
  FOR EACH ROW EXECUTE FUNCTION forbid_delete();

-- ---------------------------------------------------------------------------------------------
-- Row-level security. The API sets, per request transaction (set_config(..., true)):
--   app.all_branches = 'on'  when the caller holds any organisation-wide role assignment
--   app.branch_ids   = comma-separated branch uuids otherwise
--   app.user_id      = the authenticated user's id
-- Unset settings → no rows. Service code still filters explicitly and narrows per permission;
-- RLS is the second line of defence.
-- ---------------------------------------------------------------------------------------------
CREATE FUNCTION app_branch_visible(b uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.all_branches', true), '') = 'on'
      OR (b IS NOT NULL AND b = ANY (string_to_array(nullif(current_setting('app.branch_ids', true), ''), ',')::uuid[]))
$$;
CREATE FUNCTION app_all_branches() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.all_branches', true), '') = 'on'
$$;
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;

ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY branches_select ON branches FOR SELECT USING (app_branch_visible(id));
CREATE POLICY branches_insert ON branches FOR INSERT WITH CHECK (app_all_branches());
CREATE POLICY branches_update ON branches FOR UPDATE USING (app_branch_visible(id)) WITH CHECK (app_branch_visible(id));

ALTER TABLE employee_branch_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY eba_select ON employee_branch_assignments FOR SELECT USING (app_branch_visible(branch_id));
CREATE POLICY eba_insert ON employee_branch_assignments FOR INSERT WITH CHECK (app_branch_visible(branch_id));
CREATE POLICY eba_update ON employee_branch_assignments FOR UPDATE
  USING (app_branch_visible(branch_id)) WITH CHECK (app_branch_visible(branch_id));

-- Organisation-wide assignments (branch_id NULL) are visible only to organisation-wide callers,
-- except that a user can always read their own assignments (needed to build their access scope).
ALTER TABLE role_assignments ENABLE ROW LEVEL SECURITY;
CREATE POLICY ra_select ON role_assignments FOR SELECT
  USING (user_id = app_user_id() OR (branch_id IS NULL AND app_all_branches()) OR app_branch_visible(branch_id));
CREATE POLICY ra_insert ON role_assignments FOR INSERT
  WITH CHECK ((branch_id IS NULL AND app_all_branches()) OR (branch_id IS NOT NULL AND app_branch_visible(branch_id)));
CREATE POLICY ra_update ON role_assignments FOR UPDATE
  USING ((branch_id IS NULL AND app_all_branches()) OR (branch_id IS NOT NULL AND app_branch_visible(branch_id)))
  WITH CHECK ((branch_id IS NULL AND app_all_branches()) OR (branch_id IS NOT NULL AND app_branch_visible(branch_id)));

-- Audit: anyone authenticated may append; reading organisation-level rows (branch_id NULL)
-- requires organisation-wide scope.
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_select ON audit_log FOR SELECT
  USING ((branch_id IS NULL AND app_all_branches()) OR app_branch_visible(branch_id));
CREATE POLICY audit_insert ON audit_log FOR INSERT WITH CHECK (true);

-- ---------------------------------------------------------------------------------------------
-- Grants: no DELETE or TRUNCATE for the application anywhere ("never delete" at privilege level).
-- users / sessions / roles / employees are organisation-level tables without branch_id; access
-- to them is enforced by permission checks in services.
-- ---------------------------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO redbelt_app;
GRANT SELECT, INSERT, UPDATE ON branches, users, sessions, roles, role_assignments, employees,
  employee_branch_assignments TO redbelt_app;
GRANT SELECT, INSERT ON audit_log TO redbelt_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO redbelt_app;
GRANT EXECUTE ON FUNCTION app_branch_visible(uuid), app_all_branches(), app_user_id() TO redbelt_app;
