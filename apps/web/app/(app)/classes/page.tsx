"use client";
import { Badge, EmptyState, ErrorState, Icon, SkeletonRows, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ClassForm, slotText } from "@/components/class-form";
import { useSession } from "@/lib/session";
import type { ClassInfo } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Status = "active" | "inactive" | "all";

export default function ClassesPage() {
  const { branches, branchName, can } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [status, setStatus] = useState<Status>("active");
  const [branchId, setBranchId] = useState("");
  const [creating, setCreating] = useState(false);
  const list = useApi<{ data: ClassInfo[] }>(
    `/classes?status=${status}${branchId ? `&branchId=${branchId}` : ""}`,
  );
  const writable = branches.filter((b) => b.isActive && can("class.write", b.id));
  const rows = list.data?.data ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Classes</h1>
          <p className="page-desc">
            {can("class.read") ? "Classes at your branches" : "The classes you coach"}, with their weekly
            times and coaches.
          </p>
        </div>
        <div className="page-actions">
          <Link className="btn btn--secondary" href="/timetable">
            <Icon name="calendar" /> Timetable
          </Link>
          {writable.length ? (
            <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
              <Icon name="plus" /> Add class
            </button>
          ) : null}
        </div>
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Status">
            {(["active", "inactive", "all"] as Status[]).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === "all" ? "All" : s === "active" ? "Open" : "Closed"}
              </button>
            ))}
          </div>
          {branches.length > 1 ? (
            <select
              className="select"
              aria-label="Branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">All my branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState
            icon="clipboard-check"
            title={status === "inactive" ? "No closed classes" : "No classes yet"}
          >
            {writable.length
              ? "Add a class for a programme, then give it weekly times."
              : "Classes you are given will appear here."}
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th className="hide-mobile">Branch</th>
                  <th>Weekly times</th>
                  <th className="hide-mobile">Coaches</th>
                  <th className="hide-mobile">Places</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={6} rows={3} />
                ) : (
                  rows.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <Link href={`/classes/${c.id}`}>{c.name}</Link>
                        <div className="cell-sub">
                          {c.programmeName}
                          {c.facilityName ? ` · ${c.facilityName}` : ""}
                        </div>
                      </td>
                      <td className="hide-mobile">{branchName(c.branchId)}</td>
                      <td>{slotText(c) || <span className="subtle">None yet</span>}</td>
                      <td className="hide-mobile">
                        {c.coaches.map((x) => x.fullName).join(", ") || <span className="subtle">None</span>}
                      </td>
                      <td className="hide-mobile">{c.capacity}</td>
                      <td>{c.isActive ? <Badge tone="success">Open</Badge> : <Badge>Closed</Badge>}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {creating ? (
        <ClassForm
          branches={writable}
          onClose={() => setCreating(false)}
          onDone={(c) => {
            toast(`${c.name} created`);
            router.push(`/classes/${c.id}`);
          }}
        />
      ) : null}
    </div>
  );
}
