"use client";
import { Badge, EmptyState, ErrorState, Field, Icon } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatMoney, monthName, PAYROLL_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { PayrollRunDetail, PayrollRunSummary } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** Payroll runs, newest month first (PAY-003). */
export default function PayrollPage() {
  const { canOrgWide } = useSession();
  const q = useApi<{ data: PayrollRunSummary[] }>("/payroll-runs");
  const [starting, setStarting] = useState(false);
  const rows = q.data?.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Payroll</h1>
          <p className="page-desc">
            Each month&apos;s pay is worked out from pay rates, classes taught and unpaid leave, then checked
            by a second person before it goes into the books.
          </p>
        </div>
        {canOrgWide("payroll.prepare") ? (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={() => setStarting(true)}>
              <Icon name="plus" /> Start payroll
            </button>
          </div>
        ) : null}
      </div>
      <section className="card">
        {q.error ? (
          <ErrorState message={q.error} onRetry={q.reload} />
        ) : rows.length === 0 && !q.loading ? (
          <EmptyState icon="wallet" title="No payroll yet">
            Start one for a month once staff have pay rates.
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Payroll runs">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">People</th>
                  <th className="num">Net pay</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link href={`/payroll/${r.id}`}>{monthName(r.month)}</Link>
                      <div className="cell-sub">{r.currency}</div>
                    </td>
                    <td className="num">{r.people}</td>
                    <td className="num nowrap">{formatMoney(r.net, r.currency)}</td>
                    <td>
                      <Badge tone={PAYROLL_STATUS[r.status]?.tone}>{PAYROLL_STATUS[r.status]?.label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {starting ? <StartDialog onClose={() => setStarting(false)} /> : null}
    </div>
  );
}

function StartDialog({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const { branches } = useSession();
  const currencies = [...new Set(branches.map((b) => b.currency))].sort();
  const now = new Date();
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 7);
  const [v, setV] = useState({ month: last, currency: currencies[0] ?? "" });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Start payroll"
      action="Start payroll"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!/^\d{4}-\d{2}$/.test(v.month)) return f.setErrors({ month: "Choose a month." });
        void f.run(async () => {
          const r = await api<PayrollRunDetail>("/payroll-runs", { method: "POST", body: v });
          router.push(`/payroll/${r.data.id}`);
        });
      }}
    >
      <Field label="Month" error={f.errors.month}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="month"
            value={v.month}
            onChange={(e) => setV({ ...v, month: e.target.value })}
          />
        )}
      </Field>
      {currencies.length > 1 ? (
        <Field label="Currency">
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.currency}
              onChange={(e) => setV({ ...v, currency: e.target.value })}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <p className="subtle">
        Everyone with a pay rate in this month is included. You can add hours, allowances and deductions
        before sending it for approval.
      </p>
    </FormDrawer>
  );
}
