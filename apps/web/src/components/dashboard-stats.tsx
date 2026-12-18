"use client";
import { EmptyState, ErrorState, Icon } from "@redbelt/ui";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatDate, formatMoney, plural } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Dashboard } from "@/lib/types";
import { useApi } from "@/lib/use-api";

function Stat({ label, value, note }: { label: string; value: ReactNode; note: ReactNode }) {
  return (
    <div className="stat">
      <div className="stat__label">{label}</div>
      <div className="stat__value">{value}</div>
      <div className="stat__delta">{note}</div>
    </div>
  );
}

/** Dashboard v1 key figures (RPT-001). Each figure only appears for users allowed to see it. */
export function DashboardStats() {
  const q = useApi<Dashboard>("/dashboard");
  const d = q.data;
  if (q.error)
    return (
      <section className="card" style={{ marginBlockEnd: 24 }}>
        <ErrorState message={q.error} onRetry={q.reload} />
      </section>
    );
  if (!d)
    return <div className="stats skeleton" style={{ height: 106, marginBlockEnd: 24 }} aria-hidden="true" />;

  const tiles: ReactNode[] = [];
  if (d.students)
    tiles.push(
      <Stat
        key="students"
        label="Active students"
        value={d.students.active.toLocaleString("en-GB")}
        note={`${d.students.newLast30Days} registered in the last 30 days`}
      />,
    );
  if (d.today)
    tiles.push(
      <Stat
        key="today"
        label="Sessions today"
        value={d.today.sessions}
        note={`${d.today.registersTaken} registers taken${d.today.cancelled ? ` · ${d.today.cancelled} cancelled` : ""}`}
      />,
    );
  if (d.attendance7Days) {
    const a = d.attendance7Days;
    const total = a.present + a.late + a.absent + a.excused;
    const came = a.present + a.late;
    tiles.push(
      <Stat
        key="attendance"
        label="Attendance, last 7 days"
        value={total ? `${Math.round((came / total) * 100)}%` : "No marks"}
        note={total ? `${came} of ${plural(total, "mark")} present or late` : "No registers taken this week"}
      />,
    );
  }
  if (d.memberships)
    tiles.push(
      <Stat
        key="memberships"
        label="Current memberships"
        value={d.memberships.current.toLocaleString("en-GB")}
        note={d.memberships.paused ? `${d.memberships.paused} paused` : "None paused"}
      />,
    );
  if (!tiles.length && !d.money?.length) return null;

  return (
    <>
      <section
        className={`stats stats--${tiles.length}`}
        aria-label="Key figures"
        style={{ marginBlockEnd: 24 }}
      >
        {tiles}
      </section>
      {d.money?.map((m) => (
        <section
          key={m.currency}
          className="stats stats--3"
          aria-label={d.money!.length > 1 ? `Money in ${m.currency}` : "Money"}
          style={{ marginBlockEnd: 24 }}
        >
          <Stat
            label="Invoiced this month"
            value={formatMoney(m.invoicedThisMonth, m.currency)}
            note="Cancelled invoices left out"
          />
          <Stat
            label="Received this month"
            value={formatMoney(m.receivedThisMonth, m.currency)}
            note="Payments taken, all methods"
          />
          <Stat
            label="Owed now"
            value={formatMoney(m.owedNow, m.currency)}
            note={<Link href="/finance">See who owes</Link>}
          />
        </section>
      ))}
      {d.memberships ? <EndingSoon items={d.memberships.endingSoon} /> : null}
    </>
  );
}

function EndingSoon({ items }: { items: NonNullable<Dashboard["memberships"]>["endingSoon"] }) {
  const { branchName, branches } = useSession();
  return (
    <section className="card" aria-labelledby="ending-title" style={{ marginBlockEnd: 24 }}>
      <div className="card__head">
        <h2 className="card__title" id="ending-title">
          Memberships ending in the next 14 days
        </h2>
      </div>
      {items.length === 0 ? (
        <EmptyState icon="circle-check" title="Nothing to renew">
          No memberships end in the next two weeks without a renewal.
        </EmptyState>
      ) : (
        <ul className="list">
          {items.map((m) => (
            <li key={m.id}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <Link href={`/students/${m.studentId}`}>{m.studentName}</Link>
                <div className="cell-sub">
                  {m.planName}
                  {branches.length > 1 ? ` · ${branchName(m.branchId)}` : ""}
                </div>
              </div>
              <span className="time nowrap">
                <Icon name="clock" /> {formatDate(m.endDate)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
