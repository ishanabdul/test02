"use client";
import { useState } from "react";
import { AuditList } from "@/components/audit-list";
import { useSession } from "@/lib/session";

const ENTITIES: [string, string][] = [
  ["", "All records"],
  ["branch", "Branches"],
  ["employee", "Employees"],
  ["employee_branch_assignment", "Staff assignments"],
  ["user", "Users"],
  ["role", "Roles"],
  ["role_assignment", "Role assignments"],
];

/** Local midnight of a YYYY-MM-DD date, plus `days`, as an ISO instant. */
function localDay(date: string, days = 0): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days).toISOString();
}

export default function AuditPage() {
  const { branches, can, me } = useSession();
  const [branchId, setBranchId] = useState("");
  const [entity, setEntity] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const readable = branches.filter((b) => can("audit.read", b.id));
  const orgWide = me.permissions.some((p) => p.permission === "audit.read" && p.branches === "all");

  if (!me.permissions.some((p) => p.permission === "audit.read"))
    return (
      <div className="page">
        <h1 className="page-title">Audit log</h1>
        <section className="card">
          <div className="card__body subtle">You do not have permission to view the audit log.</div>
        </section>
      </div>
    );

  const badRange = Boolean(from && to && to < from);
  const query = [
    branchId ? `branchId=${branchId}` : "",
    entity ? `entity=${entity}` : "",
    from ? `from=${encodeURIComponent(localDay(from))}` : "",
    to && !badRange ? `to=${encodeURIComponent(localDay(to, 1))}` : "",
  ]
    .filter(Boolean)
    .join("&");

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Audit log</h1>
          <p className="page-desc">
            Every change, who made it and why. Entries cannot be edited or deleted.
            {orgWide ? "" : " You see entries for your branches only."}
          </p>
        </div>
      </div>
      <section className="card">
        <div className="toolbar" style={{ flexWrap: "wrap" }}>
          <label className="sr-only" htmlFor="audit-branch">
            Branch
          </label>
          <select
            id="audit-branch"
            className="select"
            style={{ maxWidth: 240 }}
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
          >
            <option value="">{orgWide ? "All branches and organisation" : "All my branches"}</option>
            {readable.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
                {b.isActive ? "" : " (inactive)"}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="audit-entity">
            Record type
          </label>
          <select
            id="audit-entity"
            className="select"
            style={{ maxWidth: 220 }}
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
          >
            {ENTITIES.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <label className="row" style={{ gap: 6 }}>
            <span className="subtle">From</span>
            <input
              className="input"
              type="date"
              value={from}
              max={to || undefined}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label className="row" style={{ gap: 6 }}>
            <span className="subtle">To</span>
            <input
              className="input"
              type="date"
              value={to}
              min={from || undefined}
              onChange={(e) => setTo(e.target.value)}
              aria-invalid={badRange || undefined}
            />
          </label>
          {branchId || entity || from || to ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => {
                setBranchId("");
                setEntity("");
                setFrom("");
                setTo("");
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
        {badRange ? (
          <div className="error-text" style={{ padding: "0 16px 12px" }}>
            The end date is before the start date.
          </div>
        ) : null}
        <AuditList query={query} />
      </section>
    </div>
  );
}
