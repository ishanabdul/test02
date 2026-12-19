"use client";
import { Badge, EmptyState, ErrorState, Icon, SkeletonRows } from "@redbelt/ui";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { ageYears, initials } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Page, StudentRow } from "@/lib/types";

type Status = "active" | "withdrawn" | "all";

export default function StudentsPage() {
  const { branches, branchName, can } = useSession();
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [rows, setRows] = useState<StudentRow[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  // Search after a short pause in typing.
  useEffect(() => {
    const t = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const query = [
    term ? `q=${encodeURIComponent(term)}` : "",
    branchFilter ? `branchId=${branchFilter}` : "",
    `status=${status}`,
    "limit=50",
  ]
    .filter(Boolean)
    .join("&");

  const load = useCallback(
    async (after: string | null) => {
      const mine = ++seq.current;
      setLoading(true);
      setError(null);
      try {
        const r = await api<Page<StudentRow>>(`/students?${query}${after ? `&cursor=${after}` : ""}`);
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

  const canRegister = branches.some((b) => b.isActive && can("student.write", b.id));
  const readable = branches.filter((b) => can("student.read", b.id));

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Students</h1>
          <p className="page-desc">
            Each student has one record and one student ID, shared by every branch they train at.
          </p>
        </div>
        {canRegister ? (
          <div className="page-actions">
            <Link className="btn btn--primary" href="/students/new">
              <Icon name="user-plus" /> Register student
            </Link>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar">
          <input
            className="input"
            type="search"
            placeholder="Name, student ID or phone"
            aria-label="Search students"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ maxWidth: 320 }}
          />
          {readable.length > 1 ? (
            <>
              <label className="sr-only" htmlFor="students-branch">
                Branch
              </label>
              <select
                id="students-branch"
                className="select"
                style={{ maxWidth: 240 }}
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
              >
                <option value="">All my branches</option>
                {readable.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.isActive ? "" : " (inactive)"}
                  </option>
                ))}
              </select>
            </>
          ) : null}
          <div className="segmented" role="group" aria-label="Status">
            {(
              [
                ["active", "Active"],
                ["withdrawn", "Withdrawn"],
                ["all", "All"],
              ] as const
            ).map(([v, label]) => (
              <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)}>
                {label}
              </button>
            ))}
          </div>
        </div>
        {error && rows.length === 0 ? (
          <ErrorState message={error} onRetry={() => void load(null)} />
        ) : !loading && rows.length === 0 ? (
          <EmptyState icon="users" title={term ? "No students match your search" : "No students yet"}>
            {term
              ? "Check the spelling, or search by student ID or phone number."
              : canRegister
                ? "Register the first student to get started."
                : "Students registered at your branches will appear here."}
          </EmptyState>
        ) : (
          <>
            <div className="table-wrap" tabIndex={0}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th className="hide-mobile">Student ID</th>
                    <th className="hide-mobile">Guardian</th>
                    <th>Branch</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody aria-busy={loading}>
                  {rows.map((s) => {
                    const age = ageYears(s.dateOfBirth);
                    return (
                      <tr key={s.id}>
                        <td>
                          <div className="cell-main">
                            <span className="avatar" aria-hidden="true">
                              {initials(s.fullName)}
                            </span>
                            <div>
                              <Link href={`/students/${s.id}`}>{s.fullName}</Link>
                              <div className="cell-sub">
                                {age !== null ? `${age} yrs` : "Age not recorded"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="hide-mobile">{s.studentNo}</td>
                        <td className="hide-mobile">
                          {s.primaryGuardian ? (
                            <>
                              {s.primaryGuardian.fullName}
                              <div className="cell-sub">{s.primaryGuardian.phone}</div>
                            </>
                          ) : (
                            <span className="subtle">No primary guardian</span>
                          )}
                        </td>
                        <td>{branchName(s.registeredBranchId)}</td>
                        <td>
                          {s.status === "active" ? (
                            <Badge tone="success">Active</Badge>
                          ) : (
                            <Badge>Withdrawn</Badge>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {loading ? <SkeletonRows columns={5} rows={rows.length ? 2 : 5} /> : null}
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
    </div>
  );
}
