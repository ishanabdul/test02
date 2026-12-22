"use client";
import { Alert, Badge, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, formatMoney, LINK_STATUS, MESSAGE_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { MessageEntry, PaymentLink } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";

/** Shown wherever a test adapter stands in for a real provider (never presented as working). */
export function TestModeNote({ what }: { what: "messages" | "payments" }) {
  return (
    <Alert tone="warning" title="Test mode">
      {what === "messages"
        ? "Messages are written to the message log only. Nothing is sent to anyone until WhatsApp and email providers are connected."
        : "Online payments use a test gateway. No card is charged and no money moves until a real payment provider is connected."}
    </Alert>
  );
}

/** Results of a send, one line per guardian. */
export function MessageResults({ rows }: { rows: MessageEntry[] }) {
  return (
    <ul className="list" aria-label="Message results">
      {rows.map((m) => (
        <li key={m.id}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <strong>{m.recipient ?? "No contact"}</strong>
            <div className="cell-sub">
              {m.skipReason ?? `${m.channel === "whatsapp" ? "WhatsApp" : "Email"}: ${m.body}`}
            </div>
          </div>
          <Badge tone={MESSAGE_STATUS[m.status]?.tone}>{MESSAGE_STATUS[m.status]?.label}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** Send a fee reminder or a membership-ending note to a student's guardians. */
export function MessageGuardiansDialog({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const [template, setTemplate] = useState<"fee_reminder" | "membership_ending">("fee_reminder");
  const [rows, setRows] = useState<MessageEntry[] | null>(null);
  const f = useSubmit();
  return (
    <FormDrawer
      title="Message guardians"
      action={rows ? "Done" : "Send"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (rows) return onClose();
        void f.run(async () => {
          const r = await api<{ data: MessageEntry[] }>(`/students/${studentId}/messages`, {
            method: "POST",
            body: { template },
          });
          setRows(r.data.data);
        });
      }}
    >
      <TestModeNote what="messages" />
      {rows ? (
        <MessageResults rows={rows} />
      ) : (
        <>
          <Field label="Message">
            {(p) => (
              <select
                {...p}
                className="select"
                value={template}
                onChange={(e) => setTemplate(e.target.value as typeof template)}
              >
                <option value="fee_reminder">Fee reminder (what is still owed)</option>
                <option value="membership_ending">Membership ending</option>
              </select>
            )}
          </Field>
          <p className="subtle">
            Fee reminders go to the billing guardian, other messages to the main guardian. WhatsApp is used
            only when the guardian agreed to it; otherwise email if there is an address.
          </p>
        </>
      )}
    </FormDrawer>
  );
}

/** "Tell guardians" on a cancelled session (once). */
export function NotifyCancellation({ sessionId }: { sessionId: string }) {
  const toast = useToast();
  const [rows, setRows] = useState<MessageEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  return (
    <section className="card" aria-labelledby="sec-tell">
      <div className="card__head">
        <h2 className="card__title" id="sec-tell">
          Tell guardians
        </h2>
        <span className="spacer" />
        {rows ? null : (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFailure(null);
              try {
                const r = await api<{ data: MessageEntry[] }>(`/sessions/${sessionId}/notify-cancellation`, {
                  method: "POST",
                });
                setRows(r.data.data);
                toast("Guardians told (test mode)");
              } catch (e) {
                setFailure(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="mail" /> Tell guardians
          </button>
        )}
      </div>
      <div className="card__body stack">
        <TestModeNote what="messages" />
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        {rows ? (
          rows.length ? (
            <MessageResults rows={rows} />
          ) : (
            <p className="subtle">No students were in this class on that day.</p>
          )
        ) : null}
      </div>
    </section>
  );
}

/** Online payment links on an invoice (PGW). */
export function PaymentLinks({
  invoiceId,
  branchId,
  open,
}: {
  invoiceId: string;
  branchId: string;
  open: boolean;
}) {
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<{ enabled: boolean; testMode: boolean; data: PaymentLink[] }>(
    `/invoices/${invoiceId}/payment-links`,
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  if (!q.data?.enabled && !q.data?.data.length) return null;
  const pending = q.data.data.find((l) => l.status === "pending");
  return (
    <section className="card no-print" aria-labelledby="sec-links">
      <div className="card__head">
        <h2 className="card__title" id="sec-links">
          Pay online
        </h2>
        <span className="spacer" />
        {open && !pending && can("payment.write", branchId) ? (
          <button
            type="button"
            className="btn btn--secondary btn--sm"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFailure(null);
              try {
                await api(`/invoices/${invoiceId}/payment-links`, { method: "POST" });
                toast("Payment link created");
                q.reload();
              } catch (e) {
                setFailure(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Icon name="credit-card" /> Create payment link
          </button>
        ) : null}
      </div>
      <div className="card__body stack">
        {q.data.testMode ? <TestModeNote what="payments" /> : null}
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        {q.data.data.length === 0 ? (
          <p className="subtle">No payment link yet.</p>
        ) : (
          <ul className="list" aria-label="Payment links">
            {q.data.data.map((l) => (
              <li key={l.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <strong className="num">{formatMoney(l.amount, l.currency)}</strong>
                  <div className="cell-sub">
                    Created {formatDateTime(l.createdAt)}
                    {l.failureReason ? ` · ${l.failureReason}` : ""}
                  </div>
                </div>
                <Badge tone={LINK_STATUS[l.status]?.tone}>{LINK_STATUS[l.status]?.label}</Badge>
                {l.status === "pending" && l.checkoutPath ? (
                  <Link className="btn btn--ghost btn--sm" href={l.checkoutPath}>
                    Open test checkout
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
