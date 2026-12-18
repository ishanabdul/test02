"use client";
import Link from "next/link";
import {
  Alert,
  Badge,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  Modal,
  SkeletonRows,
  useToast,
} from "@redbelt/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Employee, Page } from "@/lib/types";

interface EmployeeForm {
  employeeNo: string;
  fullName: string;
  email: string;
  phone: string;
  joinedOn: string;
  assign: boolean;
  branchId: string;
  position: string;
  isManager: boolean;
  startDate: string;
}

const blank = (): EmployeeForm => ({
  employeeNo: "",
  fullName: "",
  email: "",
  phone: "",
  joinedOn: "",
  assign: true,
  branchId: "",
  position: "",
  isManager: false,
  startDate: todayIso(),
});

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function StaffPage() {
  const { branches, branchName, can, canOrgWide } = useSession();
  const toast = useToast();
  const [branchFilter, setBranchFilter] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "">("active");
  const [rows, setRows] = useState<Employee[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const query = [branchFilter ? `branchId=${branchFilter}` : "", status ? `status=${status}` : "", "limit=50"]
    .filter(Boolean)
    .join("&");
  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const r = await api<Page<Employee>>(`/employees?${query}${after ? `&cursor=${after}` : ""}`);
        if (mine !== seq.current) return;
        setRows((prev) => (after ? [...prev, ...r.data.data] : r.data.data));
        setCursor(r.data.nextCursor);
      } catch (e) {
        if (mine === seq.current) setError(errorMessage(e));
      } finally {
        if (mine === seq.current) setLoading(false);
      }
    },
    [query],
  );
  useEffect(() => {
    setRows([]);
    void load(null);
  }, [load]);

  // Branches where this user may place a new employee (UX only; the API re-checks).
  const placeable = branches.filter(
    (b) =>
      b.isActive &&
      can("branch.staff.assign", b.id) &&
      (canOrgWide("employee.write") || can("employee.write", b.id)),
  );
  const canCreate = canOrgWide("employee.write") || placeable.length > 0;
  const mustAssign = !canOrgWide("employee.write");

  const [mode, setMode] = useState<"create" | "edit" | null>(null);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState<EmployeeForm>(blank);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof EmployeeForm>(k: K, v: EmployeeForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  function canEdit(e: Employee) {
    return (
      canOrgWide("employee.write") ||
      e.assignments.some((a) => a.isCurrent && can("employee.write", a.branchId))
    );
  }

  async function submit() {
    const errs: Record<string, string> = {};
    if (mode === "create" && !form.employeeNo.trim()) errs.employeeNo = "Enter the employee number.";
    if (form.fullName.trim().length < 2) errs.fullName = "Enter the full name.";
    if (form.email && !EMAIL.test(form.email)) errs.email = "Enter a valid email address, or leave it empty.";
    const withAssignment = mode === "create" && (mustAssign || form.assign);
    if (withAssignment) {
      if (!form.branchId) errs["initialAssignment.branchId"] = "Choose the branch.";
      if (form.position.trim().length < 2)
        errs["initialAssignment.position"] = "Enter the position, e.g. Coach.";
      if (!form.startDate) errs["initialAssignment.startDate"] = "Choose the start date.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    const opt = (s: string) => (s.trim() ? s.trim() : null);
    try {
      if (mode === "create") {
        await api("/employees", {
          method: "POST",
          body: {
            employeeNo: form.employeeNo.trim(),
            fullName: form.fullName.trim(),
            email: opt(form.email),
            phone: opt(form.phone),
            joinedOn: opt(form.joinedOn),
            ...(withAssignment
              ? {
                  initialAssignment: {
                    branchId: form.branchId,
                    position: form.position.trim(),
                    isManager: form.isManager,
                    startDate: form.startDate,
                  },
                }
              : {}),
          },
        });
        toast(`${form.fullName.trim()} added`);
      } else if (editing) {
        await api(`/employees/${editing.id}`, {
          method: "PATCH",
          body: { fullName: form.fullName.trim(), email: opt(form.email), phone: opt(form.phone) },
          version: editing.version,
        });
        toast("Employee saved");
      }
      setMode(null);
      void load(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else if (e instanceof ApiError && e.code === "EMPLOYEE_NO_TAKEN")
        setErrors({ employeeNo: "This employee number is already used." });
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Staff</h1>
          <p className="page-desc">
            Employees and the branches they work at. One person can work at several branches.
          </p>
        </div>
        {canCreate ? (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setForm({ ...blank(), branchId: placeable.length === 1 ? (placeable[0]?.id ?? "") : "" });
                setErrors({});
                setFailure(null);
                setMode("create");
              }}
            >
              <Icon name="user-plus" /> Add employee
            </button>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar">
          <label className="sr-only" htmlFor="staff-branch">
            Branch
          </label>
          <select
            id="staff-branch"
            className="select"
            style={{ maxWidth: 260 }}
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
          >
            <option value="">All my branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          <div className="segmented" role="group" aria-label="Status">
            {(
              [
                ["active", "Active"],
                ["inactive", "Inactive"],
                ["", "All"],
              ] as const
            ).map(([v, label]) => (
              <button key={label} type="button" aria-pressed={status === v} onClick={() => setStatus(v)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {error && rows.length === 0 ? (
          <ErrorState message={error} onRetry={() => void load(null)} />
        ) : !loading && rows.length === 0 ? (
          <EmptyState icon="users" title="No employees found">
            {canCreate ? "Add the first employee to get started." : "Try another branch or status."}
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Branches</th>
                    <th className="hide-mobile">Contact</th>
                    <th className="hide-mobile">Joined</th>
                    <th>Status</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody aria-busy={loading}>
                  {rows.map((e) => {
                    const current = e.assignments.filter((a) => a.isCurrent);
                    return (
                      <tr key={e.id}>
                        <td>
                          <Link href={`/staff/${e.id}`}>{e.fullName}</Link>
                          <div className="code">{e.employeeNo}</div>
                        </td>
                        <td>
                          {current.length === 0 ? (
                            <span className="subtle">Not assigned</span>
                          ) : (
                            current.map((a) => (
                              <div key={a.id}>
                                {branchName(a.branchId)}{" "}
                                <span className="cell-sub">
                                  · {a.position}
                                  {a.isManager ? " · Manager" : ""}
                                </span>
                              </div>
                            ))
                          )}
                        </td>
                        <td className="hide-mobile">
                          {e.email ?? <span className="subtle">—</span>}
                          {e.phone ? <div className="cell-sub">{e.phone}</div> : null}
                        </td>
                        <td className="hide-mobile nowrap">{formatDate(e.joinedOn)}</td>
                        <td>
                          {e.status === "active" ? (
                            <Badge tone="success">Active</Badge>
                          ) : (
                            <Badge>Inactive</Badge>
                          )}
                        </td>
                        <td className="row-actions">
                          {canEdit(e) ? (
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => {
                                setEditing(e);
                                setForm({
                                  ...blank(),
                                  employeeNo: e.employeeNo,
                                  fullName: e.fullName,
                                  email: e.email ?? "",
                                  phone: e.phone ?? "",
                                });
                                setErrors({});
                                setFailure(null);
                                setMode("edit");
                              }}
                            >
                              Edit<span className="sr-only"> {e.fullName}</span>
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                  {loading ? <SkeletonRows columns={6} rows={rows.length ? 2 : 5} /> : null}
                </tbody>
              </table>
            </div>
            {error ? <ErrorState message={error} onRetry={() => void load(cursor)} /> : null}
            {cursor && !loading ? (
              <div className="load-more">
                <button type="button" className="btn btn--secondary" onClick={() => void load(cursor)}>
                  Load more
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <Modal
        variant="drawer"
        open={mode !== null}
        onClose={() => setMode(null)}
        title={mode === "create" ? "Add employee" : `Edit ${editing?.fullName ?? "employee"}`}
        busy={busy}
        onSubmit={submit}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setMode(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Saving…" : mode === "create" ? "Add employee" : "Save changes"}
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
          {mode === "create" ? (
            <Field
              label="Employee number"
              help="Your HR reference. It cannot be changed later."
              error={errors.employeeNo}
            >
              {(p) => (
                <input
                  {...p}
                  className="input"
                  value={form.employeeNo}
                  onChange={(e) => set("employeeNo", e.target.value)}
                  maxLength={32}
                />
              )}
            </Field>
          ) : (
            <p className="help">
              Employee number <span className="code">{form.employeeNo}</span>
            </p>
          )}
          <Field label="Full name" error={errors.fullName}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={form.fullName}
                onChange={(e) => set("fullName", e.target.value)}
                maxLength={160}
                autoComplete="off"
              />
            )}
          </Field>
          <div className="grid-2">
            <Field label="Email" optional error={errors.email}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(e) => set("email", e.target.value)}
                  maxLength={254}
                  autoComplete="off"
                />
              )}
            </Field>
            <Field label="Phone" optional error={errors.phone}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="tel"
                  value={form.phone}
                  onChange={(e) => set("phone", e.target.value)}
                  maxLength={32}
                  autoComplete="off"
                />
              )}
            </Field>
          </div>
          {mode === "create" ? (
            <>
              <Field label="Joined on" optional error={errors.joinedOn}>
                {(p) => (
                  <input
                    {...p}
                    className="input"
                    type="date"
                    value={form.joinedOn}
                    onChange={(e) => set("joinedOn", e.target.value)}
                  />
                )}
              </Field>
              <hr className="divider" />
              {mustAssign ? (
                <p className="help">
                  You can add employees only to a branch you manage, so choose their first branch.
                </p>
              ) : (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={form.assign}
                    onChange={(e) => set("assign", e.target.checked)}
                  />{" "}
                  Assign to a branch now
                </label>
              )}
              {mustAssign || form.assign ? (
                <>
                  <Field
                    label="Branch"
                    error={errors["initialAssignment.branchId"] ?? errors.initialAssignment}
                  >
                    {(p) => (
                      <select
                        {...p}
                        className="select"
                        value={form.branchId}
                        onChange={(e) => set("branchId", e.target.value)}
                      >
                        <option value="">Choose a branch</option>
                        {placeable.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                  <Field label="Position" error={errors["initialAssignment.position"]}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        value={form.position}
                        onChange={(e) => set("position", e.target.value)}
                        maxLength={80}
                        placeholder="e.g. Coach"
                      />
                    )}
                  </Field>
                  <Field label="Start date" error={errors["initialAssignment.startDate"]}>
                    {(p) => (
                      <input
                        {...p}
                        className="input"
                        type="date"
                        value={form.startDate}
                        onChange={(e) => set("startDate", e.target.value)}
                      />
                    )}
                  </Field>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={form.isManager}
                      onChange={(e) => set("isManager", e.target.checked)}
                    />{" "}
                    Branch manager
                  </label>
                </>
              ) : null}
            </>
          ) : (
            <p className="help">Change branches from each branch&apos;s Staff tab.</p>
          )}
        </div>
      </Modal>
    </div>
  );
}
