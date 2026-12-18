"use client";
import { Alert, Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api, errorMessage } from "@/lib/api";
import { formatMoney, monthName, PAYROLL_STATUS, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { PayrollRunDetail } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const LINE_KIND: Record<string, string> = {
  salary: "Salary",
  per_class: "Classes taught",
  hourly: "Hours",
  unpaid_leave: "Unpaid leave",
  allowance: "Allowance",
  deduction: "Deduction",
  adjustment: "Adjustment",
};

/** One month's payroll: each person's lines, and the steps from draft to paid (PAY-003..006). */
export default function PayrollRunPage() {
  const { id } = useParams<{ id: string }>();
  const { canOrgWide, me, branchName } = useSession();
  const toast = useToast();
  const q = useApi<PayrollRunDetail>(`/payroll-runs/${id}`);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"line" | "return" | "pay" | null>(null);
  const run = q.data;
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!run) return <div className="page subtle">Loading…</div>;
  const status = PAYROLL_STATUS[run.status]!;
  const draft = run.status === "draft";
  const prepare = canOrgWide("payroll.prepare");

  async function step(action: string, done: string) {
    setBusy(true);
    setFailure(null);
    try {
      await api(`/payroll-runs/${run!.id}/${action}`, { method: "POST", body: {}, version: run!.version });
      toast(done);
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  async function removeLine(lineId: string) {
    setFailure(null);
    try {
      await api(`/payroll-lines/${lineId}/remove`, { method: "POST", body: {} });
      toast("Line removed");
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <p className="overview__date">
            <Link href="/payroll">Payroll</Link>
          </p>
          <h1 className="page-title">
            {monthName(run.month)} <Badge tone={status.tone}>{status.label}</Badge>
          </h1>
          <p className="page-desc">
            Net pay {formatMoney(run.net, run.currency)} for {run.employees.length}{" "}
            {run.employees.length === 1 ? "person" : "people"}
            {run.paidOn ? ` · paid ${run.paidOn}` : ""}
          </p>
        </div>
        <div className="page-actions">
          {draft && prepare ? (
            <>
              <button
                type="button"
                className="btn btn--ghost"
                disabled={busy}
                onClick={() => void step("recalculate", "Payroll recalculated")}
              >
                <Icon name="refresh-cw" /> Recalculate
              </button>
              <button type="button" className="btn btn--secondary" onClick={() => setDialog("line")}>
                <Icon name="plus" /> Add line
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void step("submit", "Sent for approval")}
              >
                Send for approval
              </button>
            </>
          ) : null}
          {run.status === "in_review" && canOrgWide("payroll.approve") ? (
            run.submittedBy === me.user.id ? (
              <span className="cell-sub">Someone else must approve a payroll you sent</span>
            ) : (
              <>
                <button type="button" className="btn btn--ghost" onClick={() => setDialog("return")}>
                  Send back
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={busy}
                  onClick={() => void step("approve", "Payroll approved")}
                >
                  Approve
                </button>
              </>
            )
          ) : null}
          {run.status === "approved" && canOrgWide("payroll.finalise") ? (
            <>
              {canOrgWide("payroll.approve") ? (
                <button type="button" className="btn btn--ghost" onClick={() => setDialog("return")}>
                  Send back
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void step("finalise", "Payroll finalised and posted to the books")}
              >
                Finalise
              </button>
            </>
          ) : null}
          {run.status === "finalised" && canOrgWide("payroll.finalise") ? (
            <button type="button" className="btn btn--primary" onClick={() => setDialog("pay")}>
              <Icon name="banknote" /> Mark as paid
            </button>
          ) : null}
        </div>
      </div>

      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      {run.returnedReason && draft ? <Alert tone="warning">Sent back: {run.returnedReason}</Alert> : null}
      {run.warnings.map((w) => (
        <Alert key={w} tone="info">
          {w}
        </Alert>
      ))}
      {run.status === "approved" ? (
        <Alert tone="info">
          Finalising posts the salaries to the books, split by branch. It cannot be undone; corrections go in
          a later month.
        </Alert>
      ) : null}

      {run.employees.length === 0 ? (
        <section className="card card__body subtle">
          Nobody has a pay rate in {run.currency} for this month.
        </section>
      ) : (
        run.employees.map((e) => (
          <section key={e.employeeId} className="card" aria-label={e.fullName}>
            <div className="card__head" style={{ flexWrap: "wrap", rowGap: 8 }}>
              <h2 className="card__title">
                <Link href={`/staff/${e.employeeId}`}>{e.fullName}</Link>
                <span className="cell-sub"> · {e.employeeNo}</span>
              </h2>
              <span className="spacer" />
              <strong className="num">{formatMoney(e.net, run.currency)}</strong>
              <Link className="btn btn--ghost btn--sm" href={`/payroll/${run.id}/payslips/${e.employeeId}`}>
                Payslip<span className="sr-only"> for {e.fullName}</span>
              </Link>
            </div>
            <div className="table-wrap" tabIndex={0}>
              <table className="table" aria-label={`Pay lines for ${e.fullName}`}>
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="hide-mobile">Branch</th>
                    <th className="num">Amount</th>
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {e.lines.map((l) => (
                    <tr key={l.id}>
                      <td>
                        {LINE_KIND[l.kind]}
                        <div className="cell-sub">{l.description}</div>
                      </td>
                      <td className="hide-mobile">{branchName(l.branchId)}</td>
                      <td className="num nowrap">{formatMoney(l.amount, run.currency)}</td>
                      <td className="nowrap">
                        {draft && prepare && !l.auto ? (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => void removeLine(l.id)}
                          >
                            Remove<span className="sr-only"> {l.description}</span>
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}

      {run.branchTotals.length > 1 ? (
        <section className="card" aria-labelledby="by-branch">
          <div className="card__head">
            <h2 className="card__title" id="by-branch">
              Cost by branch
            </h2>
          </div>
          <ul className="list">
            {run.branchTotals.map((b) => (
              <li key={b.branchId}>
                <span style={{ flex: 1 }}>{branchName(b.branchId)}</span>
                <strong className="num">{formatMoney(b.total, run.currency)}</strong>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {dialog === "line" ? (
        <LineDialog
          run={run}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast("Line added");
            q.reload();
          }}
        />
      ) : null}
      {dialog === "return" ? (
        <ReasonDialog
          title="Send payroll back"
          intro="It goes back to draft so it can be corrected and sent again."
          action="Send back"
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/payroll-runs/${run.id}/return`, { method: "POST", body: { reason }, version: run.version })
          }
          onDone={() => {
            setDialog(null);
            toast("Sent back to draft");
            q.reload();
          }}
        />
      ) : null}
      {dialog === "pay" ? (
        <PayDialog
          run={run}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            toast("Payroll marked as paid");
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function LineDialog({
  run,
  onClose,
  onDone,
}: {
  run: PayrollRunDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const { branches } = useSession();
  const people = run.employees;
  const [v, setV] = useState({
    employeeId: people[0]?.employeeId ?? "",
    branchId: people[0]?.lines[0]?.branchId ?? branches[0]?.id ?? "",
    kind: "allowance",
    description: "",
    quantity: "1",
    rate: "",
  });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Add a pay line"
      action="Add line"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!v.employeeId) errs.employeeId = "Choose a person.";
        if (!v.description.trim()) errs.description = "Say what it is for.";
        if (!/^\d{1,6}(\.\d{1,2})?$/.test(v.quantity)) errs.quantity = "Enter a number such as 8 or 7.5.";
        if (!(v.kind === "adjustment" ? /^-?\d{1,10}(\.\d{1,3})?$/ : /^\d{1,10}(\.\d{1,3})?$/).test(v.rate))
          errs.rate = "Enter an amount such as 250.00.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/payroll-runs/${run.id}/lines`, {
            method: "POST",
            body: { ...v, description: v.description.trim() },
            version: run.version,
          });
          onDone();
        });
      }}
    >
      <Field
        label="Person"
        error={f.errors.employeeId}
        help="Only people in this payroll. Add a pay rate on their staff page first."
      >
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.employeeId}
            onChange={(e) => setV({ ...v, employeeId: e.target.value })}
          >
            {people.map((e) => (
              <option key={e.employeeId} value={e.employeeId}>
                {e.fullName}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Branch it is charged to">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.branchId}
            onChange={(e) => setV({ ...v, branchId: e.target.value })}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Kind">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.kind}
            onChange={(e) => setV({ ...v, kind: e.target.value })}
          >
            <option value="hourly">Hours worked</option>
            <option value="allowance">Allowance or bonus</option>
            <option value="deduction">Deduction</option>
            <option value="adjustment">Correction to an earlier month</option>
          </select>
        )}
      </Field>
      <Field label="What it is for" error={f.errors.description}>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={200}
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label={v.kind === "hourly" ? "Hours" : "Quantity"} error={f.errors.quantity}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="decimal"
              value={v.quantity}
              onChange={(e) => setV({ ...v, quantity: e.target.value })}
            />
          )}
        </Field>
        <Field
          label={v.kind === "hourly" ? "Rate per hour" : "Amount each"}
          error={f.errors.rate}
          help={v.kind === "adjustment" ? "Use a minus sign to take money back." : undefined}
        >
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="decimal"
              value={v.rate}
              onChange={(e) => setV({ ...v, rate: e.target.value })}
            />
          )}
        </Field>
      </div>
    </FormDrawer>
  );
}

function PayDialog({
  run,
  onClose,
  onDone,
}: {
  run: PayrollRunDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const [v, setV] = useState({ paidOn: todayIso(), method: "bank_transfer" });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Mark payroll as paid"
      action="Mark as paid"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/payroll-runs/${run.id}/pay`, { method: "POST", body: v, version: run.version });
          onDone();
        })
      }
    >
      <p className="subtle">
        Records that {formatMoney(run.net, run.currency)} was paid out. It does not send any money.
      </p>
      <Field label="Paid on" error={f.errors.paidOn}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="date"
            value={v.paidOn}
            onChange={(e) => setV({ ...v, paidOn: e.target.value })}
          />
        )}
      </Field>
      <Field label="Paid by">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.method}
            onChange={(e) => setV({ ...v, method: e.target.value })}
          >
            <option value="bank_transfer">Bank transfer</option>
            <option value="cash">Cash</option>
            <option value="cheque">Cheque</option>
          </select>
        )}
      </Field>
    </FormDrawer>
  );
}
