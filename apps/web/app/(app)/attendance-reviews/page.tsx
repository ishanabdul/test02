"use client";
import { Badge, EmptyState, ErrorState, Field, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatDateTime, formatDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useApi } from "@/lib/use-api";

interface Review {
  id: string;
  branchId: string;
  sessionId: string;
  className: string;
  date: string;
  studentId: string;
  studentName: string;
  studentNo: string;
  proposedStatus: string;
  currentStatus: string | null;
  currentVersion: number | null;
  reasonCode: string | null;
  recordedBy: string | null;
  recordedAtDevice: string;
  receivedAt: string;
  resolution: "applied" | "dismissed" | null;
  resolutionReason: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
}

const LABEL: Record<string, string> = {
  present: "Present",
  late: "Late",
  absent: "Absent",
  excused: "Excused",
};
const WHY: Record<string, string> = {
  CHANGED_ELSEWHERE: "Someone changed this mark after the device last saw it",
  CORRECTION_REQUIRED: "It changes a mark after the session day",
  REGISTER_CLOSED: "A coach's mark arrived after the session day",
};

/** Marks from offline devices held for a decision (ATT-007, OD-042). */
export default function AttendanceReviewsPage() {
  const { branchName, branches } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<"open" | "resolved">("open");
  const q = useApi<{ data: Review[] }>(`/attendance/sync-reviews?status=${status}`);
  const [deciding, setDeciding] = useState<{ item: Review; action: "apply" | "dismiss" } | null>(null);
  const rows = q.data?.data ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Attendance to review</h1>
          <p className="page-desc">
            Marks sent from devices that were offline, held because applying them would overwrite someone
            else&apos;s change or change a register after its day. Nothing here has changed a register yet.
          </p>
        </div>
      </div>
      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Status">
            {(["open", "resolved"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === "open" ? "Waiting" : "Decided"}
              </button>
            ))}
          </div>
        </div>
        {q.error ? (
          <ErrorState message={q.error} onRetry={q.reload} />
        ) : !q.loading && rows.length === 0 ? (
          <EmptyState
            icon="check-check"
            title={status === "open" ? "Nothing waiting" : "Nothing decided yet"}
          >
            {status === "open" ? "Marks from offline devices that need a decision will appear here." : null}
          </EmptyState>
        ) : (
          <ul
            className="list"
            aria-label={status === "open" ? "Waiting for a decision" : "Decided"}
            aria-busy={q.loading}
          >
            {rows.map((r) => (
              <li key={r.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 220 }}>
                  <Link href={`/sessions/${r.sessionId}`}>
                    {r.className}, {formatDay(r.date)}
                  </Link>
                  {branches.length > 1 ? <span className="cell-sub"> · {branchName(r.branchId)}</span> : null}
                  <div>
                    <strong>{r.studentName}</strong> <span className="cell-sub">{r.studentNo}</span>
                  </div>
                  <div className="cell-sub">
                    Device says <strong>{LABEL[r.proposedStatus] ?? r.proposedStatus}</strong>; register says{" "}
                    <strong>
                      {r.currentStatus ? (LABEL[r.currentStatus] ?? r.currentStatus) : "nothing"}
                    </strong>
                    . {r.reasonCode ? (WHY[r.reasonCode] ?? r.reasonCode) : ""}.
                  </div>
                  <div className="cell-sub">
                    Marked by {r.recordedBy ?? "unknown"} at {formatDateTime(r.recordedAtDevice)} (device
                    clock), received {formatDateTime(r.receivedAt)}
                  </div>
                  {r.resolution ? (
                    <div className="cell-sub">
                      <Badge tone={r.resolution === "applied" ? "success" : undefined}>
                        {r.resolution === "applied" ? "Applied" : "Dismissed"}
                      </Badge>{" "}
                      by {r.resolvedBy ?? "unknown"}: {r.resolutionReason}
                    </div>
                  ) : null}
                </div>
                {status === "open" ? (
                  <span className="nowrap">
                    <button
                      type="button"
                      className="btn btn--secondary btn--sm"
                      onClick={() => setDeciding({ item: r, action: "apply" })}
                    >
                      Apply<span className="sr-only"> for {r.studentName}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDeciding({ item: r, action: "dismiss" })}
                    >
                      Dismiss<span className="sr-only"> for {r.studentName}</span>
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      {deciding ? (
        <DecideDialog
          item={deciding.item}
          action={deciding.action}
          onClose={() => setDeciding(null)}
          onDone={(msg) => {
            toast(msg);
            setDeciding(null);
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function DecideDialog({
  item,
  action,
  onClose,
  onDone,
}: {
  item: Review;
  action: "apply" | "dismiss";
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={
        action === "apply" ? `Apply mark for ${item.studentName}` : `Dismiss mark for ${item.studentName}`
      }
      action={action === "apply" ? "Apply as correction" : "Dismiss"}
      danger={action === "dismiss"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (reason.trim().length < 3)
          return f.setErrors({ reason: "Give a reason of at least 3 characters." });
        void f.run(async () => {
          await api(`/attendance/sync-reviews/${item.id}/resolve`, {
            method: "POST",
            body: { action, reason: reason.trim(), currentVersion: item.currentVersion },
          });
          onDone(action === "apply" ? "Mark applied" : "Mark dismissed");
        });
      }}
    >
      <p>
        {action === "apply"
          ? `The register will show ${LABEL[item.proposedStatus] ?? item.proposedStatus}. The change and your reason are kept in its history.`
          : "The register stays as it is. The device's mark and your reason are kept here."}
      </p>
      <Field label="Reason" error={f.errors.reason}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
