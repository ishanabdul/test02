"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ClashList, ClassForm, clashesOf, CoachPicker } from "@/components/class-form";
import { ClassRoster } from "@/components/class-roster";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { addDaysIso, formatDate, formatDay, todayIso, WEEKDAYS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ClassCoach, ClassInfo, ClassSchedule, ClassSessionInfo, Clash } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Dialog =
  | { kind: "edit" }
  | { kind: "close" }
  | { kind: "coaches" }
  | { kind: "slot" }
  | { kind: "end-slot"; schedule: ClassSchedule }
  | { kind: "one-off" }
  | { kind: "extend" }
  | { kind: "cancel"; session: ClassSessionInfo }
  | { kind: "move"; session: ClassSessionInfo };

const WINDOW_DAYS = 28;

export default function ClassPage() {
  const { id } = useParams<{ id: string }>();
  const { can, branchName } = useSession();
  const toast = useToast();
  const q = useApi<ClassInfo>(`/classes/${id}`);
  const today = todayIso();
  const sessions = useApi<{ data: ClassSessionInfo[] }>(
    `/sessions?classId=${id}&from=${today}&to=${addDaysIso(today, WINDOW_DAYS)}`,
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const c = q.data;

  if (q.error)
    return (
      <div className="page">
        <Crumbs />
        <section className="card">
          <ErrorState
            message={q.status === 404 ? "This class does not exist or is not in your scope." : q.error}
          />
        </section>
      </div>
    );
  if (!c)
    return (
      <div className="page">
        <Crumbs />
        <p className="subtle">Loading…</p>
      </div>
    );

  const canWrite = can("class.write", c.branchId);
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
    sessions.reload();
  };
  const current = c.schedules.filter((s) => s.validTo === null || s.validTo >= today);
  const ended = c.schedules.filter((s) => s.validTo !== null && s.validTo < today);
  const upcoming = sessions.data?.data ?? [];

  return (
    <div className="page">
      <Crumbs name={c.name} />
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">
            {c.name} {c.isActive ? <Badge tone="success">Open</Badge> : <Badge>Closed</Badge>}
          </h1>
          <p className="page-desc">
            {c.programmeName} · {branchName(c.branchId)} · {c.facilityName ?? "No facility set"} ·{" "}
            {c.capacity} places
          </p>
        </div>
        {canWrite ? (
          <div className="page-actions">
            {c.isActive ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setDialog({ kind: "close" })}
              >
                Close class
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={async () => {
                  try {
                    await api(`/classes/${c.id}/reopen`, { method: "POST", version: c.version });
                    done(`${c.name} reopened`);
                  } catch (e) {
                    toast(e instanceof Error ? e.message : "Could not reopen", "danger");
                  }
                }}
              >
                Reopen class
              </button>
            )}
            <button type="button" className="btn btn--primary" onClick={() => setDialog({ kind: "edit" })}>
              Edit class
            </button>
          </div>
        ) : null}
      </div>

      <div className="overview__grid">
        <div className="stack">
          <section className="card" aria-labelledby="sec-sessions">
            <div className="card__head">
              <h2 className="card__title" id="sec-sessions">
                Next {WINDOW_DAYS / 7} weeks
              </h2>
              <span className="spacer" />
              {canWrite && c.isActive ? (
                <>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setDialog({ kind: "one-off" })}
                  >
                    <Icon name="plus" /> One-off session
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setDialog({ kind: "extend" })}
                  >
                    Create more
                  </button>
                </>
              ) : null}
            </div>
            {sessions.error ? (
              <ErrorState message={sessions.error} onRetry={sessions.reload} />
            ) : !sessions.loading && upcoming.length === 0 ? (
              <EmptyState icon="calendar-days" title="No sessions coming up">
                {c.isActive ? "Add a weekly time to create sessions." : "This class is closed."}
              </EmptyState>
            ) : (
              <ul className="list" aria-label="Upcoming sessions">
                {upcoming.map((s) => {
                  const changeable =
                    canWrite && s.status === "scheduled" && new Date(s.startsAt) > new Date();
                  return (
                    <li key={s.id}>
                      <div style={{ flex: 1 }}>
                        <span
                          style={s.status === "cancelled" ? { textDecoration: "line-through" } : undefined}
                        >
                          {formatDay(s.date)} · {s.startTime}–{s.endTime}
                        </span>{" "}
                        {s.status === "cancelled" ? <Badge tone="danger">Cancelled</Badge> : null}
                        {s.rescheduledFromId ? <Badge tone="info">Moved</Badge> : null}
                        <div className="cell-sub">
                          {s.status === "cancelled"
                            ? s.cancelReason
                            : s.coaches.map((x) => x.fullName).join(", ") || "No coach"}
                          {s.status !== "cancelled" && s.facilityName ? ` · ${s.facilityName}` : ""}
                        </div>
                      </div>
                      {s.status !== "cancelled" && s.date <= today ? (
                        <Link className="btn btn--secondary btn--sm" href={`/sessions/${s.id}`}>
                          Register<span className="sr-only"> for {formatDay(s.date)}</span>
                        </Link>
                      ) : null}
                      {changeable ? (
                        <span className="nowrap">
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => setDialog({ kind: "move", session: s })}
                          >
                            Move<span className="sr-only"> session on {formatDay(s.date)}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => setDialog({ kind: "cancel", session: s })}
                          >
                            Cancel<span className="sr-only"> session on {formatDay(s.date)}</span>
                          </button>
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          <ClassRoster cls={c} />
        </div>

        <div className="stack">
          <section className="card" aria-labelledby="sec-times">
            <div className="card__head">
              <h2 className="card__title" id="sec-times">
                Weekly times
              </h2>
              <span className="spacer" />
              {canWrite && c.isActive ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setDialog({ kind: "slot" })}
                >
                  <Icon name="plus" /> Add
                </button>
              ) : null}
            </div>
            {current.length === 0 ? (
              <div className="card__body subtle">No weekly times.</div>
            ) : (
              <ul className="list">
                {current.map((s) => (
                  <li key={s.id}>
                    <div style={{ flex: 1 }}>
                      <strong>
                        {WEEKDAYS[s.weekday]} {s.startTime}–{s.endTime}
                      </strong>
                      <div className="cell-sub">
                        From {formatDate(s.validFrom)}
                        {s.validTo ? ` until ${formatDate(s.validTo)}` : ""}
                      </div>
                    </div>
                    {canWrite ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDialog({ kind: "end-slot", schedule: s })}
                      >
                        End
                        <span className="sr-only">
                          {" "}
                          {WEEKDAYS[s.weekday]} {s.startTime}
                        </span>
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {ended.length ? (
              <div className="card__foot cell-sub">
                Ended:{" "}
                {ended
                  .map((s) => `${WEEKDAYS[s.weekday]} ${s.startTime} (${s.endReason ?? "ended"})`)
                  .join(", ")}
              </div>
            ) : null}
          </section>

          <section className="card" aria-labelledby="sec-coaches">
            <div className="card__head">
              <h2 className="card__title" id="sec-coaches">
                Coaches
              </h2>
              <span className="spacer" />
              {canWrite && c.isActive ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setDialog({ kind: "coaches" })}
                >
                  Change
                </button>
              ) : null}
            </div>
            {c.coaches.length === 0 ? (
              <div className="card__body subtle">No coach yet.</div>
            ) : (
              <ul className="list">
                {c.coaches.map((x) => (
                  <li key={x.employeeId}>
                    <span style={{ flex: 1 }}>{x.fullName}</span>
                    <span className="cell-sub">{x.role === "lead" ? "Lead" : "Assistant"}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {dialog?.kind === "edit" ? (
        <ClassForm
          cls={c}
          branches={[]}
          onClose={() => setDialog(null)}
          onDone={(x) => done(`${x.name} saved`)}
        />
      ) : null}
      {dialog?.kind === "close" ? (
        <ReasonDialog
          title={`Close ${c.name}`}
          intro="Closing ends its weekly times and cancels its upcoming sessions. Past sessions and their history are kept, and you can reopen the class later."
          action="Close class"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/classes/${c.id}/close`, { method: "POST", body: { reason }, version: c.version })
          }
          onDone={() => done(`${c.name} closed`)}
        />
      ) : null}
      {dialog?.kind === "coaches" ? (
        <CoachesDialog cls={c} onClose={() => setDialog(null)} onDone={() => done("Coaches updated")} />
      ) : null}
      {dialog?.kind === "slot" ? (
        <SlotDialog
          cls={c}
          onClose={() => setDialog(null)}
          onDone={(n) => done(`Weekly time added: ${n} sessions created`)}
        />
      ) : null}
      {dialog?.kind === "end-slot" ? (
        <EndSlotDialog
          schedule={dialog.schedule}
          onClose={() => setDialog(null)}
          onDone={(n) => done(`Weekly time ended${n ? `; ${n} later sessions cancelled` : ""}`)}
        />
      ) : null}
      {dialog?.kind === "one-off" || dialog?.kind === "move" ? (
        <SessionTimeDialog
          cls={c}
          session={dialog.kind === "move" ? dialog.session : undefined}
          onClose={() => setDialog(null)}
          onDone={(msg) => done(msg)}
        />
      ) : null}
      {dialog?.kind === "extend" ? (
        <ExtendDialog
          cls={c}
          onClose={() => setDialog(null)}
          onDone={(n) => done(`${n} more sessions created`)}
        />
      ) : null}
      {dialog?.kind === "cancel" ? (
        <ReasonDialog
          title="Cancel session"
          intro={`Cancel ${c.name} on ${formatDay(dialog.session.date)} at ${dialog.session.startTime}. It stays on the timetable marked as cancelled, with your reason.`}
          action="Cancel session"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/sessions/${dialog.session.id}/cancel`, {
              method: "POST",
              body: { reason },
              version: dialog.session.version,
            })
          }
          onDone={() => done("Session cancelled")}
        />
      ) : null}
    </div>
  );
}

function Crumbs({ name }: { name?: string }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/classes">Classes</Link>
      {name ? (
        <>
          <Icon name="chevron-right" />
          <span aria-current="page">{name}</span>
        </>
      ) : null}
    </nav>
  );
}

/** Runs a request that may come back with schedule clashes, and shows them in the drawer. */
function useClashSubmit() {
  const f = useSubmit();
  const [clashes, setClashes] = useState<Clash[] | null>(null);
  const run = (fn: () => Promise<void>) => {
    setClashes(null);
    return f.run(async () => {
      try {
        await fn();
      } catch (e) {
        const c = clashesOf(e);
        if (!c) throw e;
        setClashes(c);
      }
    });
  };
  return { ...f, run, clashes };
}

function CoachesDialog({
  cls,
  onClose,
  onDone,
}: {
  cls: ClassInfo;
  onClose: () => void;
  onDone: () => void;
}) {
  const [coaches, setCoaches] = useState<ClassCoach[]>(cls.coaches);
  const f = useClashSubmit();
  return (
    <FormDrawer
      title="Change coaches"
      action="Save coaches"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/classes/${cls.id}/coaches`, {
            method: "PUT",
            body: { coaches: coaches.map(({ employeeId, role }) => ({ employeeId, role })) },
            version: cls.version,
          });
          onDone();
        })
      }
    >
      {f.clashes ? <ClashList clashes={f.clashes} /> : null}
      <p>The change applies to every upcoming session. Sessions already held keep their coach.</p>
      <CoachPicker branchId={cls.branchId} value={coaches} onChange={setCoaches} />
    </FormDrawer>
  );
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function SlotDialog({
  cls,
  onClose,
  onDone,
}: {
  cls: ClassInfo;
  onClose: () => void;
  onDone: (n: number) => void;
}) {
  const [v, setV] = useState({ weekday: "", startTime: "", endTime: "", validFrom: todayIso(), validTo: "" });
  const f = useClashSubmit();
  return (
    <FormDrawer
      title="Add a weekly time"
      action="Add and create sessions"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!v.weekday) errs.weekday = "Choose a day.";
        if (!TIME.test(v.startTime)) errs.startTime = "Enter a start time.";
        if (!TIME.test(v.endTime)) errs.endTime = "Enter an end time.";
        else if (v.endTime <= v.startTime) errs.endTime = "Must be after the start time.";
        if (!v.validFrom) errs.validFrom = "Enter the first date.";
        if (v.validTo && v.validTo < v.validFrom) errs.validTo = "Must not be before the first date.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          const r = await api<{ generatedSessions: number }>(`/classes/${cls.id}/schedules`, {
            method: "POST",
            body: {
              weekday: Number(v.weekday),
              startTime: v.startTime,
              endTime: v.endTime,
              validFrom: v.validFrom,
              validTo: v.validTo || null,
            },
          });
          onDone(r.data.generatedSessions);
        });
      }}
    >
      {f.clashes ? <ClashList clashes={f.clashes} /> : null}
      <Field label="Day" error={f.errors.weekday}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.weekday}
            onChange={(e) => setV({ ...v, weekday: e.target.value })}
          >
            <option value="">Choose…</option>
            {WEEKDAYS.slice(1).map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="grid-2">
        <Field label="Starts" error={f.errors.startTime}>
          {(p) => (
            <input
              {...p}
              type="time"
              className="input"
              value={v.startTime}
              onChange={(e) => setV({ ...v, startTime: e.target.value })}
            />
          )}
        </Field>
        <Field label="Ends" error={f.errors.endTime}>
          {(p) => (
            <input
              {...p}
              type="time"
              className="input"
              value={v.endTime}
              onChange={(e) => setV({ ...v, endTime: e.target.value })}
            />
          )}
        </Field>
      </div>
      <div className="grid-2">
        <Field label="First date" error={f.errors.validFrom}>
          {(p) => (
            <input
              {...p}
              type="date"
              className="input"
              value={v.validFrom}
              onChange={(e) => setV({ ...v, validFrom: e.target.value })}
            />
          )}
        </Field>
        <Field label="Last date" optional error={f.errors.validTo}>
          {(p) => (
            <input
              {...p}
              type="date"
              className="input"
              value={v.validTo}
              onChange={(e) => setV({ ...v, validTo: e.target.value })}
            />
          )}
        </Field>
      </div>
      <p className="cell-sub">Sessions are created for the next 8 weeks; use “Create more” to go further.</p>
    </FormDrawer>
  );
}

function EndSlotDialog({
  schedule,
  onClose,
  onDone,
}: {
  schedule: ClassSchedule;
  onClose: () => void;
  onDone: (cancelled: number) => void;
}) {
  const [lastDate, setLastDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`End ${WEEKDAYS[schedule.weekday]} ${schedule.startTime}`}
      action="End weekly time"
      danger
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!lastDate) errs.lastDate = "Enter the last date it runs.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          const r = await api<{ cancelledSessions: number }>(`/class-schedules/${schedule.id}/end`, {
            method: "POST",
            body: { lastDate, reason: reason.trim() },
          });
          onDone(r.data.cancelledSessions);
        });
      }}
    >
      <p>Sessions after the last date are cancelled with your reason. Earlier sessions are kept.</p>
      <Field label="Last date it runs" error={f.errors.lastDate}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={lastDate}
            onChange={(e) => setLastDate(e.target.value)}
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

function SessionTimeDialog({
  cls,
  session,
  onClose,
  onDone,
}: {
  cls: ClassInfo;
  session?: ClassSessionInfo;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    date: session?.date ?? todayIso(),
    startTime: session?.startTime ?? "",
    endTime: session?.endTime ?? "",
    reason: "",
  });
  const f = useClashSubmit();
  return (
    <FormDrawer
      title={session ? `Move session on ${formatDay(session.date)}` : "Add a one-off session"}
      action={session ? "Move session" : "Add session"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!v.date) errs.date = "Enter a date.";
        if (!TIME.test(v.startTime)) errs.startTime = "Enter a start time.";
        if (!TIME.test(v.endTime)) errs.endTime = "Enter an end time.";
        else if (v.endTime <= v.startTime) errs.endTime = "Must be after the start time.";
        if (session && v.reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          const times = { date: v.date, startTime: v.startTime, endTime: v.endTime };
          if (session)
            await api(`/sessions/${session.id}/reschedule`, {
              method: "POST",
              body: { ...times, reason: v.reason.trim() },
              version: session.version,
            });
          else await api(`/classes/${cls.id}/sessions`, { method: "POST", body: times });
          onDone(session ? "Session moved" : "Session added");
        });
      }}
    >
      {f.clashes ? <ClashList clashes={f.clashes} /> : null}
      {session ? (
        <p>The original session stays on the timetable as cancelled, linked to the new one.</p>
      ) : null}
      <Field label="Date" error={f.errors.date}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={v.date}
            onChange={(e) => setV({ ...v, date: e.target.value })}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Starts" error={f.errors.startTime}>
          {(p) => (
            <input
              {...p}
              type="time"
              className="input"
              value={v.startTime}
              onChange={(e) => setV({ ...v, startTime: e.target.value })}
            />
          )}
        </Field>
        <Field label="Ends" error={f.errors.endTime}>
          {(p) => (
            <input
              {...p}
              type="time"
              className="input"
              value={v.endTime}
              onChange={(e) => setV({ ...v, endTime: e.target.value })}
            />
          )}
        </Field>
      </div>
      {session ? (
        <Field label="Reason" error={f.errors.reason}>
          {(p) => (
            <textarea
              {...p}
              className="textarea"
              rows={2}
              value={v.reason}
              onChange={(e) => setV({ ...v, reason: e.target.value })}
              maxLength={500}
            />
          )}
        </Field>
      ) : null}
    </FormDrawer>
  );
}

function ExtendDialog({
  cls,
  onClose,
  onDone,
}: {
  cls: ClassInfo;
  onClose: () => void;
  onDone: (n: number) => void;
}) {
  const [until, setUntil] = useState(addDaysIso(todayIso(), 12 * 7));
  const f = useClashSubmit();
  return (
    <FormDrawer
      title="Create more sessions"
      action="Create sessions"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          const r = await api<{ generatedSessions: number }>(`/classes/${cls.id}/sessions/generate`, {
            method: "POST",
            body: { until },
          });
          onDone(r.data.generatedSessions);
        })
      }
    >
      {f.clashes ? <ClashList clashes={f.clashes} /> : null}
      <p>Creates sessions from the weekly times up to the date you choose (at most 26 weeks ahead).</p>
      <Field label="Up to" error={f.errors.until}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={until}
            max={addDaysIso(todayIso(), 26 * 7)}
            onChange={(e) => setUntil(e.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
