"use client";
import { Alert, Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatDate, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ClassInfo, EnrolmentInfo, Programme } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";

type Dialog =
  { kind: "enrol" } | { kind: "end"; enrolment: EnrolmentInfo } | { kind: "class"; enrolment: EnrolmentInfo };

/** Programme enrolments and class places on the student profile (CLS-004). */
export function StudentEnrolments({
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
  const q = useApi<{ data: EnrolmentInfo[] }>(
    can("enrolment.read", branchId) ? `/students/${studentId}/enrolments` : null,
  );
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const canWrite = can("enrolment.write", branchId);
  if (!can("enrolment.read", branchId)) return null;
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
  };
  const rows = q.data?.data ?? [];

  return (
    <section className="card" aria-labelledby="sec-enrolments">
      <div className="card__head">
        <h2 className="card__title" id="sec-enrolments">
          Programmes and classes
        </h2>
        <span className="spacer" />
        {canWrite && studentActive ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "enrol" })}
          >
            <Icon name="plus" /> Enrol
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : rows.length === 0 ? (
        <div className="card__body subtle">{q.loading ? "Loading…" : "Not enrolled in any programme."}</div>
      ) : (
        <ul className="list">
          {rows.map((e) => {
            const current = e.classes.filter((c) => !c.leftOn);
            return (
              <li key={e.id} style={{ alignItems: "flex-start" }}>
                <div style={{ flex: 1 }}>
                  <strong>{e.programmeName}</strong>{" "}
                  {e.status === "active" ? <Badge tone="success">Active</Badge> : <Badge>Ended</Badge>}
                  <div className="cell-sub">
                    Since {formatDate(e.startDate)}
                    {e.endDate ? ` · ended ${formatDate(e.endDate)} (${e.endReason})` : ""}
                  </div>
                  {current.length || e.waiting.length ? (
                    <div className="cell-sub">
                      {current.map((c, i) => (
                        <span key={c.id}>
                          {i ? ", " : "In "}
                          <Link href={`/classes/${c.classId}`}>{c.className}</Link>
                        </span>
                      ))}
                      {e.waiting.length
                        ? `${current.length ? " · " : ""}Waiting for ${e.waiting.map((w) => w.className).join(", ")}`
                        : ""}
                    </div>
                  ) : e.status === "active" ? (
                    <div className="cell-sub">Not in a class yet.</div>
                  ) : null}
                </div>
                {canWrite && e.status === "active" ? (
                  <span className="nowrap">
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDialog({ kind: "class", enrolment: e })}
                    >
                      Add to class<span className="sr-only"> for {e.programmeName}</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDialog({ kind: "end", enrolment: e })}
                    >
                      End<span className="sr-only"> {e.programmeName}</span>
                    </button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {dialog?.kind === "enrol" ? (
        <EnrolDialog
          studentId={studentId}
          branchId={branchId}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === "end" ? (
        <EndDialog enrolment={dialog.enrolment} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "class" ? (
        <ClassPlaceDialog enrolment={dialog.enrolment} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
    </section>
  );
}

function EnrolDialog({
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
  const programmes = useApi<{ data: Programme[] }>(`/programmes?branchId=${branchId}`);
  const [programmeId, setProgrammeId] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
  const f = useSubmit();
  return (
    <FormDrawer
      title="Enrol in a programme"
      action="Enrol"
      busy={f.busy}
      failure={f.failure ?? programmes.error}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!programmeId) errs.programmeId = "Choose a programme.";
        if (!startDate) errs.startDate = "Enter the start date.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/students/${studentId}/enrolments`, {
            method: "POST",
            body: { programmeId, startDate },
          });
          onDone("Enrolled");
        });
      }}
    >
      <Field
        label="Programme"
        error={f.errors.programmeId}
        help="Programmes offered at the student's branch."
      >
        {(p) => (
          <select
            {...p}
            className="select"
            value={programmeId}
            onChange={(e) => setProgrammeId(e.target.value)}
          >
            <option value="">Choose…</option>
            {(programmes.data?.data ?? []).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Start date" error={f.errors.startDate}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function EndDialog({
  enrolment,
  onClose,
  onDone,
}: {
  enrolment: EnrolmentInfo;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [endDate, setEndDate] = useState(todayIso());
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`End ${enrolment.programmeName}`}
      action="End enrolment"
      danger
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!endDate) errs.endDate = "Enter the last date.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/enrolments/${enrolment.id}/end`, {
            method: "POST",
            body: { endDate, reason: reason.trim() },
            version: enrolment.version,
          });
          onDone("Enrolment ended");
        });
      }}
    >
      <p>
        The student also leaves this programme&apos;s classes and waiting lists on that date. History is kept.
      </p>
      <Field label="Last date" error={f.errors.endDate}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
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

function ClassPlaceDialog({
  enrolment,
  onClose,
  onDone,
}: {
  enrolment: EnrolmentInfo;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const classes = useApi<{ data: ClassInfo[] }>(`/classes?programmeId=${enrolment.programmeId}`);
  const [classId, setClassId] = useState("");
  const [joinedOn, setJoinedOn] = useState(todayIso());
  const [full, setFull] = useState(false);
  const f = useSubmit();
  const name = classes.data?.data.find((c) => c.id === classId)?.name ?? "the class";
  return (
    <FormDrawer
      title="Add to a class"
      action={full ? "Add to waiting list" : "Add to class"}
      busy={f.busy}
      failure={f.failure ?? classes.error}
      onClose={onClose}
      onSubmit={() => {
        if (!classId) return f.setErrors({ classId: "Choose a class." });
        void f.run(async () => {
          if (full) {
            await api(`/classes/${classId}/waitlist`, {
              method: "POST",
              body: { enrolmentId: enrolment.id },
            });
            onDone(`Added to the waiting list for ${name}`);
            return;
          }
          try {
            await api(`/classes/${classId}/members`, {
              method: "POST",
              body: { enrolmentId: enrolment.id, joinedOn },
            });
            onDone(`Added to ${name}`);
          } catch (e) {
            if (e instanceof ApiError && e.code === "CLASS_FULL") setFull(true);
            else throw e;
          }
        });
      }}
    >
      {full ? (
        <Alert tone="warning" title={`${name} is full`}>
          You can put the student on its waiting list. Staff give places from the list when one frees up.
        </Alert>
      ) : null}
      <Field label="Class" error={f.errors.classId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              setFull(false);
            }}
          >
            <option value="">Choose…</option>
            {(classes.data?.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      {full ? null : (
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
      )}
    </FormDrawer>
  );
}
