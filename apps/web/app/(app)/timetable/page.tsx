"use client";
import { Badge, EmptyState, ErrorState, Icon, SkeletonRows } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { addDaysIso, formatDate, formatDay, mondayOf, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ClassSessionInfo } from "@/lib/types";
import { useApi } from "@/lib/use-api";

export default function TimetablePage() {
  const { branches, branchName, can } = useSession();
  const [monday, setMonday] = useState(() => mondayOf(todayIso()));
  const [branchId, setBranchId] = useState("");
  const sunday = addDaysIso(monday, 6);
  const q = useApi<{ data: ClassSessionInfo[] }>(
    `/sessions?from=${monday}&to=${sunday}${branchId ? `&branchId=${branchId}` : ""}`,
  );
  const rows = q.data?.data ?? [];
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
  const showBranch = branches.length > 1 && !branchId;
  const today = todayIso();

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Timetable</h1>
          <p className="page-desc">
            {can("class.read") ? "Sessions at your branches" : "Your sessions"}, week of {formatDate(monday)}.
            Times are the branch&apos;s local time.
          </p>
        </div>
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Week">
            <button type="button" onClick={() => setMonday(addDaysIso(monday, -7))}>
              <Icon name="chevron-left" /> Previous
            </button>
            <button
              type="button"
              aria-pressed={monday === mondayOf(today)}
              onClick={() => setMonday(mondayOf(today))}
            >
              This week
            </button>
            <button type="button" onClick={() => setMonday(addDaysIso(monday, 7))}>
              Next <Icon name="chevron-right" />
            </button>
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
        {q.error ? (
          <ErrorState message={q.error} onRetry={q.reload} />
        ) : q.loading && !q.data ? (
          <table className="table">
            <tbody>
              <SkeletonRows columns={3} rows={5} />
            </tbody>
          </table>
        ) : rows.length === 0 ? (
          <EmptyState icon="calendar" title="No sessions this week">
            Sessions appear here once classes have weekly times.
          </EmptyState>
        ) : (
          days.map((d) => {
            const list = rows.filter((s) => s.date === d);
            if (!list.length) return null;
            return (
              <div key={d} className="day-group">
                <h2 className="day-group__title" id={`day-${d}`}>
                  {formatDay(d)} {d === today ? <Badge tone="info">Today</Badge> : null}
                </h2>
                <ul className="list" aria-labelledby={`day-${d}`}>
                  {list.map((s) => (
                    <li key={s.id}>
                      <span className="time nowrap" style={{ minWidth: 96 }}>
                        {s.startTime}–{s.endTime}
                      </span>
                      <div style={{ flex: 1 }}>
                        <Link
                          href={`/classes/${s.classId}`}
                          style={s.status === "cancelled" ? { textDecoration: "line-through" } : undefined}
                        >
                          {s.className}
                        </Link>{" "}
                        {s.status === "cancelled" ? <Badge tone="danger">Cancelled</Badge> : null}
                        <div className="cell-sub">
                          {s.status === "cancelled"
                            ? s.cancelReason
                            : [
                                s.coaches.map((c) => c.fullName).join(", ") || "No coach",
                                s.facilityName,
                                showBranch ? branchName(s.branchId) : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                        </div>
                      </div>
                      {s.status !== "cancelled" && d <= today ? (
                        <Link className="btn btn--secondary btn--sm" href={`/sessions/${s.id}`}>
                          Register
                          <span className="sr-only">
                            {" "}
                            for {s.className}, {formatDay(d)}
                          </span>
                        </Link>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
