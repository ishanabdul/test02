"use client";
import { Alert, Badge, ErrorState, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatMoney, LINK_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { PaymentLink } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/**
 * TEST checkout. Stands in for a payment provider's page until one is chosen (OD-021). Staff play the
 * payer: the result still travels through the same signed-webhook path a real provider would use.
 */
export default function SandboxCheckoutPage() {
  const { id } = useParams<{ id: string }>();
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<PaymentLink>(`/payment-links/${id}`);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  const l = q.data;
  if (!l) return <div className="page subtle">Loading…</div>;
  const simulate = async (outcome: "succeeded" | "failed") => {
    setBusy(true);
    setFailure(null);
    try {
      await api(`/payment-links/${l.id}/simulate`, { method: "POST", body: { outcome } });
      toast(outcome === "succeeded" ? "Test payment received" : "Test payment declined");
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Test checkout</h1>
          <p className="page-desc">
            For invoice <Link href={`/invoices/${l.invoiceId}`}>{l.invoiceNumber}</Link>
          </p>
        </div>
      </div>
      <Alert tone="warning" title="This is not a real payment page">
        No card is charged. Use the buttons to act out what the customer does, so you can see how a paid or
        declined online payment shows up in the accounts.
      </Alert>
      <section className="card" aria-label="Payment">
        <div className="card__body stack">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong className="num" style={{ fontSize: "1.5rem" }}>
              {formatMoney(l.amount, l.currency)}
            </strong>
            <Badge tone={LINK_STATUS[l.status]?.tone}>{LINK_STATUS[l.status]?.label}</Badge>
          </div>
          {l.failureReason ? <p className="subtle">{l.failureReason}</p> : null}
          {failure ? <Alert tone="danger">{failure}</Alert> : null}
          {l.status === "pending" && can("payment.write", l.branchId) ? (
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn--primary"
                disabled={busy}
                onClick={() => void simulate("succeeded")}
              >
                Simulate a successful payment
              </button>
              <button
                type="button"
                className="btn btn--secondary"
                disabled={busy}
                onClick={() => void simulate("failed")}
              >
                Simulate a declined card
              </button>
            </div>
          ) : null}
          {l.status === "succeeded" ? (
            <p>The payment is recorded on the invoice and in the books, as a card payment.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
