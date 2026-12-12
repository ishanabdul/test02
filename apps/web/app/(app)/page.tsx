"use client";
import { Alert, Badge, EmptyState, ErrorState, Icon, SkeletonRows } from "@redbelt/ui";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, humanAction, plural } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { AuditEntry, Branch, Page, StaffRow } from "@/lib/types";

interface Roster {
  branch: Branch;
  staff: StaffRow[] | null; // null = not permitted to read staff here
}

function greeting(d: Date) {
  const h = d.getHours();
  return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

const longDate = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export default function OverviewPage() {
  const { me, branches, can, branchName } = useSession();
  const active = branches.filter((b) => b.isActive);
  const inactive = branches.length - active.length;
  const [roster, setRoster] = useState<Roster[] | null>(null);
  const [rosterError, setRosterError] = useState<string | null>(null);
  const [activity, setActivity] = useState<AuditEntry[] | null>(null);
  const canAudit = me.permissions.some((p) => p.permission === "audit.read");
  const [now] = useState(() => new Date());

  const activeKey = active.map((b) => b.id).join(",");
  useEffect(() => {
    let cancelled = false;
    setRosterError(null);
    Promise.all(
      active.map(async (branch): Promise<Roster> => {
        if (!can("employee.read", branch.id)) return { branch, staff: null };
        const r = await api<{ data: StaffRow[] }>(`/branches/${branch.id}/staff`);
        return { branch, staff: r.data.data };
      }),
    )
      .then((rows) => !cancelled && setRoster(rows))
      .catch((e: unknown) => !cancelled && setRosterError(errorMessage(e)));
    return () => {
      cancelled = true;
    };
    // Refetch only when the set of active branches changes.
  }, [activeKey]);

  useEffect(() => {
    if (!canAudit) return;
    api<Page<AuditEntry>>("/audit-log?limit=8")
      .then((r) => setActivity(r.data.data))
      .catch(() => setActivity([]));
  }, [canAudit]);

  const firstName = me.user.fullName.split(/\s+/)[0] ?? me.user.fullName;
  const readable = roster?.filter((r) => r.staff !== null) ?? [];
  const uniqueStaff = new Set(readable.flatMap((r) => (r.staff ?? []).map((s) => s.employeeId))).size;
  const noManager = readable.filter((r) => !(r.staff ?? []).some((s) => s.isManager));

  return (
    <div className="page overview">
      <header className="overview__head">
        <p className="overview__date">{longDate.format(now)}</p>
        <h1 className="overview__title">
          {greeting(now)}, {firstName}
        </h1>
        <p className="overview__summary">
          {plural(active.length, "active branch", "active branches")}
          {inactive ? `, ${inactive} inactive` : ""}.
          {roster && readable.length
            ? ` ${plural(uniqueStaff, "person", "people")} on current staff assignments.`
            : ""}
        </p>
      </header>

      {noManager.length ? (
        <section className="overview__attention" aria-label="Needs attention">
          <Alert
            tone="warning"
            title={
              noManager.length === 1
                ? "A branch has no manager"
                : `${noManager.length} branches have no manager`
            }
          >
            {noManager.map((r, i) => (
              <span key={r.branch.id}>
                {i ? ", " : ""}
                <Link href={`/branches/${r.branch.id}`}>{r.branch.name}</Link>
              </span>
            ))}
            . Assign one from the branch&apos;s Staff tab.
          </Alert>
        </section>
      ) : null}

      <div className="overview__grid">
        <section className="card" aria-labelledby="roster-title">
          <div className="card__head">
            <h2 className="card__title" id="roster-title">
              Branches
            </h2>
            <span className="spacer" />
            <Link className="btn btn--ghost btn--sm" href="/branches">
              All branches <Icon name="chevron-right" />
            </Link>
          </div>
          {rosterError ? (
            <ErrorState message={rosterError} />
          ) : active.length === 0 ? (
            <EmptyState icon="building-2" title="No active branches">
              {can("branch.create") ? "Add a branch to get started." : "No branches are assigned to you."}
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Branch</th>
                    <th>Manager</th>
                    <th className="num">Staff</th>
                  </tr>
                </thead>
                <tbody aria-busy={!roster}>
                  {!roster ? (
                    <SkeletonRows columns={3} rows={Math.min(active.length, 4)} />
                  ) : (
                    roster.map(({ branch, staff }) => {
                      const managers = (staff ?? []).filter((s) => s.isManager);
                      return (
                        <tr key={branch.id}>
                          <td>
                            <div className="cell-main">
                              <div>
                                <Link href={`/branches/${branch.id}`}>{branch.name}</Link>
                                <div className="cell-sub">{branch.city ?? branch.code}</div>
                              </div>
                            </div>
                          </td>
                          <td>
                            {staff === null ? (
                              <span className="subtle">Not visible to you</span>
                            ) : managers.length ? (
                              managers.map((m) => m.employee.fullName).join(", ")
                            ) : (
                              <Badge tone="warning">None assigned</Badge>
                            )}
                          </td>
                          <td className="num">{staff === null ? "—" : staff.length}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {canAudit ? (
          <section className="card" aria-labelledby="activity-title">
            <div className="card__head">
              <h2 className="card__title" id="activity-title">
                Latest activity
              </h2>
              <span className="spacer" />
              <Link className="btn btn--ghost btn--sm" href="/audit">
                Audit log <Icon name="chevron-right" />
              </Link>
            </div>
            {activity === null ? (
              <ul className="list" aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <li key={i}>
                    <div className="skeleton" style={{ width: `${55 + i * 9}%` }} />
                  </li>
                ))}
              </ul>
            ) : activity.length === 0 ? (
              <EmptyState icon="file-text" title="Nothing recorded yet" />
            ) : (
              <ol className="list activity">
                {activity.map((a) => (
                  <li key={a.id}>
                    <div className="activity__text">
                      <span className="activity__what">{humanAction(a.action)}</span>
                      <span className="cell-sub">
                        {a.actor?.fullName ?? "System"},{" "}
                        {a.branchId ? branchName(a.branchId) : "Organisation-wide"}
                      </span>
                    </div>
                    <time className="time" dateTime={a.at}>
                      {formatDateTime(a.at)}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
