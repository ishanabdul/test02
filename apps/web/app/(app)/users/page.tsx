"use client";
import { Alert, EmptyState, ErrorState, Field, Icon, Modal, SkeletonRows } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { TempPassword } from "@/components/temp-password";
import { userStatus } from "@/components/user-status";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Employee, Page, User } from "@/lib/types";
import { useApi } from "@/lib/use-api";

export default function UsersPage() {
  const { canOrgWide } = useSession();
  const allowed = canOrgWide("security.users.manage");
  const list = useApi<{ data: User[] }>(allowed ? "/users" : null);
  const [creating, setCreating] = useState(false);
  const employees = useApi<Page<Employee>>(
    creating && canOrgWide("employee.read") ? "/employees?status=active&limit=200" : null,
  );
  const [form, setForm] = useState({ email: "", fullName: "", employeeId: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ id: string; email: string; password: string } | null>(null);

  if (!allowed)
    return (
      <div className="page">
        <h1 className="page-title">Users</h1>
        <section className="card">
          <div className="card__body subtle">
            Managing users needs organisation-wide user administration rights.
          </div>
        </section>
      </div>
    );

  const linked = new Set((list.data?.data ?? []).map((u) => u.employeeId).filter(Boolean));

  async function create() {
    const errs: Record<string, string> = {};
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim()))
      errs.email = "Enter the person's work email address.";
    if (form.fullName.trim().length < 2) errs.fullName = "Enter the full name.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api<{ user: User; temporaryPassword: string }>("/users", {
        method: "POST",
        body: {
          email: form.email.trim(),
          fullName: form.fullName.trim(),
          employeeId: form.employeeId || null,
        },
      });
      setCreating(false);
      setCreated({ id: r.data.user.id, email: r.data.user.email, password: r.data.temporaryPassword });
      list.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else if (e instanceof ApiError && e.code === "EMAIL_TAKEN")
        setErrors({ email: "A user with this email already exists." });
      else if (e instanceof ApiError && e.code === "EMPLOYEE_HAS_USER")
        setErrors({ employeeId: "This employee already has a user account." });
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = list.data?.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Users</h1>
          <p className="page-desc">People who can sign in. What each person can do comes from their roles.</p>
        </div>
        <div className="page-actions">
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setForm({ email: "", fullName: "", employeeId: "" });
              setErrors({});
              setFailure(null);
              setCreating(true);
            }}
          >
            <Icon name="user-plus" /> Add user
          </button>
        </div>
      </div>
      <section className="card">
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState icon="users" title="No users yet" />
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>User</th>
                  <th className="hide-mobile">Last sign-in</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={3} rows={4} />
                ) : (
                  rows.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <Link href={`/users/${u.id}`}>{u.fullName}</Link>
                        <div className="cell-sub">{u.email}</div>
                      </td>
                      <td className="hide-mobile nowrap">
                        {u.lastLoginAt ? (
                          formatDateTime(u.lastLoginAt)
                        ) : (
                          <span className="subtle">Never</span>
                        )}
                      </td>
                      <td>{userStatus(u)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        variant="drawer"
        open={creating}
        onClose={() => setCreating(false)}
        title="Add user"
        busy={busy}
        onSubmit={create}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setCreating(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Creating…" : "Create user"}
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
          <Field label="Email" help="Used to sign in." error={errors.email}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                maxLength={254}
                autoComplete="off"
              />
            )}
          </Field>
          <Field label="Full name" error={errors.fullName}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                maxLength={160}
                autoComplete="off"
              />
            )}
          </Field>
          {canOrgWide("employee.read") ? (
            <Field
              label="Linked employee"
              optional
              help="Links the login to an HR record."
              error={errors.employeeId}
            >
              {(p) => (
                <select
                  {...p}
                  className="select"
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                >
                  <option value="">None</option>
                  {(employees.data?.data ?? [])
                    .filter((e) => !linked.has(e.id))
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.fullName} ({e.employeeNo})
                      </option>
                    ))}
                </select>
              )}
            </Field>
          ) : null}
          <p className="help">
            A temporary password is created and shown once. The user starts with no roles; add them on the
            next screen.
          </p>
        </div>
      </Modal>

      <Modal
        open={created !== null}
        onClose={() => setCreated(null)}
        title="User created"
        footer={
          <>
            <button type="button" className="btn btn--secondary" onClick={() => setCreated(null)}>
              Close
            </button>
            {created ? (
              <Link className="btn btn--primary" href={`/users/${created.id}`}>
                Add roles
              </Link>
            ) : null}
          </>
        }
      >
        {created ? <TempPassword email={created.email} password={created.password} /> : null}
      </Modal>
    </div>
  );
}
