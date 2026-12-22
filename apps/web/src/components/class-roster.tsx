"use client";
import { Badge, ErrorState, Field, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { formatDate, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ClassInfo, Roster } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, ReasonDialog, useSubmit } from "./form-drawer";

type Dialog =
  | { kind: "leave"; member: Roster["members"][number] }
  | { kind: "place"; entry: Roster["waiting"][number] }
  | { kind: "remove"; entry: Roster["waiting"][number] };

/** Students in a class, places left and the waiting list (CLS-004, OD-037). */
export function ClassRoster({ cls }: { cls: ClassInfo }) {
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<Roster>(`/classes/${cls.id}/roster`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const canWrite = can("enrolment.write", cls.branchId);
  const canOpenStudent = can("student.read", cls.branchId);
  const r = q.data;
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
  };
  const today = todayIso();

  return (
    <section className="card" aria-labelledby="sec-roster">
      <div className="card__head">
        <h2 className="card__title" id="sec-roster">
          Students
        </h2>
        <span className="spacer" />
        {r ? (
          <span className="cell-sub">
            {r.placesTaken} of {r.capacity} places taken
          </span>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !r ? (
        <div className="card__body subtle">Loading…</div>
      ) : (
        <>
          {r.members.length === 0 ? (
            <div className="card__body subtle">
              No students yet. Add them from a student&apos;s profile (Programmes and classes).
            </div>
          ) : (
            <ul className="list" aria-label="Students in this class">
              {r.members.map((m) => (
                <li key={m.id}>
                  <div style={{ flex: 1 }}>
                    {canOpenStudent ? (
                      <Link href={`/students/${m.studentId}`}>{m.studentName}</Link>
                    ) : (
                      m.studentName
                    )}{" "}
                    {m.leftOn ? <Badge>Leaving {formatDate(m.leftOn)}</Badge> : null}
                    <div className="cell-sub">
                      {m.studentNo} · joined {formatDate(m.joinedOn)}
                    </div>
                  </div>
                  {canWrite && !m.leftOn ? (
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDialog({ kind: "leave", member: m })}
                    >
                      Remove<span className="sr-only"> {m.studentName}</span>
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {r.waiting.length ? (
            <>
              <h3 className="day-group__title">Waiting list</h3>
              <ol className="list" aria-label="Waiting list">
                {r.waiting.map((w) => (
                  <li key={w.id}>
                    <div style={{ flex: 1 }}>
                      {w.position}. {w.studentName}
                      <div className="cell-sub">
                        Waiting since {formatDate(w.since.slice(0, 10))}
                        {w.notes ? ` · ${w.notes}` : ""}
                      </div>
                    </div>
                    {canWrite ? (
                      <span className="nowrap">
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          disabled={r.placesLeft === 0}
                          title={r.placesLeft === 0 ? "No place is free" : undefined}
                          onClick={() => setDialog({ kind: "place", entry: w })}
                        >
                          Give place<span className="sr-only"> to {w.studentName}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setDialog({ kind: "remove", entry: w })}
                        >
                          Remove<span className="sr-only"> {w.studentName} from the waiting list</span>
                        </button>
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </>
      )}
      {dialog?.kind === "leave" ? (
        <LeaveDialog member={dialog.member} today={today} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "place" ? (
        <PlaceDialog entry={dialog.entry} today={today} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "remove" ? (
        <ReasonDialog
          title="Remove from waiting list"
          intro={`Take ${dialog.entry.studentName} off the waiting list for ${cls.name}.`}
          action="Remove"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/waitlist-entries/${dialog.entry.id}/remove`, { method: "POST", body: { reason } })
          }
          onDone={() => done("Removed from the waiting list")}
        />
      ) : null}
    </section>
  );
}

function LeaveDialog({
  member,
  today,
  onClose,
  onDone,
}: {
  member: Roster["members"][number];
  today: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [leftOn, setLeftOn] = useState(today);
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Remove ${member.studentName} from the class`}
      action="Remove from class"
      danger
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!leftOn) errs.leftOn = "Enter the last date.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/class-members/${member.id}/leave`, {
            method: "POST",
            body: { leftOn, reason: reason.trim() },
            version: member.version,
          });
          onDone(`${member.studentName} removed from the class`);
        });
      }}
    >
      <p>
        Their place frees up now. Their attendance history is kept, and they stay enrolled in the programme.
      </p>
      <Field label="Last date in the class" error={f.errors.leftOn}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={leftOn}
            onChange={(e) => setLeftOn(e.target.value)}
          />
        )}
      </Field>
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

function PlaceDialog({
  entry,
  today,
  onClose,
  onDone,
}: {
  entry: Roster["waiting"][number];
  today: string;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [joinedOn, setJoinedOn] = useState(today);
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Give ${entry.studentName} a place`}
      action="Give place"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/waitlist-entries/${entry.id}/place`, { method: "POST", body: { joinedOn } });
          onDone(`${entry.studentName} added to the class`);
        })
      }
    >
      <Field label="Joins on" error={f.errors.joinedOn}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={joinedOn}
            onChange={(e) => setJoinedOn(e.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
