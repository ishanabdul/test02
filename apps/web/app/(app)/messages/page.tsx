"use client";
import { Badge, EmptyState, ErrorState } from "@redbelt/ui";
import Link from "next/link";
import { TestModeNote } from "@/components/integrations";
import { formatDateTime, MESSAGE_STATUS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { MessageEntry } from "@/lib/types";
import { useApi } from "@/lib/use-api";

/** Every message to guardians, including the ones not sent (NTF-003). */
export default function MessagesPage() {
  const { branchName } = useSession();
  const q = useApi<{ testMode: boolean; data: MessageEntry[] }>("/messages");
  const rows = q.data?.data ?? [];
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Messages</h1>
          <p className="page-desc">
            Fee reminders, membership notes and class cancellations sent to guardians, newest first. Send them
            from a student&apos;s account or a cancelled class session.
          </p>
        </div>
      </div>
      {q.data?.testMode ? <TestModeNote what="messages" /> : null}
      <section className="card">
        {q.error ? (
          <ErrorState message={q.error} onRetry={q.reload} />
        ) : rows.length === 0 && !q.loading ? (
          <EmptyState icon="mail" title="No messages yet">
            Messages appear here as soon as one is sent or skipped.
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Messages">
              <thead>
                <tr>
                  <th>When</th>
                  <th>About</th>
                  <th>To</th>
                  <th>Message</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr key={m.id}>
                    <td className="nowrap">{formatDateTime(m.createdAt)}</td>
                    <td>
                      {m.studentId ? <Link href={`/students/${m.studentId}`}>{m.studentName}</Link> : "—"}
                      <div className="cell-sub">{branchName(m.branchId)}</div>
                    </td>
                    <td>
                      {m.recipient ?? "No contact"}
                      <div className="cell-sub">{m.channel === "whatsapp" ? "WhatsApp" : "Email"}</div>
                    </td>
                    <td>
                      {m.templateLabel}
                      <div className="cell-sub">{m.skipReason ?? m.body}</div>
                    </td>
                    <td>
                      <Badge tone={MESSAGE_STATUS[m.status]?.tone}>{MESSAGE_STATUS[m.status]?.label}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
