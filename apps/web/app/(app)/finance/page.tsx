"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, SkeletonRows, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatDate, formatMoney, INVOICE_STATE, METHOD_LABEL, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  Account,
  ExpenseInfo,
  InvoiceSummary,
  PaymentInfo,
  PaymentMethod,
  RefundInfo,
} from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Tab = "overview" | "invoices" | "payments" | "refunds" | "expenses";
const TABS: { value: Tab; label: string }[] = [
  { value: "overview", label: "Overview" },
  { value: "invoices", label: "Invoices" },
  { value: "payments", label: "Payments" },
  { value: "refunds", label: "Refunds" },
  { value: "expenses", label: "Expenses" },
];
const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;
const METHODS: PaymentMethod[] = ["cash", "card", "bank_transfer", "cheque"];
const zero = (v: string) => /^0(\.0+)?$/.test(v);

interface Summary {
  from: string;
  to: string;
  data: {
    currency: string;
    income: { code: string; name: string; amount: string }[];
    incomeTotal: string;
    expenses: { code: string; name: string; amount: string }[];
    expenseTotal: string;
    profit: string;
    received: string;
    receivedByMethod: { method: string; amount: string }[];
    refunded: string;
    owedNow: string;
  }[];
}
interface Receivables {
  totals: {
    currency: string;
    current: string;
    days1to30: string;
    days31to60: string;
    days61plus: string;
    total: string;
  }[];
  data: {
    invoiceId: string;
    number: string;
    studentId: string;
    studentName: string;
    studentNo: string;
    dueDate: string;
    currency: string;
    balance: string;
    daysLate: number;
  }[];
}

/** Finance at a glance (FIN-011..015, RPT-002): money in, money owed, income and expenses, refunds to approve. */
export default function FinancePage() {
  const { branches, branchName, can } = useSession();
  const [tab, setTab] = useState<Tab>("overview");
  const [branchId, setBranchId] = useState("");
  const today = todayIso();
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [to, setTo] = useState(today);
  const visible = branches.filter((b) => can("finance.read", b.id));
  const qs = `${branchId ? `branchId=${branchId}&` : ""}from=${from}&to=${to}`;

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Finance</h1>
          <p className="page-desc">
            Every figure comes from the books, so the reports always agree with the invoices and payments.
          </p>
        </div>
        {visible.some((b) => can("report.export", b.id)) ? (
          <div className="page-actions">
            <a className="btn btn--secondary" href={`/api/v1/finance/journals/export?${qs}`} download>
              <Icon name="download" /> Export journals (CSV)
            </a>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar" style={{ flexWrap: "wrap" }}>
          <div className="segmented segmented--scroll" role="group" aria-label="Show">
            {TABS.map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={tab === t.value}
                onClick={() => setTab(t.value)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <span className="spacer" />
          {visible.length > 1 ? (
            <select
              className="select"
              aria-label="Branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">All my branches</option>
              {visible.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
          {tab !== "refunds" ? (
            <>
              <input
                className="input"
                type="date"
                aria-label="From"
                value={from}
                max={to}
                onChange={(e) => setFrom(e.target.value)}
              />
              <input
                className="input"
                type="date"
                aria-label="To"
                value={to}
                min={from}
                onChange={(e) => setTo(e.target.value)}
              />
            </>
          ) : null}
        </div>
      </section>

      {tab === "overview" ? <Overview qs={qs} branchId={branchId} /> : null}
      {tab === "invoices" ? <Invoices qs={qs} branchName={branchName} /> : null}
      {tab === "payments" ? <Payments qs={qs} /> : null}
      {tab === "refunds" ? <Refunds branchId={branchId} /> : null}
      {tab === "expenses" ? <Expenses qs={qs} branchName={branchName} /> : null}
    </div>
  );
}

function Overview({ qs, branchId }: { qs: string; branchId: string }) {
  const s = useApi<Summary>(`/finance/summary?${qs}`);
  const r = useApi<Receivables>(`/finance/receivables${branchId ? `?branchId=${branchId}` : ""}`);
  if (s.error) return <ErrorState message={s.error} onRetry={s.reload} />;
  const rows = s.data?.data ?? [];
  return (
    <>
      {rows.length === 0 && !s.loading ? (
        <section className="card">
          <EmptyState icon="wallet" title="Nothing in the books for these dates">
            Invoices, payments and expenses will show here.
          </EmptyState>
        </section>
      ) : null}
      {rows.map((c) => (
        <section key={c.currency} className="card" aria-label={`Figures in ${c.currency}`}>
          <div className="card__body stack">
            <div className="stats stats--3" aria-label="Key figures">
              <div className="stat">
                <div className="stat__label">Money received</div>
                <div className="stat__value">{formatMoney(c.received, c.currency)}</div>
                <div className="cell-sub">
                  {c.receivedByMethod
                    .map((m) => `${METHOD_LABEL[m.method]} ${formatMoney(m.amount, c.currency)}`)
                    .join(" · ") || "No payments"}
                </div>
              </div>
              <div className="stat">
                <div className="stat__label">Owed to the academy now</div>
                <div className="stat__value">{formatMoney(c.owedNow, c.currency)}</div>
              </div>
              <div className="stat">
                <div className="stat__label">Income less expenses</div>
                <div className="stat__value">{formatMoney(c.profit, c.currency)}</div>
                {!zero(c.refunded) ? (
                  <div className="cell-sub">Refunds paid {formatMoney(c.refunded, c.currency)}</div>
                ) : null}
              </div>
            </div>
            <div className="grid-2">
              <div>
                <h2 className="day-group__title">Income</h2>
                <ul className="list" aria-label="Income">
                  {c.income.map((l) => (
                    <li key={l.code}>
                      <span style={{ flex: 1 }}>{l.name}</span>
                      <span className="num">{formatMoney(l.amount, c.currency)}</span>
                    </li>
                  ))}
                  <li>
                    <strong style={{ flex: 1 }}>Total income</strong>
                    <strong className="num">{formatMoney(c.incomeTotal, c.currency)}</strong>
                  </li>
                </ul>
              </div>
              <div>
                <h2 className="day-group__title">Expenses</h2>
                <ul className="list" aria-label="Expenses">
                  {c.expenses.map((l) => (
                    <li key={l.code}>
                      <span style={{ flex: 1 }}>{l.name}</span>
                      <span className="num">{formatMoney(l.amount, c.currency)}</span>
                    </li>
                  ))}
                  <li>
                    <strong style={{ flex: 1 }}>Total expenses</strong>
                    <strong className="num">{formatMoney(c.expenseTotal, c.currency)}</strong>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>
      ))}
      <section className="card" aria-labelledby="owed-title">
        <div className="card__head">
          <h2 className="card__title" id="owed-title">
            Who owes money
          </h2>
        </div>
        {r.error ? (
          <ErrorState message={r.error} onRetry={r.reload} />
        ) : (r.data?.data.length ?? 0) === 0 ? (
          <div className="card__body subtle">{r.loading ? "Loading…" : "Nobody owes anything."}</div>
        ) : (
          <>
            {r.data!.totals.map((t) => (
              <div key={t.currency} className="card__body money-row" style={{ paddingBlockEnd: 0 }}>
                <span>Not yet due {formatMoney(t.current, t.currency)}</span>
                <span>1–30 days late {formatMoney(t.days1to30, t.currency)}</span>
                <span>31–60 days late {formatMoney(t.days31to60, t.currency)}</span>
                <span>Over 60 days {formatMoney(t.days61plus, t.currency)}</span>
              </div>
            ))}
            <div className="table-wrap" tabIndex={0}>
              <table className="table" aria-label="Unpaid invoices">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Invoice</th>
                    <th className="hide-mobile">Due</th>
                    <th className="num">Owed</th>
                  </tr>
                </thead>
                <tbody>
                  {r.data!.data.map((x) => (
                    <tr key={x.invoiceId}>
                      <td>
                        <Link href={`/students/${x.studentId}`}>{x.studentName}</Link>
                        <div className="cell-sub">{x.studentNo}</div>
                      </td>
                      <td>
                        <Link href={`/invoices/${x.invoiceId}`}>{x.number}</Link>
                      </td>
                      <td className="hide-mobile nowrap">
                        {formatDate(x.dueDate)}
                        {x.daysLate ? <div className="cell-sub">{x.daysLate} days late</div> : null}
                      </td>
                      <td className="num nowrap">{formatMoney(x.balance, x.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </>
  );
}

function Invoices({ qs, branchName }: { qs: string; branchName: (id: string) => string }) {
  const [status, setStatus] = useState("");
  const q = useApi<{ data: InvoiceSummary[] }>(`/invoices?${qs}${status ? `&status=${status}` : ""}`);
  const rows = q.data?.data ?? [];
  return (
    <section className="card">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Invoice status">
          {[
            ["", "All"],
            ["open", "Unpaid"],
            ["overdue", "Overdue"],
            ["paid", "Paid"],
            ["void", "Void"],
          ].map(([v, l]) => (
            <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v!)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.loading && rows.length === 0 ? (
        <EmptyState icon="file-text" title="No invoices for these dates">
          Invoices are created from a student&apos;s profile.
        </EmptyState>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Invoices">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Student</th>
                <th className="hide-mobile">Branch</th>
                <th className="num">Total</th>
                <th className="num">Owed</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody aria-busy={q.loading}>
              {q.loading ? (
                <SkeletonRows columns={6} rows={3} />
              ) : (
                rows.map((i) => (
                  <tr key={i.id}>
                    <td>
                      <Link href={`/invoices/${i.id}`}>{i.number}</Link>
                      <div className="cell-sub">{formatDate(i.issueDate)}</div>
                    </td>
                    <td>
                      <Link href={`/students/${i.studentId}`}>{i.studentName}</Link>
                    </td>
                    <td className="hide-mobile">{branchName(i.branchId)}</td>
                    <td className="num nowrap">{formatMoney(i.total, i.currency)}</td>
                    <td className="num nowrap">{formatMoney(i.balance, i.currency)}</td>
                    <td>
                      <Badge tone={INVOICE_STATE[i.state]?.tone}>{INVOICE_STATE[i.state]?.label}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Payments({ qs }: { qs: string }) {
  const q = useApi<{ data: PaymentInfo[] }>(`/payments?${qs}`);
  const rows = q.data?.data ?? [];
  return (
    <section className="card">
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.loading && rows.length === 0 ? (
        <EmptyState icon="banknote" title="No payments for these dates">
          Payments are recorded from a student&apos;s profile.
        </EmptyState>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Payments">
            <thead>
              <tr>
                <th>Receipt</th>
                <th>Student</th>
                <th>Paid by</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody aria-busy={q.loading}>
              {q.loading ? (
                <SkeletonRows columns={4} rows={3} />
              ) : (
                rows.map((p) => (
                  <tr key={p.id}>
                    <td>
                      {p.receiptNo}
                      <div className="cell-sub">{formatDate(p.receivedOn)}</div>
                    </td>
                    <td>
                      <Link href={`/students/${p.studentId}`}>{p.studentName}</Link>
                    </td>
                    <td>
                      {METHOD_LABEL[p.method]}
                      {p.reference ? <div className="cell-sub">{p.reference}</div> : null}
                    </td>
                    <td className="num nowrap">{formatMoney(p.amount, p.currency)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Refunds({ branchId }: { branchId: string }) {
  const { can, me } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState("requested");
  const q = useApi<{ data: RefundInfo[] }>(
    `/refunds?status=${status}${branchId ? `&branchId=${branchId}` : ""}`,
  );
  const [deciding, setDeciding] = useState<{ r: RefundInfo; approve: boolean } | null>(null);
  const rows = q.data?.data ?? [];
  return (
    <section className="card">
      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Refund status">
          {[
            ["requested", "Waiting for approval"],
            ["approved", "Paid out"],
            ["rejected", "Rejected"],
          ].map(([v, l]) => (
            <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v!)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.loading && rows.length === 0 ? (
        <EmptyState icon="undo-2" title={status === "requested" ? "No refunds waiting" : "None yet"}>
          Refunds are requested from a payment on the student&apos;s profile.
        </EmptyState>
      ) : (
        <ul className="list" aria-label="Refunds">
          {rows.map((r) => {
            const mine = r.requestedBy === me.user.id;
            return (
              <li key={r.id} style={{ flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <strong>{formatMoney(r.amount, r.currency)}</strong> · {METHOD_LABEL[r.method]} ·{" "}
                  {r.refundNo}
                  <div className="cell-sub">
                    From {r.receiptNo} · {r.reason} · asked by {r.requestedByName ?? "unknown"}
                    {r.decidedByName ? ` · decided by ${r.decidedByName}` : ""}
                    {r.decisionNote ? `: ${r.decisionNote}` : ""}
                  </div>
                </div>
                {r.status === "requested" && can("refund.approve", r.branchId) ? (
                  mine ? (
                    <span className="cell-sub">Someone else must approve your request</span>
                  ) : (
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDeciding({ r, approve: false })}
                      >
                        Reject
                      </button>
                      <button
                        type="button"
                        className="btn btn--primary btn--sm"
                        onClick={() => setDeciding({ r, approve: true })}
                      >
                        Approve and pay<span className="sr-only"> {r.refundNo}</span>
                      </button>
                    </div>
                  )
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {deciding ? (
        <DecideDialog
          r={deciding.r}
          approve={deciding.approve}
          onClose={() => setDeciding(null)}
          onDone={(msg) => {
            toast(msg);
            setDeciding(null);
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function DecideDialog({
  r,
  approve,
  onClose,
  onDone,
}: {
  r: RefundInfo;
  approve: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [note, setNote] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={approve ? `Approve ${r.refundNo}` : `Reject ${r.refundNo}`}
      action={approve ? "Approve and pay" : "Reject"}
      danger={!approve}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/refunds/${r.id}/decide`, {
            method: "POST",
            body: { approve, ...(note.trim() ? { note: note.trim() } : {}) },
          });
          onDone(approve ? "Refund approved and recorded as paid out" : "Refund rejected");
        })
      }
    >
      <p>
        {approve
          ? `Pay back ${formatMoney(r.amount, r.currency)} by ${METHOD_LABEL[r.method]?.toLowerCase()}. It is recorded in the books today.`
          : "Nothing is paid out. The request and your note are kept."}
      </p>
      <Field label="Note" optional>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function Expenses({ qs, branchName }: { qs: string; branchName: (id: string) => string }) {
  const { branches, can } = useSession();
  const toast = useToast();
  const q = useApi<{ data: ExpenseInfo[] }>(`/expenses?${qs}`);
  const [adding, setAdding] = useState(false);
  const [voiding, setVoiding] = useState<ExpenseInfo | null>(null);
  const writable = branches.filter((b) => b.isActive && can("expense.write", b.id));
  const rows = q.data?.data ?? [];
  return (
    <section className="card">
      <div className="card__head">
        <h2 className="card__title">Expenses</h2>
        <span className="spacer" />
        {writable.length ? (
          <button type="button" className="btn btn--secondary btn--sm" onClick={() => setAdding(true)}>
            <Icon name="plus" /> Record expense
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.loading && rows.length === 0 ? (
        <EmptyState icon="receipt" title="No expenses for these dates">
          Record rent, utilities, equipment and other costs here.
        </EmptyState>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Expenses">
            <thead>
              <tr>
                <th>Expense</th>
                <th className="hide-mobile">Branch</th>
                <th>Type</th>
                <th className="num">Amount</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody aria-busy={q.loading}>
              {rows.map((e) => (
                <tr key={e.id}>
                  <td>
                    {e.description}
                    <div className="cell-sub">
                      {e.expenseNo} · {formatDate(e.spentOn)}
                      {e.supplier ? ` · ${e.supplier}` : ""}
                    </div>
                  </td>
                  <td className="hide-mobile">{branchName(e.branchId)}</td>
                  <td>{e.accountName.replace(/^\d+ /, "")}</td>
                  <td className="num nowrap">
                    {formatMoney(e.amount, e.currency)}
                    {e.status === "void" ? (
                      <div>
                        <Badge>Void</Badge>
                      </div>
                    ) : null}
                  </td>
                  <td className="nowrap">
                    {e.status !== "void" && can("expense.write", e.branchId) ? (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setVoiding(e)}>
                        Void<span className="sr-only"> {e.expenseNo}</span>
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding ? (
        <ExpenseDialog
          branches={writable}
          onClose={() => setAdding(false)}
          onDone={() => {
            toast("Expense recorded");
            setAdding(false);
            q.reload();
          }}
        />
      ) : null}
      {voiding ? (
        <ReasonDialog
          title={`Void ${voiding.expenseNo}`}
          intro="The expense stays on record marked void, and its amount is reversed in the books."
          action="Void expense"
          danger
          onClose={() => setVoiding(null)}
          send={(reason) =>
            api(`/expenses/${voiding.id}/void`, {
              method: "POST",
              body: { reason },
              version: voiding.version,
            })
          }
          onDone={() => {
            setVoiding(null);
            toast("Expense voided");
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function ExpenseDialog({
  branches,
  onClose,
  onDone,
}: {
  branches: { id: string; name: string }[];
  onClose: () => void;
  onDone: () => void;
}) {
  const accounts = useApi<{ data: Account[] }>("/accounts");
  const types = (accounts.data?.data ?? []).filter((a) => a.type === "expense" && a.isActive);
  const [v, setV] = useState({
    branchId: branches[0]?.id ?? "",
    spentOn: todayIso(),
    accountId: "",
    amount: "",
    method: "cash" as PaymentMethod,
    supplier: "",
    description: "",
  });
  const f = useSubmit();
  const accountId = v.accountId || types[0]?.id || "";
  return (
    <FormDrawer
      title="Record expense"
      action="Record expense"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!AMOUNT.test(v.amount.trim()) || !/[1-9]/.test(v.amount))
          errs.amount = "Enter an amount such as 120.00.";
        if (!v.description.trim()) errs.description = "Say what it was for.";
        if (!accountId) errs.accountId = "Choose a type.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api("/expenses", {
            method: "POST",
            body: {
              branchId: v.branchId,
              spentOn: v.spentOn,
              accountId,
              amount: v.amount.trim(),
              method: v.method,
              description: v.description.trim(),
              ...(v.supplier.trim() ? { supplier: v.supplier.trim() } : {}),
            },
          });
          onDone();
        });
      }}
    >
      {branches.length > 1 ? (
        <Field label="Branch">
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
      ) : null}
      <Field label="What it was for" error={f.errors.description}>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={300}
            value={v.description}
            onChange={(e) => setV({ ...v, description: e.target.value })}
          />
        )}
      </Field>
      <Field label="Type" error={f.errors.accountId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={accountId}
            onChange={(e) => setV({ ...v, accountId: e.target.value })}
          >
            {types.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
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
        <Field label="Paid on" error={f.errors.spentOn}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="date"
              max={todayIso()}
              value={v.spentOn}
              onChange={(e) => setV({ ...v, spentOn: e.target.value })}
            />
          )}
        </Field>
      </div>
      <Field label="Paid by">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.method}
            onChange={(e) => setV({ ...v, method: e.target.value as PaymentMethod })}
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Supplier" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={120}
            value={v.supplier}
            onChange={(e) => setV({ ...v, supplier: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
