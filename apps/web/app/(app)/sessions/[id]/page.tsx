"use client";
import { Alert, Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { NotifyCancellation } from "@/components/integrations";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime, formatDay } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { AttendanceRecord, AttendanceStatus, Page, Register, StudentRow } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const STATUSES: { value: AttendanceStatus; label: string }[] = [
  { value: "present", label: "Present" },
  { value: "late", label: "Late" },
  { value: "absent", label: "Absent" },
  { value: "excused", label: "Excused" },
];
const LABEL = Object.fromEntries(STATUSES.map((s) => [s.value, s.label])) as Record<AttendanceStatus, string>;
const TONE: Record<AttendanceStatus, "success" | "warning" | "danger" | "info"> = {
  present: "success",
  late: "warning",
  absent: "danger",
  excused: "info",
};

type Row = Register["rows"][number];

/** Attendance register for one class session (ATT-001..006). */
export default function RegisterPage() {
  const { id } = useParams<{ id: string }>();
  const { branchName, can } = useSession();
  const toast = useToast();
  const q = useApi<Register>(`/sessions/${id}/register`);
  const [marks, setMarks] = useState<Record<string, AttendanceStatus>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<Row | null>(null);
  const [makeup, setMakeup] = useState(false);
  const r = q.data;

  // Start from what is already recorded each time the register loads.
  useEffect(() => {
    if (!r) return;
    const next: Record<string, AttendanceStatus> = {};
    for (const row of r.rows) if (row.record) next[row.studentId] = row.record.status;
    setMarks(next);
  }, [r]);

  const changed = useMemo(
    () =>
      r ? r.rows.filter((row) => marks[row.studentId] && marks[row.studentId] !== row.record?.status) : [],
    [r, marks],
  );

  if (q.error)
    return (
      <div className="page">
        <Crumbs />
        <section className="card">
          <ErrorState
            message={q.status === 404 ? "This session does not exist or is not in your scope." : q.error}
          />
        </section>
      </div>
    );
  if (!r)
    return (
      <div className="page">
        <Crumbs />
        <p className="subtle">Loading…</p>
      </div>
    );

  const s = r.session;
  const rules = r.rules;
  const notOpen =
    s.status !== "cancelled" && !rules.canMark && rules.opensOn > new Date().toISOString().slice(0, 10);
  // After the session day a recorded mark is changed only by a correction with a reason.
  const locked = (row: Row) => !rules.canMark || (row.record !== null && !rules.editWindowOpen);
  const unmarked = r.rows.filter((row) => !marks[row.studentId]).length;
  const counts = STATUSES.map((st) => ({
    ...st,
    n: r.rows.filter((row) => marks[row.studentId] === st.value).length,
  }));

  async function save() {
    setSaving(true);
    setFailure(null);
    try {
      await api(`/sessions/${id}/attendance`, {
        method: "PUT",
        body: { marks: changed.map((row) => ({ studentId: row.studentId, status: marks[row.studentId] })) },
      });
      toast(`Attendance saved for ${changed.length} ${changed.length === 1 ? "student" : "students"}`);
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page">
      <Crumbs classId={s.classId} className={s.className} />
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">
            Register: {s.className}{" "}
            {s.status === "held" ? (
              <Badge tone="success">Held</Badge>
            ) : s.status === "cancelled" ? (
              <Badge tone="danger">Cancelled</Badge>
            ) : (
              <Badge>Scheduled</Badge>
            )}
          </h1>
          <p className="page-desc">
            {formatDay(s.date)} · {s.startTime}–{s.endTime} · {branchName(s.branchId)}
          </p>
        </div>
        {rules.canAddMakeup && rules.canMark ? (
          <div className="page-actions">
            <button type="button" className="btn btn--secondary" onClick={() => setMakeup(true)}>
              <Icon name="plus" /> Add make-up student
            </button>
          </div>
        ) : null}
      </div>

      {s.status === "cancelled" ? (
        <>
          <Alert tone="warning" title="This session was cancelled">
            {s.cancelReason ?? "No attendance is taken for a cancelled session."}
          </Alert>
          {can("message.send", s.branchId) ? <NotifyCancellation sessionId={s.id} /> : null}
        </>
      ) : notOpen ? (
        <Alert tone="info">The register opens on {formatDate(rules.opensOn)}.</Alert>
      ) : rules.canMark && !rules.editWindowOpen ? (
        <Alert tone="info">
          This session is in the past. You can still mark students with no record. To change a saved mark, use
          Correct and give a reason.
        </Alert>
      ) : !rules.canMark ? (
        <Alert tone="info">You can view this register, but you cannot mark it.</Alert>
      ) : null}

      <section className="card" aria-labelledby="sec-register">
        <div className="card__head">
          <h2 className="card__title" id="sec-register">
            Students ({r.rows.length})
          </h2>
          <span className="spacer" />
          <span className="cell-sub">
            {counts
              .filter((c) => c.n)
              .map((c) => `${c.n} ${c.label.toLowerCase()}`)
              .join(" · ") || "Nothing marked yet"}
            {unmarked && Object.keys(marks).length ? ` · ${unmarked} not marked` : ""}
          </span>
          {rules.canMark && r.rows.some((row) => !locked(row)) ? (
            <button
              type="button"
              className="btn btn--secondary btn--sm"
              onClick={() =>
                setMarks((m) => {
                  const next = { ...m };
                  for (const row of r.rows)
                    if (!locked(row) && !next[row.studentId]) next[row.studentId] = "present";
                  return next;
                })
              }
            >
              Mark the rest present
            </button>
          ) : null}
        </div>
        {r.rows.length === 0 ? (
          <div className="card__body subtle">No students were in this class on this date.</div>
        ) : (
          <ul className="list" aria-label="Register">
            {r.rows.map((row) => (
              <li key={row.studentId} className="register-row">
                <div className="register-row__who">
                  <span className="register-row__name">{row.studentName}</span>{" "}
                  {row.isMakeup ? <Badge tone="info">Make-up</Badge> : null}
                  <div className="cell-sub">
                    {row.studentNo}
                    {row.record ? ` · saved ${formatDateTime(row.record.recordedAt)}` : ""}
                    {row.record?.changes.length ? <History changes={row.record.changes} /> : null}
                  </div>
                </div>
                {locked(row) ? (
                  <span className="nowrap">
                    {row.record ? (
                      <Badge tone={TONE[row.record.status]}>{LABEL[row.record.status]}</Badge>
                    ) : (
                      <span className="subtle">Not marked</span>
                    )}
                    {row.record && rules.canCorrect && !rules.editWindowOpen ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setCorrecting(row)}
                      >
                        Correct<span className="sr-only"> {row.studentName}</span>
                      </button>
                    ) : null}
                  </span>
                ) : (
                  <div
                    className="segmented register-row__marks"
                    role="group"
                    aria-label={`Attendance for ${row.studentName}`}
                  >
                    {STATUSES.map((st) => (
                      <button
                        key={st.value}
                        type="button"
                        aria-pressed={marks[row.studentId] === st.value}
                        onClick={() => setMarks((m) => ({ ...m, [row.studentId]: st.value }))}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {rules.canMark && r.rows.length ? (
          <div className="card__foot">
            {failure ? (
              <div style={{ flex: 1 }}>
                <Alert tone="danger">{failure}</Alert>
              </div>
            ) : (
              <span className="cell-sub" style={{ flex: 1 }}>
                {changed.length
                  ? `${changed.length} unsaved ${changed.length === 1 ? "change" : "changes"}`
                  : "All saved"}
              </span>
            )}
            <button
              type="button"
              className="btn btn--primary"
              disabled={saving || changed.length === 0}
              onClick={() => void save()}
            >
              {saving ? "Saving…" : "Save attendance"}
            </button>
          </div>
        ) : null}
      </section>

      {correcting?.record ? (
        <CorrectDialog
          row={correcting}
          record={correcting.record}
          onClose={() => setCorrecting(null)}
          onDone={() => {
            toast(`Attendance corrected for ${correcting.studentName}`);
            setCorrecting(null);
            q.reload();
          }}
        />
      ) : null}
      {makeup ? (
        <MakeupDialog
          sessionId={id}
          branchId={s.branchId}
          exclude={new Set(r.rows.map((row) => row.studentId))}
          onClose={() => setMakeup(false)}
          onDone={(name) => {
            toast(`${name} added as a make-up`);
            setMakeup(false);
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function History({ changes }: { changes: AttendanceRecord["changes"] }) {
  return (
    <details className="register-history">
      <summary>
        {changes.length} {changes.length === 1 ? "change" : "changes"}
      </summary>
      <ul>
        {changes.map((c, i) => (
          <li key={i}>
            {formatDateTime(c.changedAt)}: {LABEL[c.oldStatus as AttendanceStatus] ?? c.oldStatus} to{" "}
            {LABEL[c.newStatus as AttendanceStatus] ?? c.newStatus}
            {c.kind === "correction" ? ` (correction: ${c.reason})` : ""}
          </li>
        ))}
      </ul>
    </details>
  );
}

function CorrectDialog({
  row,
  record,
  onClose,
  onDone,
}: {
  row: Row;
  record: AttendanceRecord;
  onClose: () => void;
  onDone: () => void;
}) {
  const [status, setStatus] = useState<AttendanceStatus>(record.status);
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Correct attendance for ${row.studentName}`}
      action="Save correction"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (status === record.status) errs.status = "Choose a different status.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/attendance/${record.id}/correct`, {
            method: "POST",
            body: { status, reason: reason.trim() },
            version: record.version,
          });
          onDone();
        });
      }}
    >
      <p>
        Saved as <strong>{LABEL[record.status]}</strong>. The old value and your reason are kept in the
        history.
      </p>
      <Field label="Correct status" error={f.errors.status}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={status}
            onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
          >
            {STATUSES.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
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

function MakeupDialog({
  sessionId,
  branchId,
  exclude,
  onClose,
  onDone,
}: {
  sessionId: string;
  branchId: string;
  exclude: Set<string>;
  onClose: () => void;
  onDone: (name: string) => void;
}) {
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<StudentRow[] | null>(null);
  const [picked, setPicked] = useState<StudentRow | null>(null);
  const [status, setStatus] = useState<AttendanceStatus>("present");
  const f = useSubmit();

  useEffect(() => {
    const term = search.trim();
    if (term.length < 2) {
      setFound(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api<Page<StudentRow>>(
        `/students?q=${encodeURIComponent(term)}&branchId=${branchId}&status=active&limit=10`,
      )
        .then((res) => live && setFound(res.data.data.filter((st) => !exclude.has(st.id))))
        .catch(() => live && setFound([]));
    }, 300);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [search, branchId, exclude]);

  return (
    <FormDrawer
      title="Add a make-up student"
      action="Add to register"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!picked) return f.setErrors({ student: "Choose a student." });
        void f.run(async () => {
          await api(`/sessions/${sessionId}/makeups`, {
            method: "POST",
            body: { studentId: picked.id, status },
          });
          onDone(`${picked.firstName} ${picked.lastName}`);
        });
      }}
    >
      <p>
        For a student from another class who joins this session. They must be enrolled in a programme at this
        branch.
      </p>
      <Field label="Find a student" help="Name or student number" error={f.errors.student}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        )}
      </Field>
      {found ? (
        found.length === 0 ? (
          <p className="subtle">No matching students at this branch.</p>
        ) : (
          <fieldset className="fieldset">
            <legend>Matching students</legend>
            {found.map((st) => (
              <label key={st.id} className="check" style={{ display: "flex", paddingBlock: 4 }}>
                <input
                  type="radio"
                  name="makeup-student"
                  checked={picked?.id === st.id}
                  onChange={() => setPicked(st)}
                />
                {st.firstName} {st.lastName} <span className="cell-sub">{st.studentNo}</span>
              </label>
            ))}
          </fieldset>
        )
      ) : null}
      <Field label="Status">
        {(p) => (
          <select
            {...p}
            className="select"
            value={status}
            onChange={(e) => setStatus(e.target.value as AttendanceStatus)}
          >
            {STATUSES.map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </select>
        )}
      </Field>
    </FormDrawer>
  );
}

function Crumbs({ classId, className }: { classId?: string; className?: string }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/timetable">Timetable</Link>
      {classId ? (
        <>
          <Icon name="chevron-right" />
          <Link href={`/classes/${classId}`}>{className}</Link>
          <Icon name="chevron-right" />
          <span aria-current="page">Register</span>
        </>
      ) : null}
    </nav>
  );
}
