"use client";
import { Alert, Badge, ErrorState, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ReasonDialog } from "@/components/form-drawer";
import { PaymentLinks } from "@/components/integrations";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatMoney, INVOICE_STATE, METHOD_LABEL } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { InvoiceDetail, StudentAccount } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** One invoice, laid out to print (a tax invoice when the academy is VAT-registered). FIN-005, FIN-016. */
export default function InvoicePage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<InvoiceDetail>(`/invoices/${id}`);
  const inv = q.data;
  const account = useApi<StudentAccount>(
    inv && inv.state !== "paid" && inv.status !== "void" && can("payment.write", inv.branchId)
      ? `/students/${inv.studentId}/account`
      : null,
  );
  const [voiding, setVoiding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!inv) return <div className="page subtle">Loading…</div>;
  const credit = account.data?.totals.find((t) => t.currency === inv.currency)?.credit;
  const hasCredit = credit !== undefined && !/^0(\.0+)?$/.test(credit);
  const state = INVOICE_STATE[inv.state]!;
  const showDiscount = !/^0(\.0+)?$/.test(inv.discountTotal);

  return (
    <div className="page">
      <div className="page-head no-print">
        <div className="page-head__text">
          <p className="overview__date">
            <Link href={`/students/${inv.studentId}`}>{inv.studentName}</Link>
          </p>
          <h1 className="page-title">
            {inv.isTaxInvoice ? "Tax invoice" : "Invoice"} {inv.number}{" "}
            <Badge tone={state.tone}>{state.label}</Badge>
          </h1>
        </div>
        <div className="page-actions">
          {hasCredit ? (
            <button
              type="button"
              className="btn btn--secondary"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setFailure(null);
                try {
                  await api(`/invoices/${inv.id}/apply-credit`, { method: "POST" });
                  toast("Credit used on this invoice");
                  q.reload();
                  account.reload();
                } catch (e) {
                  setFailure(errorMessage(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Use credit ({formatMoney(credit!, inv.currency)})
            </button>
          ) : null}
          {inv.status !== "void" && inv.payments.length === 0 && can("invoice.write", inv.branchId) ? (
            <button type="button" className="btn btn--ghost" onClick={() => setVoiding(true)}>
              Void
            </button>
          ) : null}
          <button type="button" className="btn btn--primary" onClick={() => window.print()}>
            <Icon name="printer" /> Print
          </button>
        </div>
      </div>

      {failure ? <Alert tone="danger">{failure}</Alert> : null}
      {inv.status === "void" ? (
        <Alert tone="warning" title="This invoice is void">
          {inv.voidReason}
        </Alert>
      ) : null}

      <section className="card invoice" aria-label="Invoice">
        <div className="card__body stack">
          <div className="invoice__head">
            <div>
              <strong className="invoice__brand">Red Belt Academy</strong>
              <div className="cell-sub">{inv.branchName}</div>
              {inv.isTaxInvoice && inv.taxRegistrationNo ? (
                <div className="cell-sub">TRN {inv.taxRegistrationNo}</div>
              ) : null}
            </div>
            <dl className="invoice__meta">
              <dt>{inv.isTaxInvoice ? "Tax invoice" : "Invoice"}</dt>
              <dd>{inv.number}</dd>
              <dt>Date</dt>
              <dd>{formatDate(inv.issueDate)}</dd>
              <dt>Due</dt>
              <dd>{formatDate(inv.dueDate)}</dd>
              <dt>Bill to</dt>
              <dd>
                {inv.studentName} ({inv.studentNo})
              </dd>
            </dl>
          </div>

          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th className="num">Price</th>
                  {showDiscount ? <th className="num">Discount</th> : null}
                  {inv.isTaxInvoice ? <th className="num">VAT</th> : null}
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {inv.lines.map((l) => (
                  <tr key={l.position}>
                    <td>{l.description}</td>
                    <td className="num">{l.quantity}</td>
                    <td className="num nowrap">{formatMoney(l.unitPrice, inv.currency)}</td>
                    {showDiscount ? (
                      <td className="num nowrap">{formatMoney(l.discount, inv.currency)}</td>
                    ) : null}
                    {inv.isTaxInvoice ? (
                      <td className="num nowrap">
                        {formatMoney(l.taxAmount, inv.currency)}
                        <div className="cell-sub">{Number(l.taxRate)}%</div>
                      </td>
                    ) : null}
                    <td className="num nowrap">{formatMoney(l.total, inv.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="invoice__totals">
            {inv.isTaxInvoice ? (
              <>
                <dt>Amount before VAT</dt>
                <dd>{formatMoney(inv.subtotal, inv.currency)}</dd>
                <dt>VAT</dt>
                <dd>{formatMoney(inv.taxTotal, inv.currency)}</dd>
              </>
            ) : null}
            <dt>Total</dt>
            <dd>
              <strong>{formatMoney(inv.total, inv.currency)}</strong>
            </dd>
            <dt>Paid</dt>
            <dd>{formatMoney(inv.paid, inv.currency)}</dd>
            <dt>Still owed</dt>
            <dd>
              <strong>{formatMoney(inv.balance, inv.currency)}</strong>
            </dd>
          </dl>
          {showDiscount && inv.discountReason ? (
            <p className="cell-sub">Discount: {inv.discountReason}</p>
          ) : null}
          {inv.note ? <p className="cell-sub">{inv.note}</p> : null}

          {inv.payments.length ? (
            <div>
              <h2 className="day-group__title">Payments</h2>
              <ul className="list" aria-label="Payments on this invoice">
                {inv.payments.map((p, i) => (
                  <li key={`${p.paymentId}-${i}`}>
                    <span style={{ flex: 1 }}>
                      {formatDate(p.on)} · {p.receiptNo} · {METHOD_LABEL[p.method]}
                    </span>
                    <span className="num">{formatMoney(p.amount, inv.currency)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </section>

      {inv.status !== "void" ? (
        <PaymentLinks invoiceId={inv.id} branchId={inv.branchId} open={inv.state !== "paid"} />
      ) : null}

      {voiding ? (
        <ReasonDialog
          title={`Void ${inv.number}`}
          intro="The invoice stays on record marked void, and its amounts are reversed in the books."
          action="Void invoice"
          danger
          onClose={() => setVoiding(false)}
          send={(reason) =>
            api(`/invoices/${inv.id}/void`, { method: "POST", body: { reason }, version: inv.version })
          }
          onDone={() => {
            setVoiding(false);
            toast("Invoice voided");
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}
