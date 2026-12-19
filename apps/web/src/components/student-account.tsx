"use client";
import { Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import {
  formatDate,
  formatMoney,
  INVOICE_STATE,
  METHOD_LABEL,
  newIdempotencyKey,
  todayIso,
} from "@/lib/format";
import { useSession } from "@/lib/session";
import type {
  FinanceSettings,
  InventoryItem,
  MembershipInfo,
  PaymentInfo,
  PaymentMethod,
  StockRow,
  StudentAccount as Account,
} from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";
import { MessageGuardiansDialog } from "./integrations";

const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;
const METHODS: PaymentMethod[] = ["cash", "card", "bank_transfer", "cheque"];

type Dialog =
  | { kind: "pay" }
  | { kind: "items" }
  | { kind: "sale" }
  | { kind: "message" }
  | { kind: "membership"; m: MembershipInfo }
  | { kind: "refund"; p: PaymentInfo };

/** The student's account on the profile: what they owe, invoices, payments and refunds (FIN-005..008). */
export function StudentAccount({ studentId, branchId }: { studentId: string; branchId: string }) {
  const { can } = useSession();
  const toast = useToast();
  const readable = can("finance.read", branchId);
  const q = useApi<Account>(readable ? `/students/${studentId}/account` : null);
  const members = useApi<{ data: MembershipInfo[] }>(
    readable && can("enrolment.read", branchId) ? `/students/${studentId}/memberships` : null,
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const invoiced = useMemo(
    () => new Set((q.data?.invoices ?? []).filter((i) => i.status !== "void").map((i) => i.membershipId)),
    [q.data],
  );
  if (!readable) return null;
  const notInvoiced = (members.data?.data ?? []).filter(
    (m) => m.status !== "cancelled" && !invoiced.has(m.id),
  );
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
  };
  const a = q.data;

  return (
    <section className="card" aria-labelledby="sec-account">
      <div className="card__head" style={{ flexWrap: "wrap", rowGap: 8 }}>
        <h2 className="card__title" id="sec-account">
          Account
        </h2>
        <span className="spacer" />
        {can("invoice.write", branchId) ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "items" })}
          >
            <Icon name="file-text" /> New invoice
          </button>
        ) : null}
        {can("invoice.write", branchId) && can("inventory.write", branchId) ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "sale" })}
          >
            <Icon name="package" /> Sell from stock
          </button>
        ) : null}
        {can("message.send", branchId) ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "message" })}
          >
            <Icon name="mail" /> Message guardians
          </button>
        ) : null}
        {can("payment.write", branchId) ? (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            onClick={() => setDialog({ kind: "pay" })}
          >
            <Icon name="banknote" /> Record payment
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !a ? (
        <div className="card__body subtle">Loading…</div>
      ) : (
        <>
          <div className="card__body" style={{ paddingBlockEnd: 0 }}>
            <div className="row" style={{ flexWrap: "wrap", gap: 24 }} aria-label="Balance">
              {(a.totals.length ? a.totals : [{ currency: "", owed: "0", credit: "0" }]).map((t) => (
                <div key={t.currency || "none"} className="row" style={{ gap: 24 }}>
                  <div>
                    <div className="cell-sub">Owes</div>
                    <strong className="num">
                      {t.currency ? formatMoney(t.owed, t.currency) : "Nothing"}
                    </strong>
                  </div>
                  {t.currency && t.credit !== "0.00" && !/^0(\.0+)?$/.test(t.credit) ? (
                    <div>
                      <div className="cell-sub">Credit</div>
                      <strong className="num">{formatMoney(t.credit, t.currency)}</strong>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          {notInvoiced.length && can("invoice.write", branchId) ? (
            <div className="card__body" style={{ paddingBlockEnd: 0 }}>
              <h3 className="day-group__title">Memberships not invoiced yet</h3>
              <ul className="list" aria-label="Memberships not invoiced">
                {notInvoiced.map((m) => (
                  <li key={m.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{m.planName}</strong>
                      <div className="cell-sub">
                        {formatDate(m.startDate)} to {formatDate(m.endDate)} ·{" "}
                        {formatMoney(m.price, m.currency)}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setDialog({ kind: "membership", m })}
                    >
                      Create invoice<span className="sr-only"> for {m.planName}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Invoices">
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th className="hide-mobile">Due</th>
                  <th className="num">Total</th>
                  <th className="num">Still owed</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {a.invoices.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="subtle">
                      No invoices yet.
                    </td>
                  </tr>
                ) : (
                  a.invoices.map((i) => (
                    <tr key={i.id}>
                      <td>
                        <Link href={`/invoices/${i.id}`}>{i.number}</Link>
                        <div className="cell-sub">{formatDate(i.issueDate)}</div>
                      </td>
                      <td className="hide-mobile nowrap">{formatDate(i.dueDate)}</td>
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

          {a.payments.length ? (
            <div className="card__body">
              <h3 className="day-group__title">Payments</h3>
              <ul className="list" aria-label="Payments">
                {a.payments.map((p) => (
                  <li key={p.id} style={{ flexWrap: "wrap" }}>
                    <div style={{ flex: 1, minWidth: 200 }}>
                      <strong>{formatMoney(p.amount, p.currency)}</strong> · {METHOD_LABEL[p.method]}
                      <div className="cell-sub">
                        {p.receiptNo} · {formatDate(p.receivedOn)}
                        {p.allocations?.length
                          ? ` · paid ${p.allocations.map((x) => x.invoiceNumber).join(", ")}`
                          : ""}
                        {p.credit && !/^0(\.0+)?$/.test(p.credit)
                          ? ` · ${formatMoney(p.credit, p.currency)} credit left`
                          : ""}
                        {p.refunded && !/^0(\.0+)?$/.test(p.refunded)
                          ? ` · ${formatMoney(p.refunded, p.currency)} refunded`
                          : ""}
                      </div>
                    </div>
                    {can("refund.request", branchId) && p.refundable && !/^0(\.0+)?$/.test(p.refundable) ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDialog({ kind: "refund", p })}
                      >
                        <Icon name="undo-2" /> Refund<span className="sr-only"> {p.receiptNo}</span>
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {a.refunds.length ? (
            <div className="card__body" style={{ paddingBlockStart: 0 }}>
              <h3 className="day-group__title">Refunds</h3>
              <ul className="list" aria-label="Refunds">
                {a.refunds.map((r) => (
                  <li key={r.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{formatMoney(r.amount, r.currency)}</strong> · {METHOD_LABEL[r.method]}
                      <div className="cell-sub">
                        {r.refundNo} from {r.receiptNo} · {r.reason}
                      </div>
                    </div>
                    <Badge
                      tone={
                        r.status === "approved" ? "success" : r.status === "rejected" ? "danger" : "warning"
                      }
                    >
                      {r.status === "requested"
                        ? "Waiting for approval"
                        : r.status === "approved"
                          ? "Paid out"
                          : "Rejected"}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      )}

      {dialog?.kind === "pay" ? (
        <PaymentDialog studentId={studentId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "items" ? (
        <ItemsDialog studentId={studentId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "message" ? (
        <MessageGuardiansDialog studentId={studentId} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "sale" ? (
        <SaleDialog studentId={studentId} branchId={branchId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "membership" ? (
        <MembershipInvoiceDialog
          m={dialog.m}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            done(msg);
            members.reload();
          }}
        />
      ) : null}
      {dialog?.kind === "refund" ? (
        <RefundDialog p={dialog.p} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
    </section>
  );
}

function VatNote() {
  const s = useApi<FinanceSettings>("/finance/settings");
  if (!s.data?.vatRegistered) return null;
  return (
    <p className="cell-sub">
      VAT at {Number(s.data.vatRate)}% is {s.data.pricesIncludeVat ? "included in" : "added to"} these prices.
    </p>
  );
}

function PaymentDialog({
  studentId,
  onClose,
  onDone,
}: {
  studentId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    amount: "",
    method: "cash" as PaymentMethod,
    receivedOn: todayIso(),
    reference: "",
  });
  // One key per attempt: pressing Save again after a network error does not charge twice.
  const [key] = useState(newIdempotencyKey);
  const f = useSubmit();
  return (
    <FormDrawer
      title="Record payment"
      action="Record payment"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!AMOUNT.test(v.amount.trim()) || !/[1-9]/.test(v.amount))
          return f.setErrors({ amount: "Enter an amount such as 350.00." });
        void f.run(async () => {
          const r = await api<PaymentInfo>(`/students/${studentId}/payments`, {
            method: "POST",
            idempotencyKey: key,
            body: {
              amount: v.amount.trim(),
              method: v.method,
              receivedOn: v.receivedOn,
              ...(v.reference.trim() ? { reference: v.reference.trim() } : {}),
            },
          });
          onDone(`Payment recorded: receipt ${r.data.receiptNo}`);
        });
      }}
    >
      <p>The oldest unpaid invoices are paid first. Anything left over is kept as credit.</p>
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
      <Field label="Received on" error={f.errors.receivedOn}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="date"
            max={todayIso()}
            value={v.receivedOn}
            onChange={(e) => setV({ ...v, receivedOn: e.target.value })}
          />
        )}
      </Field>
      <Field label="Reference" optional help="Card slip, transfer or cheque number.">
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={100}
            value={v.reference}
            onChange={(e) => setV({ ...v, reference: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function MembershipInvoiceDialog({
  m,
  onClose,
  onDone,
}: {
  m: MembershipInfo;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [discount, setDiscount] = useState("");
  const [reason, setReason] = useState("");
  const f = useSubmit();
  const hasFee = !/^0(\.0+)?$/.test(m.registrationFee);
  return (
    <FormDrawer
      title={`Invoice ${m.planName}`}
      action="Create invoice"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const d = discount.trim();
        if (d && !AMOUNT.test(d))
          return f.setErrors({ discount: "Enter an amount such as 35.00, or leave empty." });
        if (d && /[1-9]/.test(d) && reason.trim().length < 3)
          return f.setErrors({ discountReason: "Give a reason for the discount." });
        void f.run(async () => {
          const r = await api<{ number: string }>(`/memberships/${m.id}/invoice`, {
            method: "POST",
            body: d && /[1-9]/.test(d) ? { discount: d, discountReason: reason.trim() } : {},
          });
          onDone(`Invoice ${r.data.number} created`);
        });
      }}
    >
      <p>
        {m.planName}, {formatDate(m.startDate)} to {formatDate(m.endDate)}: {formatMoney(m.price, m.currency)}
        {hasFee ? `, plus ${formatMoney(m.registrationFee, m.currency)} registration fee` : ""}.
      </p>
      <VatNote />
      <Field label="Discount" optional error={f.errors.discount}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="decimal"
            value={discount}
            onChange={(e) => setDiscount(e.target.value)}
          />
        )}
      </Field>
      {discount.trim() && /[1-9]/.test(discount) ? (
        <Field label="Reason for the discount" error={f.errors.discountReason}>
          {(p) => (
            <input
              {...p}
              className="input"
              maxLength={200}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          )}
        </Field>
      ) : null}
    </FormDrawer>
  );
}

function ItemsDialog({
  studentId,
  onClose,
  onDone,
}: {
  studentId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [lines, setLines] = useState([{ description: "", quantity: "1", unitPrice: "" }]);
  const f = useSubmit();
  const set = (i: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  return (
    <FormDrawer
      title="New invoice"
      action="Create invoice"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        lines.forEach((l, i) => {
          if (!l.description.trim()) errs[`lines.${i}.description`] = "Describe the item.";
          if (!AMOUNT.test(l.unitPrice.trim()))
            errs[`lines.${i}.unitPrice`] = "Enter a price such as 150.00.";
          const q = Number(l.quantity);
          if (!Number.isInteger(q) || q < 1) errs[`lines.${i}.quantity`] = "At least 1.";
        });
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          const r = await api<{ number: string }>(`/students/${studentId}/invoices`, {
            method: "POST",
            body: {
              lines: lines.map((l) => ({
                description: l.description.trim(),
                quantity: Number(l.quantity),
                unitPrice: l.unitPrice.trim(),
              })),
            },
          });
          onDone(`Invoice ${r.data.number} created`);
        });
      }}
    >
      <p>For anything other than a membership, for example a grading fee or a uniform.</p>
      <VatNote />
      {lines.map((l, i) => (
        <fieldset key={i} className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sr-only">Item {i + 1}</legend>
          <Field label={`Item ${i + 1}`} error={f.errors[`lines.${i}.description`]}>
            {(p) => (
              <input
                {...p}
                className="input"
                maxLength={200}
                value={l.description}
                onChange={(e) => set(i, { description: e.target.value })}
              />
            )}
          </Field>
          <div className="grid-2">
            <Field label="Quantity" error={f.errors[`lines.${i}.quantity`]}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="number"
                  min={1}
                  value={l.quantity}
                  onChange={(e) => set(i, { quantity: e.target.value })}
                />
              )}
            </Field>
            <Field label="Price each" error={f.errors[`lines.${i}.unitPrice`]}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  inputMode="decimal"
                  value={l.unitPrice}
                  onChange={(e) => set(i, { unitPrice: e.target.value })}
                />
              )}
            </Field>
          </div>
        </fieldset>
      ))}
      {lines.length < 10 ? (
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => setLines((ls) => [...ls, { description: "", quantity: "1", unitPrice: "" }])}
        >
          <Icon name="plus" /> Add another item
        </button>
      ) : null}
    </FormDrawer>
  );
}

function RefundDialog({
  p,
  onClose,
  onDone,
}: {
  p: PaymentInfo;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({ amount: p.refundable ?? "", method: p.method, reason: "" });
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Refund from ${p.receiptNo}`}
      action="Request refund"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!AMOUNT.test(v.amount.trim()) || !/[1-9]/.test(v.amount))
          errs.amount = "Enter an amount such as 100.00.";
        if (v.reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/payments/${p.id}/refunds`, {
            method: "POST",
            body: { amount: v.amount.trim(), method: v.method, reason: v.reason.trim() },
          });
          onDone("Refund requested. Someone else must approve it before it is paid out.");
        });
      }}
    >
      <p>
        Up to {formatMoney(p.refundable ?? "0", p.currency)} can be refunded. Another person approves the
        refund before any money is paid out.
      </p>
      <Field label="Amount" error={f.errors.amount}>
        {(x) => (
          <input
            {...x}
            className="input"
            inputMode="decimal"
            value={v.amount}
            onChange={(e) => setV({ ...v, amount: e.target.value })}
          />
        )}
      </Field>
      <Field label="Paid back by">
        {(x) => (
          <select
            {...x}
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
      <Field label="Reason" error={f.errors.reason}>
        {(x) => (
          <textarea
            {...x}
            className="textarea"
            rows={3}
            maxLength={500}
            value={v.reason}
            onChange={(e) => setV({ ...v, reason: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

/** Sell items from the home branch's stock: one invoice, stock taken out at average cost (INV-004). */
function SaleDialog({
  studentId,
  branchId,
  onClose,
  onDone,
}: {
  studentId: string;
  branchId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const stock = useApi<{ data: StockRow[] }>(`/inventory/stock?branchId=${branchId}`);
  const items = useApi<{ data: InventoryItem[] }>("/inventory/items");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const f = useSubmit();
  const available = (stock.data?.data ?? []).filter((r) => r.onHand > 0);
  const chosen = available.find((r) => r.itemId === itemId) ?? available[0];
  const price = (items.data?.data ?? []).find((i) => i.id === chosen?.itemId)?.salePrice ?? null;
  return (
    <FormDrawer
      title="Sell from stock"
      action="Sell and invoice"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!chosen) return f.setErrors({ itemId: "There is nothing in stock to sell." });
        const q = Number(quantity);
        if (!Number.isInteger(q) || q < 1) return f.setErrors({ quantity: "At least 1." });
        if (q > chosen.onHand) return f.setErrors({ quantity: `Only ${chosen.onHand} in stock.` });
        void f.run(async () => {
          await api(`/students/${studentId}/sales`, {
            method: "POST",
            body: { lines: [{ itemId: chosen.itemId, quantity: q }] },
          });
          onDone("Sold and invoiced");
        });
      }}
    >
      <Field label="Item" error={f.errors.itemId ?? f.errors["lines.0.itemId"]}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={chosen?.itemId ?? ""}
            onChange={(e) => setItemId(e.target.value)}
          >
            {available.map((r) => (
              <option key={r.itemId} value={r.itemId}>
                {r.name} ({r.onHand} in stock)
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Quantity" error={f.errors.quantity}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        )}
      </Field>
      <p className="subtle">
        {chosen && price
          ? `Charged at ${formatMoney(price, chosen.currency)} each, plus VAT if your settings add it.`
          : chosen
            ? "This item has no selling price yet. Ask whoever manages the catalogue to set one."
            : "Loading stock…"}
      </p>
      {f.errors["lines.0.unitPrice"] ? <p className="error">{f.errors["lines.0.unitPrice"]}</p> : null}
    </FormDrawer>
  );
}
