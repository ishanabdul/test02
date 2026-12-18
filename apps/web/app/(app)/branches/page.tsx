"use client";
import { Alert, Badge, EmptyState, ErrorState, Icon, Modal, SkeletonRows, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BranchFields,
  branchBody,
  emptyBranch,
  validateBranch,
  type BranchFormValues,
} from "@/components/branch-form";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, plural } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Branch } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Status = "active" | "inactive" | "all";

export default function BranchesPage() {
  const { canOrgWide, refreshBranches } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState<Status>("active");
  const list = useApi<{ data: Branch[] }>(`/branches?status=${status}`);
  const all = useApi<{ data: Branch[] }>("/branches?status=all");
  const counts = all.data
    ? {
        active: all.data.data.filter((b) => b.isActive).length,
        inactive: all.data.data.filter((b) => !b.isActive).length,
      }
    : null;

  const [creating, setCreating] = useState(false);
  const [values, setValues] = useState<BranchFormValues>(emptyBranch);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    const errs = validateBranch(values, true);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      const r = await api<Branch>("/branches", { method: "POST", body: branchBody(values, true) });
      await refreshBranches();
      toast(`${r.data.name} created`);
      setCreating(false);
      router.push(`/branches/${r.data.id}`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else if (e instanceof ApiError && e.code === "BRANCH_CODE_TAKEN")
        setErrors({ code: "This code is already used by another branch." });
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
          <h1 className="page-title">Branches</h1>
          <p className="page-desc">
            {counts
              ? `${plural(counts.active, "active branch", "active branches")}, ${counts.inactive} inactive. `
              : ""}
            Deactivated branches keep all their history.
          </p>
        </div>
        {canOrgWide("branch.create") ? (
          <div className="page-actions">
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setValues(emptyBranch);
                setErrors({});
                setFailure(null);
                setCreating(true);
              }}
            >
              <Icon name="plus" /> Add branch
            </button>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Status">
            {(["active", "inactive", "all"] as Status[]).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === "all" ? "All" : s === "active" ? "Active" : "Inactive"}
              </button>
            ))}
          </div>
        </div>
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState
            icon="building-2"
            title={status === "inactive" ? "No inactive branches" : "No branches yet"}
          >
            {status === "inactive"
              ? "Deactivated branches will appear here."
              : canOrgWide("branch.create")
                ? "Add the first branch to get started."
                : "No branches are assigned to you."}
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Branch</th>
                  <th>City</th>
                  <th className="hide-mobile">Time zone</th>
                  <th className="hide-mobile">Opened</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={5} rows={3} />
                ) : (
                  rows.map((b) => (
                    <tr key={b.id}>
                      <td>
                        <div className="cell-main">
                          <div>
                            <Link href={`/branches/${b.id}`}>{b.name}</Link>
                            <div className="code">{b.code}</div>
                          </div>
                        </div>
                      </td>
                      <td>{b.city ?? <span className="subtle">—</span>}</td>
                      <td className="hide-mobile">{b.timezone}</td>
                      <td className="hide-mobile nowrap">{formatDate(b.openedOn)}</td>
                      <td>{b.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</td>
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
        title="Add branch"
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
              {busy ? "Creating…" : "Create branch"}
            </button>
          </>
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        <BranchFields values={values} onChange={setValues} errors={errors} creating />
      </Modal>
    </div>
  );
}
