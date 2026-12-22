"use client";
import { Alert, ErrorState, Icon } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { formatDate, formatMoney, monthName } from "@/lib/format";
import type { Payslip } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** A printable payslip (PAY-005). Shown as a draft until the payroll is finalised. */
export default function PayslipPage() {
  const { id, employeeId } = useParams<{ id: string; employeeId: string }>();
  const q = useApi<Payslip>(`/payroll-runs/${id}/payslips/${employeeId}`);
  const s = q.data;
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!s) return <div className="page subtle">Loading…</div>;
  const c = s.run.currency;
  const earn = s.lines.filter((l) => !l.amount.startsWith("-"));
  const take = s.lines.filter((l) => l.amount.startsWith("-"));
  return (
    <div className="page">
      <div className="page-head no-print">
        <div className="page-head__text">
          <p className="overview__date">
            <Link href={`/payroll/${id}`}>Payroll {monthName(s.run.month)}</Link>
          </p>
          <h1 className="page-title">Payslip: {s.employee.fullName}</h1>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn--primary" onClick={() => window.print()}>
            <Icon name="printer" /> Print
          </button>
        </div>
      </div>
      {!s.final ? (
        <div className="no-print">
          <Alert tone="warning">
            This is a draft. The payroll is not finalised yet, so amounts may still change.
          </Alert>
        </div>
      ) : null}
      <section className="card invoice" aria-label="Payslip">
        <div className="card__body stack">
          <div className="invoice__head">
            <div>
              <div className="invoice__brand">Payslip</div>
              <div className="cell-sub">{monthName(s.run.month)}</div>
            </div>
            <div className="invoice__meta">
              <div>
                <strong>{s.employee.fullName}</strong>
              </div>
              <div className="cell-sub">{s.employee.employeeNo}</div>
              <div className="cell-sub">{s.branches.map((b) => b.name).join(", ")}</div>
              {s.run.paidOn ? <div className="cell-sub">Paid {formatDate(s.run.paidOn)}</div> : null}
            </div>
          </div>
          <table className="table" aria-label="Earnings">
            <thead>
              <tr>
                <th>Earnings</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              {earn.map((l) => (
                <tr key={l.id}>
                  <td>{l.description}</td>
                  <td className="num nowrap">{formatMoney(l.amount, c)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {take.length ? (
            <table className="table" aria-label="Deductions">
              <thead>
                <tr>
                  <th>Deductions</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {take.map((l) => (
                  <tr key={l.id}>
                    <td>{l.description}</td>
                    <td className="num nowrap">{formatMoney(l.amount.slice(1), c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <div className="invoice__totals">
            <div className="money-row">
              <span>Earnings</span>
              <span className="num">{formatMoney(s.earnings, c)}</span>
            </div>
            <div className="money-row">
              <span>Deductions</span>
              <span className="num">{formatMoney(s.deductions, c)}</span>
            </div>
            <div className="money-row">
              <strong>Net pay</strong>
              <strong className="num">{formatMoney(s.net, c)}</strong>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
