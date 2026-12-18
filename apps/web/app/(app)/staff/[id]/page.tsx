"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatMoney, LEAVE_KIND_LABEL, PAY_KIND_LABEL, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Employee, LeaveInfo, LeaveKind, PayKind, PayRate } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;

/** One member of staff: where they work, what they are paid and their leave (PAY-001, HR-004). */
export default function StaffMemberPage() {
  const { id } = useParams<{ id: string }>();
  const { branchName, canOrgWide } = useSession();
  const q = useApi<Employee>(`/employees/${id}`);
  const e = q.data;
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!e) return <div className="page subtle">Loading…</div>;
  const current = e.assignments.filter((a) => a.isCurrent);
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <p className="overview__date">
            <Link href="/staff">Staff</Link>
          </p>
          <h1 className="page-title">
            {e.fullName}{" "}
            {e.status === "active" ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}
          </h1>
          <p className="page-desc">
            {e.employeeNo}
            {current.length
              ? ` · ${current.map((a) => `${a.position} at ${branchName(a.branchId)}`).join(", ")}`
              : " · not assigned to a branch"}
          </p>
        </div>
      </div>
      {canOrgWide("payroll.read") || canOrgWide("hr.sensitive.read") ? (
        <PayRates employeeId={e.id} editable={canOrgWide("payroll.prepare")} />
      ) : null}
      <Leave employee={e} />
    </div>
  );
}

function PayRates({ employeeId, editable }: { employeeId: string; editable: boolean }) {
  const toast = useToast();
  const q = useApi<{ data: PayRate[] }>(`/employees/${employeeId}/compensations`);
  const [adding, setAdding] = useState(false);
  const [ending, setEnding] = useState<PayRate | null>(null);
  const rows = q.data?.data ?? [];
  return (
    <section className="card" aria-labelledby="pay-title">
      <div className="card__head">
        <h2 className="card__title" id="pay-title">
          Pay
        </h2>
        <span className="spacer" />
        {editable ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Add pay rate
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : rows.length === 0 && !q.loading ? (
        <EmptyState icon="wallet" title="No pay rate yet">
          Add a monthly salary, an hourly rate or a rate per class taught.
        </EmptyState>
      ) : (
        <ul className="list" aria-label="Pay rates">
          {rows.map((r) => (
            <li key={r.id}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <strong>{formatMoney(r.amount, r.currency)}</strong> · {PAY_KIND_LABEL[r.kind]}
                <div className="cell-sub">
                  From {formatDate(r.startsOn)}
                  {r.endsOn ? ` to ${formatDate(r.endsOn)}` : ""}
                  {r.note ? ` · ${r.note}` : ""}
                </div>
              </div>
              {r.endsOn ? <Badge>Ended</Badge> : <Badge tone="success">Current</Badge>}
              {editable && !r.endsOn ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEnding(r)}>
                  End<span className="sr-only"> {PAY_KIND_LABEL[r.kind]}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {adding ? (
        <RateDialog
          employeeId={employeeId}
          onClose={() => setAdding(false)}
          onDone={() => {
            setAdding(false);
            toast("Pay rate added");
            q.reload();
          }}
        />
      ) : null}
      {ending ? (
        <EndRateDialog
          rate={ending}
          onClose={() => setEnding(null)}
          onDone={() => {
            setEnding(null);
            toast("Pay rate ended");
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function RateDialog({
  employeeId,
  onClose,
  onDone,
}: {
  employeeId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { branches } = useSession();
  const currencies = [...new Set(branches.map((b) => b.currency))].sort();
  const [v, setV] = useState({
    kind: "monthly" as PayKind,
    amount: "",
    currency: currencies[0] ?? "",
    startsOn: todayIso(),
    note: "",
  });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Add pay rate"
      action="Add pay rate"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!AMOUNT.test(v.amount) || !/[1-9]/.test(v.amount))
          errs.amount = "Enter an amount such as 4500.00.";
        if (!v.startsOn) errs.startsOn = "Choose the first day.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/employees/${employeeId}/compensations`, {
            method: "POST",
            body: { ...v, note: v.note.trim() || undefined },
          });
          onDone();
        });
      }}
    >
      <p className="subtle">A new rate replaces the current one of the same kind from its first day.</p>
      <Field label="How they are paid">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.kind}
            onChange={(e) => setV({ ...v, kind: e.target.value as PayKind })}
          >
            {(Object.keys(PAY_KIND_LABEL) as PayKind[]).map((k) => (
              <option key={k} value={k}>
                {PAY_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid-2">
        <Field label="Amount" error={f.errors.amount}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="decimal"
              value={v.amount}
              onChange={(e) => setV({ ...v, amount: e.target.value })}
            />
          )}
        </Field>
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
      </div>
      <Field label="From" error={f.errors.startsOn}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="date"
            value={v.startsOn}
            onChange={(e) => setV({ ...v, startsOn: e.target.value })}
          />
        )}
      </Field>
      <Field label="Note" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={300}
            value={v.note}
            onChange={(e) => setV({ ...v, note: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function EndRateDialog({
  rate,
  onClose,
  onDone,
}: {
  rate: PayRate;
  onClose: () => void;
  onDone: () => void;
}) {
  const [endsOn, setEndsOn] = useState(todayIso());
  const f = useSubmit();
  return (
    <FormDrawer
      title={`End ${PAY_KIND_LABEL[rate.kind]?.toLowerCase()}`}
      action="End pay rate"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/compensations/${rate.id}/end`, {
            method: "POST",
            body: { endsOn },
            version: rate.version,
          });
          onDone();
        })
      }
    >
      <Field label="Last day paid">
        {(p) => (
          <input
            {...p}
            className="input"
            type="date"
            value={endsOn}
            onChange={(e) => setEndsOn(e.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function Leave({ employee }: { employee: Employee }) {
  const { can, me, branchName } = useSession();
  const toast = useToast();
  const q = useApi<{ data: LeaveInfo[] }>(`/leave?employeeId=${employee.id}`);
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState<LeaveInfo | null>(null);
  const writable = employee.assignments.filter((a) => a.isCurrent && can("employee.write", a.branchId));
  const rows = q.data?.data ?? [];
  async function decide(l: LeaveInfo, approve: boolean) {
    try {
      await api(`/leave/${l.id}/decide`, { method: "POST", body: { approve }, version: l.version });
      toast(approve ? "Leave approved" : "Leave rejected");
      q.reload();
    } catch (e) {
      toast(errorMessage(e));
    }
  }
  return (
    <section className="card" aria-labelledby="leave-title">
      <div className="card__head">
        <h2 className="card__title" id="leave-title">
          Leave
        </h2>
        <span className="spacer" />
        {writable.length ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAsking(true)}>
            <Icon name="plus" /> Request leave
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : rows.length === 0 && !q.loading ? (
        <div className="card__body subtle">No leave recorded.</div>
      ) : (
        <ul className="list" aria-label="Leave">
          {rows.map((l) => (
            <li key={l.id} style={{ flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 200 }}>
                <strong>{LEAVE_KIND_LABEL[l.kind]}</strong> · {l.days} day{l.days === 1 ? "" : "s"}
                <div className="cell-sub">
                  {formatDate(l.startsOn)}
                  {l.endsOn !== l.startsOn ? ` to ${formatDate(l.endsOn)}` : ""} · {branchName(l.branchId)}
                  {l.reason ? ` · ${l.reason}` : ""}
                  {l.decisionNote ? ` · ${l.decisionNote}` : ""}
                </div>
              </div>
              <Badge
                tone={l.status === "approved" ? "success" : l.status === "requested" ? "warning" : undefined}
              >
                {l.status === "requested" ? "Waiting" : l.status[0]!.toUpperCase() + l.status.slice(1)}
              </Badge>
              {l.status === "requested" && can("employee.write", l.branchId) ? (
                l.requestedBy === me.user.id ? (
                  <span className="cell-sub">Someone else must decide</span>
                ) : (
                  <span className="row">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => void decide(l, false)}
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      className="btn btn--primary btn--sm"
                      onClick={() => void decide(l, true)}
                    >
                      Approve
                    </button>
                  </span>
                )
              ) : null}
              {["requested", "approved"].includes(l.status) && can("employee.write", l.branchId) ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setCancelling(l)}>
                  Cancel<span className="sr-only"> leave from {formatDate(l.startsOn)}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {asking ? (
        <LeaveDialog
          employeeId={employee.id}
          branchIds={writable.map((a) => a.branchId)}
          onClose={() => setAsking(false)}
          onDone={() => {
            setAsking(false);
            toast("Leave requested. Someone else must approve it.");
            q.reload();
          }}
        />
      ) : null}
      {cancelling ? (
        <ReasonDialog
          title="Cancel leave"
          intro="The leave is kept in the history as cancelled."
          action="Cancel leave"
          danger
          onClose={() => setCancelling(null)}
          send={(reason) =>
            api(`/leave/${cancelling.id}/cancel`, {
              method: "POST",
              body: { reason },
              version: cancelling.version,
            })
          }
          onDone={() => {
            setCancelling(null);
            toast("Leave cancelled");
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function LeaveDialog({
  employeeId,
  branchIds,
  onClose,
  onDone,
}: {
  employeeId: string;
  branchIds: string[];
  onClose: () => void;
  onDone: () => void;
}) {
  const { branchName } = useSession();
  const [v, setV] = useState({
    branchId: branchIds[0] ?? "",
    kind: "annual" as LeaveKind,
    startsOn: todayIso(),
    endsOn: todayIso(),
    reason: "",
  });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Request leave"
      action="Request leave"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!v.startsOn || !v.endsOn || v.endsOn < v.startsOn)
          return f.setErrors({ endsOn: "The last day must be on or after the first day." });
        void f.run(async () => {
          await api(`/employees/${employeeId}/leave`, {
            method: "POST",
            body: { ...v, reason: v.reason.trim() || undefined },
          });
          onDone();
        });
      }}
    >
      {branchIds.length > 1 ? (
        <Field label="Branch">
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.branchId}
              onChange={(e) => setV({ ...v, branchId: e.target.value })}
            >
              {branchIds.map((b) => (
                <option key={b} value={b}>
                  {branchName(b)}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <Field label="Kind of leave">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.kind}
            onChange={(e) => setV({ ...v, kind: e.target.value as LeaveKind })}
          >
            {(Object.keys(LEAVE_KIND_LABEL) as LeaveKind[]).map((k) => (
              <option key={k} value={k}>
                {LEAVE_KIND_LABEL[k]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid-2">
        <Field label="First day">
          {(p) => (
            <input
              {...p}
              className="input"
              type="date"
              value={v.startsOn}
              onChange={(e) => setV({ ...v, startsOn: e.target.value })}
            />
          )}
        </Field>
        <Field label="Last day" error={f.errors.endsOn}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="date"
              value={v.endsOn}
              onChange={(e) => setV({ ...v, endsOn: e.target.value })}
            />
          )}
        </Field>
      </div>
      <p className="subtle">Unpaid leave is taken off a monthly salary by calendar day in the payroll.</p>
      <Field label="Reason" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={500}
            value={v.reason}
            onChange={(e) => setV({ ...v, reason: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
