"use client";
import { Alert, Badge, ErrorState, Field, Icon, Modal, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { AuditList } from "@/components/audit-list";
import { BranchFields, branchBody, validateBranch, type BranchFormValues } from "@/components/branch-form";
import { BranchFacilities } from "@/components/branch-facilities";
import { BranchStaff } from "@/components/branch-staff";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Branch } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Tab = "details" | "staff" | "facilities" | "activity";

function toForm(b: Branch): BranchFormValues {
  return {
    code: b.code,
    name: b.name,
    addressLine: b.addressLine ?? "",
    city: b.city ?? "",
    region: b.region ?? "",
    phone: b.phone ?? "",
    email: b.email ?? "",
    timezone: b.timezone,
    openedOn: b.openedOn ?? "",
  };
}

export default function BranchDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { can, refreshBranches } = useSession();
  const toast = useToast();
  const q = useApi<Branch>(`/branches/${id}`);
  const [tab, setTab] = useState<Tab>("details");

  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState<BranchFormValues | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState<"deactivate" | "activate" | null>(null);
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (q.error)
    return (
      <div className="page">
        <Breadcrumb />
        <section className="card">
          <ErrorState
            message={
              q.status === 404 ? "This branch does not exist, or you do not have access to it." : q.error
            }
            onRetry={q.status === 404 ? undefined : q.reload}
          />
        </section>
      </div>
    );
  const b = q.data;
  if (!b || q.version === null)
    return (
      <div className="page" aria-busy="true">
        <Breadcrumb />
        <div className="skeleton" style={{ height: 32, width: 280 }} />
      </div>
    );
  const version = q.version;

  async function save() {
    if (!values) return;
    const errs = validateBranch(values, false);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await api<Branch>(`/branches/${id}`, { method: "PATCH", body: branchBody(values, false), version });
      await refreshBranches();
      q.reload();
      setEditing(false);
      toast("Branch details saved");
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus() {
    if (!b || !confirm) return;
    if (confirm === "deactivate") {
      if (reason.trim().length < 3) return setFailure("Give a reason of at least 3 characters.");
      if (typed.trim() !== b.name) return setFailure(`Type the branch name exactly: ${b.name}`);
    }
    setBusy(true);
    setFailure(null);
    try {
      await api<Branch>(`/branches/${id}/${confirm}`, {
        method: "POST",
        body: confirm === "deactivate" ? { reason: reason.trim() } : {},
        version,
      });
      await refreshBranches();
      q.reload();
      toast(confirm === "deactivate" ? `${b.name} deactivated` : `${b.name} activated`);
      setConfirm(null);
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const canEdit = can("branch.update", b.id);
  const canStatus = can("branch.activate", b.id);

  return (
    <div className="page">
      <Breadcrumb name={b.name} />
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">
            {b.name} {b.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
          </h1>
          <p className="page-desc meta-row">
            <span className="code">{b.code}</span>{" "}
            <span className="page-meta">{b.city ?? "No city set"}</span>{" "}
            <span className="page-meta">
              {b.timezone}, {b.currency}
            </span>
          </p>
        </div>
        <div className="page-actions">
          {canStatus ? (
            b.isActive ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setReason("");
                  setTyped("");
                  setFailure(null);
                  setConfirm("deactivate");
                }}
              >
                <Icon name="circle-pause" /> Deactivate
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  setFailure(null);
                  setConfirm("activate");
                }}
              >
                <Icon name="undo-2" /> Activate
              </button>
            )
          ) : null}
          {canEdit ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => {
                setValues(toForm(b));
                setErrors({});
                setFailure(null);
                setEditing(true);
              }}
            >
              Edit details
            </button>
          ) : null}
        </div>
      </div>

      {!b.isActive ? (
        <div style={{ marginBlockEnd: 16 }}>
          <Alert tone="warning" title={`Deactivated on ${formatDateTime(b.deactivatedAt)}`}>
            {b.deactivationReason ? `Reason: ${b.deactivationReason}. ` : ""}All history is kept and remains
            in reports. New staff assignments are blocked.
          </Alert>
        </div>
      ) : null}

      <div className="tabs" role="tablist" aria-label="Branch sections">
        {(["details", "staff", "facilities", "activity"] as Tab[]).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            id={`tab-${t}`}
            aria-controls={`panel-${t}`}
            aria-selected={tab === t}
            onClick={() => setTab(t)}
          >
            {t === "details"
              ? "Details"
              : t === "staff"
                ? "Staff"
                : t === "facilities"
                  ? "Facilities"
                  : "Activity"}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === "details" ? (
          <section className="card">
            <div className="card__body">
              <dl className="kv">
                <dt>Code</dt>
                <dd className="code">{b.code}</dd>
                <dt>Address</dt>
                <dd>{[b.addressLine, b.city, b.region].filter(Boolean).join(", ") || "—"}</dd>
                <dt>Phone</dt>
                <dd>{b.phone ?? "—"}</dd>
                <dt>Email</dt>
                <dd>{b.email ?? "—"}</dd>
                <dt>Time zone</dt>
                <dd>{b.timezone}</dd>
                <dt>Currency</dt>
                <dd>{b.currency}</dd>
                <dt>Opened on</dt>
                <dd>{formatDate(b.openedOn)}</dd>
                <dt>Created</dt>
                <dd>{formatDateTime(b.createdAt)}</dd>
                <dt>Last changed</dt>
                <dd>{formatDateTime(b.updatedAt)}</dd>
              </dl>
            </div>
          </section>
        ) : tab === "staff" ? (
          <BranchStaff branch={b} />
        ) : tab === "facilities" ? (
          <BranchFacilities branch={b} />
        ) : (
          <section className="card">
            {can("audit.read", b.id) ? (
              <AuditList query={`branchId=${b.id}`} showBranch={false} />
            ) : (
              <div className="card__body subtle">You do not have permission to view the activity log.</div>
            )}
          </section>
        )}
      </div>

      <Modal
        variant="drawer"
        open={editing}
        onClose={() => setEditing(false)}
        title="Edit branch"
        busy={busy}
        onSubmit={save}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setEditing(false)}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Saving…" : "Save changes"}
            </button>
          </>
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        {values ? (
          <BranchFields values={values} onChange={setValues} errors={errors} creating={false} />
        ) : null}
      </Modal>

      <Modal
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        title={confirm === "deactivate" ? `Deactivate ${b.name}?` : `Activate ${b.name}?`}
        busy={busy}
        onSubmit={changeStatus}
        footer={
          <>
            <button
              type="button"
              className="btn btn--secondary"
              onClick={() => setConfirm(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="submit"
              className={confirm === "deactivate" ? "btn btn--danger" : "btn btn--primary"}
              disabled={busy}
            >
              {busy ? "Working…" : confirm === "deactivate" ? "Deactivate branch" : "Activate branch"}
            </button>
          </>
        }
      >
        {failure ? (
          <div style={{ marginBlockEnd: 16 }}>
            <Alert tone="danger">{failure}</Alert>
          </div>
        ) : null}
        {confirm === "deactivate" ? (
          <div className="stack">
            <p>
              Nothing is deleted. Students, staff, payments and reports for this branch stay available. New
              staff assignments will be blocked until it is activated again.
            </p>
            <Field label="Reason" help="Recorded in the activity log.">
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
            <Field label={`Type ${b.name} to confirm`}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  autoComplete="off"
                />
              )}
            </Field>
          </div>
        ) : (
          <p>
            The branch becomes available for new staff assignments again. The activation is recorded in the
            activity log.
          </p>
        )}
      </Modal>
    </div>
  );
}

function Breadcrumb({ name }: { name?: string }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/branches">Branches</Link>
      {name ? (
        <>
          <Icon name="chevron-right" /> <span aria-current="page">{name}</span>
        </>
      ) : null}
    </nav>
  );
}
