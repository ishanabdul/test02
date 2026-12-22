"use client";
import { Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useState } from "react";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Activity, RankAward } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, ReasonDialog, useSubmit } from "./form-drawer";

/** Rank (belt) section of the student profile: current rank per activity and the full history. */
export function StudentRanks({
  studentId,
  branchId,
  studentActive,
}: {
  studentId: string;
  branchId: string;
  studentActive: boolean;
}) {
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<{ current: RankAward[]; history: RankAward[] }>(`/students/${studentId}/ranks`);
  const [dialog, setDialog] = useState<{ kind: "award" } | { kind: "void"; rank: RankAward } | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const canAward = can("rank.award", branchId);
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
  };

  return (
    <section className="card" aria-labelledby="sec-ranks">
      <div className="card__head">
        <h2 className="card__title" id="sec-ranks">
          Ranks
        </h2>
        <span className="spacer" />
        {canAward && studentActive ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "award" })}
          >
            <Icon name="plus" /> Record rank
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.data ? (
        <div className="card__body subtle">Loading…</div>
      ) : q.data.history.length === 0 ? (
        <div className="card__body subtle">No ranks recorded yet.</div>
      ) : (
        <>
          <ul className="list" aria-label="Current ranks">
            {q.data.current.map((r) => (
              <li key={r.id}>
                <div style={{ flex: 1 }}>
                  <strong>{r.levelName}</strong> <span className="cell-sub">· {r.activityName}</span>
                  <div className="cell-sub">Since {formatDate(r.awardedOn)}</div>
                </div>
              </li>
            ))}
          </ul>
          <div className="card__foot">
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              aria-expanded={showHistory}
              onClick={() => setShowHistory((s) => !s)}
            >
              {showHistory ? "Hide" : "Show"} rank history ({q.data.history.length})
            </button>
          </div>
          {showHistory ? (
            <ol className="list" aria-label="Rank history, newest first">
              {q.data.history.map((r) => (
                <li key={r.id}>
                  <div style={{ flex: 1 }}>
                    <span style={r.voidedAt ? { textDecoration: "line-through" } : undefined}>
                      {r.levelName} · {r.activityName}
                    </span>{" "}
                    {r.voidedAt ? <Badge>Voided</Badge> : null}
                    <div className="cell-sub">
                      {formatDate(r.awardedOn)}
                      {r.notes ? ` · ${r.notes}` : ""}
                      {r.voidReason ? ` · Voided: ${r.voidReason}` : ""}
                    </div>
                  </div>
                  {!r.voidedAt && can("rank.award", r.branchId) ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDialog({ kind: "void", rank: r })}
                    >
                      Void<span className="sr-only"> {r.levelName}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </>
      )}
      {dialog?.kind === "award" ? (
        <AwardDialog studentId={studentId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "void" ? (
        <ReasonDialog
          title="Void rank award"
          intro={`Void ${dialog.rank.levelName} (${dialog.rank.activityName}, ${formatDate(dialog.rank.awardedOn)}). Use this only for a record made in error: it stays in the history, marked as voided.`}
          action="Void award"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/student-ranks/${dialog.rank.id}/void`, { method: "POST", body: { reason } })
          }
          onDone={() => done("Rank award voided")}
        />
      ) : null}
    </section>
  );
}

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function AwardDialog({
  studentId,
  onClose,
  onDone,
}: {
  studentId: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const acts = useApi<{ data: Activity[] }>("/activities");
  const [v, setV] = useState({ activityId: "", levelId: "", awardedOn: today(), notes: "" });
  const f = useSubmit();
  const activity = acts.data?.data.find((a) => a.id === v.activityId);
  return (
    <FormDrawer
      title="Record rank"
      action="Record rank"
      busy={f.busy}
      failure={f.failure ?? acts.error}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!v.activityId) errs.activityId = "Choose an activity.";
        if (!v.levelId) errs.levelId = "Choose the level awarded.";
        if (!v.awardedOn) errs.awardedOn = "Enter the date it was awarded.";
        else if (v.awardedOn > today()) errs.awardedOn = "The date cannot be in the future.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/students/${studentId}/ranks`, {
            method: "POST",
            body: {
              activityId: v.activityId,
              levelId: v.levelId,
              awardedOn: v.awardedOn,
              notes: v.notes.trim() || null,
            },
          });
          onDone(`${activity?.levels.find((l) => l.id === v.levelId)?.name ?? "Rank"} recorded`);
        });
      }}
    >
      <Field label="Activity" error={f.errors.activityId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.activityId}
            onChange={(e) => setV({ ...v, activityId: e.target.value, levelId: "" })}
          >
            <option value="">Choose…</option>
            {(acts.data?.data ?? [])
              .filter((a) => a.levels.length)
              .map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label="Level awarded" error={f.errors.levelId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.levelId}
            disabled={!activity}
            onChange={(e) => setV({ ...v, levelId: e.target.value })}
          >
            <option value="">Choose…</option>
            {(activity?.levels ?? []).map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Awarded on" error={f.errors.awardedOn}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={v.awardedOn}
            max={today()}
            onChange={(e) => setV({ ...v, awardedOn: e.target.value })}
          />
        )}
      </Field>
      <Field label="Notes" optional error={f.errors.notes}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={2}
            value={v.notes}
            onChange={(e) => setV({ ...v, notes: e.target.value })}
            maxLength={500}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
