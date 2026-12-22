"use client";
import { Alert, Badge, EmptyState, ErrorState, Field, Icon, Modal, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { TempPassword } from "@/components/temp-password";
import { userStatus } from "@/components/user-status";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Role, RoleAssignment, User } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Detail = User & { roleAssignments: RoleAssignment[] };
type Action = { kind: "disable" | "enable" | "reset" } | { kind: "revoke"; ra: RoleAssignment };

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { me, branches, branchName, canOrgWide } = useSession();
  const toast = useToast();
  const allowed = canOrgWide("security.users.manage");
  const q = useApi<Detail>(allowed ? `/users/${id}` : null);
  const [assigning, setAssigning] = useState(false);
  const roles = useApi<{ data: Role[] }>(assigning ? "/roles" : null);
  const [form, setForm] = useState({
    roleId: "",
    scope: "branch" as "branch" | "organisation",
    branchId: "",
  });
  const [action, setAction] = useState<Action | null>(null);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [temp, setTemp] = useState<string | null>(null);
  const [showRevoked, setShowRevoked] = useState(false);

  if (!allowed)
    return (
      <div className="page">
        <section className="card">
          <div className="card__body subtle">
            Managing users needs organisation-wide user administration rights.
          </div>
        </section>
      </div>
    );
  if (q.error)
    return (
      <div className="page">
        <Crumb />
        <section className="card">
          <ErrorState
            message={q.status === 404 ? "This user does not exist." : q.error}
            onRetry={q.status === 404 ? undefined : q.reload}
          />
        </section>
      </div>
    );
  const u = q.data;
  if (!u)
    return (
      <div className="page" aria-busy="true">
        <Crumb />
        <div className="skeleton" style={{ height: 32, width: 280 }} />
      </div>
    );
  const self = u.id === me.user.id;
  const active = u.roleAssignments.filter((r) => r.isActive);
  const revoked = u.roleAssignments.filter((r) => !r.isActive);

  async function assign() {
    const errs: Record<string, string> = {};
    if (!form.roleId) errs.roleId = "Choose a role.";
    if (form.scope === "branch" && !form.branchId) errs.branchId = "Choose the branch.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await api(`/users/${id}/role-assignments`, {
        method: "POST",
        body: { roleId: form.roleId, branchId: form.scope === "organisation" ? null : form.branchId },
      });
      toast("Role assigned");
      setAssigning(false);
      q.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else if (e instanceof ApiError && e.code === "ASSIGNMENT_EXISTS")
        setFailure("This user already has that role at that scope.");
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function runAction() {
    if (!action) return;
    if (reason.trim().length < 3) return setErrors({ reason: "Give a reason (at least 3 characters)." });
    setErrors({});
    setBusy(true);
    setFailure(null);
    try {
      const body = { reason: reason.trim() };
      if (action.kind === "revoke") {
        await api(`/role-assignments/${action.ra.id}/revoke`, { method: "POST", body });
        toast(`${action.ra.roleName} revoked`);
      } else if (action.kind === "reset") {
        const r = await api<{ temporaryPassword: string }>(`/users/${id}/reset-password`, {
          method: "POST",
          body,
        });
        setTemp(r.data.temporaryPassword);
      } else {
        await api(`/users/${id}/${action.kind}`, { method: "POST", body });
        toast(action.kind === "disable" ? "User disabled and signed out" : "User enabled");
      }
      setAction(null);
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const open = (a: Action) => {
    setReason("");
    setErrors({});
    setFailure(null);
    setAction(a);
  };
  const scopeLabel = (r: RoleAssignment) =>
    r.branchId ? branchName(r.branchId) : "All branches (organisation)";
  const title =
    action?.kind === "revoke"
      ? `Revoke ${action.ra.roleName}?`
      : action?.kind === "disable"
        ? `Disable ${u.fullName}?`
        : action?.kind === "enable"
          ? `Enable ${u.fullName}?`
          : `Reset ${u.fullName}'s password?`;
  const explain =
    action?.kind === "revoke"
      ? `${u.fullName} loses this role at ${scopeLabel(action.ra)} on their next request. The grant stays in the history.`
      : action?.kind === "disable"
        ? "They are signed out everywhere and cannot sign in until enabled again. Nothing is deleted."
        : action?.kind === "enable"
          ? "They can sign in again with their current password."
          : "Their current password stops working and they are signed out everywhere. A new temporary password is shown once.";

  return (
    <div className="page">
      <Crumb name={u.fullName} />
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">
            {u.fullName} {userStatus(u)}
          </h1>
          <p className="page-desc">
            {u.email}
            {self ? " · This is you" : ""}
          </p>
        </div>
        <div className="page-actions">
          {self ? null : u.status === "active" ? (
            <button type="button" className="btn btn--secondary" onClick={() => open({ kind: "disable" })}>
              <Icon name="circle-pause" /> Disable
            </button>
          ) : (
            <button type="button" className="btn btn--secondary" onClick={() => open({ kind: "enable" })}>
              <Icon name="undo-2" /> Enable
            </button>
          )}
          {self ? (
            <Link className="btn btn--secondary" href="/change-password">
              Change my password
            </Link>
          ) : (
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => open({ kind: "reset" })}
              disabled={u.status !== "active"}
            >
              <Icon name="lock" /> Reset password
            </button>
          )}
        </div>
      </div>

      <section className="card" style={{ marginBlockEnd: 16 }}>
        <div className="card__body">
          <dl className="kv">
            <dt>Last sign-in</dt>
            <dd>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : "Never"}</dd>
            <dt>Created</dt>
            <dd>{formatDateTime(u.createdAt)}</dd>
            {u.lockedUntil && new Date(u.lockedUntil) > new Date() ? (
              <>
                <dt>Locked until</dt>
                <dd>{formatDateTime(u.lockedUntil)} (too many failed sign-ins)</dd>
              </>
            ) : null}
          </dl>
        </div>
      </section>

      <section className="card">
        <div className="card__head">
          <h2 className="card__title">Roles</h2>
          {!self ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() => {
                setForm({ roleId: "", scope: "branch", branchId: "" });
                setErrors({});
                setFailure(null);
                setAssigning(true);
              }}
            >
              <Icon name="plus" /> Assign role
            </button>
          ) : null}
        </div>
        {self ? (
          <div className="card__body" style={{ paddingBlockEnd: 0 }}>
            <span className="help">You cannot change your own roles. Ask another administrator.</span>
          </div>
        ) : null}
        {active.length === 0 ? (
          <EmptyState icon="shield-check" title="No roles">
            Without a role this user can sign in but cannot see or do anything.
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Role</th>
                  <th>Where</th>
                  <th className="hide-mobile">Since</th>
                  {!self ? (
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody>
                {active.map((r) => (
                  <tr key={r.id}>
                    <td>{r.roleName}</td>
                    <td>{r.branchId ? branchName(r.branchId) : <Badge tone="brand">All branches</Badge>}</td>
                    <td className="hide-mobile nowrap">{formatDateTime(r.createdAt)}</td>
                    {!self ? (
                      <td className="row-actions">
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => open({ kind: "revoke", ra: r })}
                        >
                          Revoke<span className="sr-only"> {r.roleName}</span>
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {revoked.length ? (
          <div className="card__foot">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              aria-expanded={showRevoked}
              onClick={() => setShowRevoked(!showRevoked)}
            >
              {showRevoked ? "Hide" : "Show"} {revoked.length} revoked{" "}
              <Icon name={showRevoked ? "chevron-down" : "chevron-right"} />
            </button>
            {showRevoked ? (
              <ul className="list">
                {revoked.map((r) => (
                  <li key={r.id}>
                    {r.roleName} at {scopeLabel(r)} · revoked {formatDateTime(r.revokedAt)}
                    {r.revokeReason ? <span className="subtle"> · {r.revokeReason}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </section>

      <Modal
        open={assigning}
        onClose={() => setAssigning(false)}
        title={`Assign a role to ${u.fullName}`}
        busy={busy}
        onSubmit={assign}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setAssigning(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Assigning…" : "Assign role"}
            </button>
          </>
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        <div className="stack">
          <Field
            label="Role"
            error={errors.roleId ?? roles.error ?? undefined}
            help={form.roleId ? roles.data?.data.find((r) => r.id === form.roleId)?.description : undefined}
          >
            {(p) => (
              <select
                {...p}
                className="select"
                value={form.roleId}
                onChange={(e) => setForm({ ...form, roleId: e.target.value })}
                disabled={roles.loading}
              >
                <option value="">{roles.loading ? "Loading…" : "Choose a role"}</option>
                {(roles.data?.data ?? [])
                  .filter((r) => r.isActive)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
          <fieldset className="fieldset">
            <legend className="label">Where does this role apply?</legend>
            <label className="radio-row">
              <input
                type="radio"
                name="scope"
                checked={form.scope === "branch"}
                onChange={() => setForm({ ...form, scope: "branch" })}
              />{" "}
              One branch
            </label>
            <label className="radio-row">
              <input
                type="radio"
                name="scope"
                checked={form.scope === "organisation"}
                onChange={() => setForm({ ...form, scope: "organisation", branchId: "" })}
              />{" "}
              All branches, including future ones
            </label>
          </fieldset>
          {form.scope === "branch" ? (
            <Field label="Branch" error={errors.branchId}>
              {(p) => (
                <select
                  {...p}
                  className="select"
                  value={form.branchId}
                  onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                >
                  <option value="">Choose a branch</option>
                  {branches
                    .filter((b) => b.isActive)
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                </select>
              )}
            </Field>
          ) : (
            <Alert tone="info">
              Some permissions, such as finance settings and user administration, only work when granted for
              all branches.
            </Alert>
          )}
        </div>
      </Modal>

      <Modal
        open={action !== null}
        onClose={() => setAction(null)}
        title={title}
        busy={busy}
        onSubmit={runAction}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setAction(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={action?.kind === "enable" ? "btn btn--primary" : "btn btn--danger"}
              disabled={busy}
            >
              {busy
                ? "Working…"
                : action?.kind === "revoke"
                  ? "Revoke role"
                  : action?.kind === "disable"
                    ? "Disable user"
                    : action?.kind === "enable"
                      ? "Enable user"
                      : "Reset password"}
            </button>
          </>
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        <div className="stack">
          <p>{explain}</p>
          <Field label="Reason" help="Recorded in the activity log." error={errors.reason}>
            {(p) => (
              <textarea
                {...p}
                className="textarea"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={500}
              />
            )}
          </Field>
        </div>
      </Modal>

      <Modal
        open={temp !== null}
        onClose={() => setTemp(null)}
        title="Password reset"
        footer={
          <button type="button" className="btn btn--primary" onClick={() => setTemp(null)}>
            Done
          </button>
        }
      >
        {temp ? <TempPassword email={u.email} password={temp} /> : null}
      </Modal>
    </div>
  );
}

function Crumb({ name }: { name?: string }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/users">Users</Link>
      {name ? (
        <>
          <Icon name="chevron-right" /> <span aria-current="page">{name}</span>
        </>
      ) : null}
    </nav>
  );
}
