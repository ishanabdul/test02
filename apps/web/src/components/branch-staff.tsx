"use client";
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
import { useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Branch, Employee, Page, StaffRow } from "@/lib/types";
import { useApi } from "@/lib/use-api";

export function BranchStaff({ branch }: { branch: Branch }) {
  const { can } = useSession();
  const toast = useToast();
  const [includeEnded, setIncludeEnded] = useState(false);
  const staff = useApi<{ data: StaffRow[] }>(`/branches/${branch.id}/staff?includeEnded=${includeEnded}`);
  const canAssign = can("branch.staff.assign", branch.id);

  const [assigning, setAssigning] = useState(false);
  const employees = useApi<Page<Employee>>(assigning ? "/employees?status=active&limit=200" : null);
  const [form, setForm] = useState({ employeeId: "", position: "", isManager: false, startDate: todayIso() });
  const [ending, setEnding] = useState<StaffRow | null>(null);
  const [end, setEnd] = useState({ endDate: todayIso(), reason: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const currentIds = new Set((staff.data?.data ?? []).filter((r) => r.isCurrent).map((r) => r.employeeId));
  const candidates = (employees.data?.data ?? []).filter((e) => !currentIds.has(e.id));

  async function assign() {
    const errs: Record<string, string> = {};
    if (!form.employeeId) errs.employeeId = "Choose an employee.";
    if (form.position.trim().length < 2) errs.position = "Enter the position, e.g. Coach or Receptionist.";
    if (!form.startDate) errs.startDate = "Choose the start date.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await api(`/employees/${form.employeeId}/assignments`, {
        method: "POST",
        body: {
          branchId: branch.id,
          position: form.position.trim(),
          isManager: form.isManager,
          startDate: form.startDate,
        },
      });
      toast("Employee assigned");
      setAssigning(false);
      staff.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function toggleManager(row: StaffRow) {
    try {
      await api(`/employee-assignments/${row.id}`, {
        method: "PATCH",
        body: { isManager: !row.isManager },
        version: row.version,
      });
      toast(
        row.isManager
          ? `${row.employee.fullName} is no longer branch manager`
          : `${row.employee.fullName} is now branch manager`,
      );
      staff.reload();
    } catch (e) {
      toast(errorMessage(e), "danger");
    }
  }

  async function endAssignment() {
    if (!ending) return;
    const errs: Record<string, string> = {};
    if (!end.endDate) errs.endDate = "Choose the last working day at this branch.";
    if (end.reason.trim().length < 3) errs.reason = "Give a reason (at least 3 characters).";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await api(`/employee-assignments/${ending.id}/end`, {
        method: "POST",
        body: { endDate: end.endDate, reason: end.reason.trim() },
        version: ending.version,
      });
      toast(`${ending.employee.fullName}'s assignment ended`);
      setEnding(null);
      staff.reload();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const rows = staff.data?.data ?? [];
  return (
    <section className="card">
      <div className="toolbar">
        <label className="check">
          <input type="checkbox" checked={includeEnded} onChange={(e) => setIncludeEnded(e.target.checked)} />{" "}
          Show ended assignments
        </label>
        <div className="topbar__spacer" />
        {canAssign ? (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={!branch.isActive}
            title={branch.isActive ? undefined : "Activate the branch to assign staff"}
            onClick={() => {
              setForm({ employeeId: "", position: "", isManager: false, startDate: todayIso() });
              setErrors({});
              setFailure(null);
              setAssigning(true);
            }}
          >
            <Icon name="user-plus" /> Assign employee
          </button>
        ) : null}
      </div>
      {!branch.isActive && canAssign ? (
        <div style={{ padding: "0 16px 12px" }}>
          <span className="help">This branch is inactive, so new assignments are blocked.</span>
        </div>
      ) : null}
      {staff.error ? (
        <ErrorState message={staff.error} onRetry={staff.reload} />
      ) : !staff.loading && rows.length === 0 ? (
        <EmptyState icon="users" title="No staff assigned">
          {canAssign && branch.isActive ? "Assign employees, coaches and the branch manager here." : null}
        </EmptyState>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Position</th>
                <th className="hide-mobile">From</th>
                <th className="hide-mobile">To</th>
                <th>Status</th>
                {canAssign ? (
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody aria-busy={staff.loading}>
              {staff.loading ? (
                <SkeletonRows columns={canAssign ? 6 : 5} rows={3} />
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      {r.employee.fullName}
                      <div className="code">{r.employee.employeeNo}</div>
                    </td>
                    <td>
                      {r.position} {r.isManager ? <Badge tone="info">Branch manager</Badge> : null}
                    </td>
                    <td className="hide-mobile nowrap">{formatDate(r.startDate)}</td>
                    <td className="hide-mobile nowrap">{r.endDate ? formatDate(r.endDate) : "—"}</td>
                    <td>{r.isCurrent ? <Badge tone="success">Current</Badge> : <Badge>Ended</Badge>}</td>
                    {canAssign ? (
                      <td className="row-actions">
                        {r.isCurrent ? (
                          <>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => void toggleManager(r)}
                            >
                              {r.isManager ? "Remove manager" : "Make manager"}
                            </button>
                            <button
                              type="button"
                              className="btn btn--ghost btn--sm"
                              onClick={() => {
                                setEnd({ endDate: todayIso(), reason: "" });
                                setErrors({});
                                setFailure(null);
                                setEnding(r);
                              }}
                            >
                              End
                            </button>
                          </>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        variant="drawer"
        open={assigning}
        onClose={() => setAssigning(false)}
        title={`Assign to ${branch.name}`}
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
              {busy ? "Assigning…" : "Assign employee"}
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
            label="Employee"
            error={errors.employeeId ?? (employees.error ? employees.error : undefined)}
            help={
              candidates.length === 0 && !employees.loading
                ? "Every active employee you can see is already assigned here. Add new employees under Staff."
                : undefined
            }
          >
            {(p) => (
              <select
                {...p}
                className="select"
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                disabled={employees.loading}
              >
                <option value="">{employees.loading ? "Loading…" : "Choose an employee"}</option>
                {candidates.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.fullName} ({e.employeeNo})
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Position" error={errors.position}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={form.position}
                onChange={(e) => setForm({ ...form, position: e.target.value })}
                maxLength={80}
                placeholder="e.g. Head coach"
              />
            )}
          </Field>
          <Field label="Start date" error={errors.startDate}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="date"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            )}
          </Field>
          <label className="check">
            <input
              type="checkbox"
              checked={form.isManager}
              onChange={(e) => setForm({ ...form, isManager: e.target.checked })}
            />{" "}
            Branch manager
          </label>
          <p className="help">
            Assigning someone here does not give them a login. Give system access under Users.
          </p>
        </div>
      </Modal>

      <Modal
        open={ending !== null}
        onClose={() => setEnding(null)}
        title={ending ? `End ${ending.employee.fullName}'s assignment?` : ""}
        busy={busy}
        onSubmit={endAssignment}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setEnding(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--danger" disabled={busy}>
              {busy ? "Ending…" : "End assignment"}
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
          <p>The assignment history is kept. The employee stays on other branches they work at.</p>
          <Field label="Last day at this branch" error={errors.endDate}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="date"
                value={end.endDate}
                onChange={(e) => setEnd({ ...end, endDate: e.target.value })}
              />
            )}
          </Field>
          <Field label="Reason" error={errors.reason}>
            {(p) => (
              <textarea
                {...p}
                className="textarea"
                rows={3}
                value={end.reason}
                onChange={(e) => setEnd({ ...end, reason: e.target.value })}
                maxLength={500}
              />
            )}
          </Field>
        </div>
      </Modal>
    </section>
  );
}
