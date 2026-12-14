"use client";
import { Alert, Badge, EmptyState, ErrorState, Field, Icon, Modal, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { ageYears, formatDate, formatDateTime, initials } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { EmergencyContact, GuardianInfo, GuardianLink, Medical, StudentDetail } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const PHONE = /^\+[1-9][0-9]{6,14}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cleanPhone = (v: string) => v.replace(/[\s()-]/g, "");
const opt = (s: string) => (s.trim() ? s.trim() : null);

type Dialog =
  | { kind: "edit" }
  | { kind: "status"; to: "withdraw" | "reactivate" }
  | { kind: "consent" }
  | { kind: "guardian" }
  | { kind: "end-link"; link: GuardianLink }
  | { kind: "contact" }
  | { kind: "remove-contact"; contact: EmergencyContact }
  | { kind: "medical"; medical: Medical };

export default function StudentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { can, branchName } = useSession();
  const toast = useToast();
  const q = useApi<StudentDetail>(`/students/${id}`);
  const s = q.data;
  const medical = useApi<Medical>(s?.canReadMedical ? `/students/${id}/medical` : null);
  const [dialog, setDialog] = useState<Dialog | null>(null);

  if (q.error)
    return (
      <div className="page">
        <Crumbs />
        <section className="card">
          <ErrorState
            message={
              q.status === 404
                ? "This student does not exist, or is not registered at your branches."
                : q.error
            }
            onRetry={q.status === 404 ? undefined : q.reload}
          />
        </section>
      </div>
    );
  if (!s || q.version === null)
    return (
      <div className="page" aria-busy="true">
        <Crumbs />
        <div className="skeleton" style={{ height: 32, width: 280 }} />
      </div>
    );

  const canWrite = can("student.write", s.registeredBranchId);
  const age = ageYears(s.dateOfBirth);
  const current = s.guardians.filter((l) => !l.endedAt);
  const past = s.guardians.filter((l) => l.endedAt);
  const consentBy = s.consent ? s.guardians.find((l) => l.guardianId === s.consent?.guardianId) : undefined;
  const done = (message: string) => {
    toast(message);
    setDialog(null);
    q.reload();
  };

  return (
    <div className="page">
      <Crumbs name={s.fullName} />
      <div className="page-head">
        <div className="page-head__text" style={{ display: "flex", gap: 16, alignItems: "center" }}>
          <span className="avatar avatar--lg" aria-hidden="true">
            {initials(s.fullName)}
          </span>
          <div>
            <h1 className="page-title">
              {s.fullName}{" "}
              {s.status === "active" ? <Badge tone="success">Active</Badge> : <Badge>Withdrawn</Badge>}
            </h1>
            <p className="page-desc meta-row">
              <span className="code">{s.studentNo}</span>{" "}
              <span className="page-meta">{age !== null ? `${age} years old` : "Age not recorded"}</span>{" "}
              <span className="page-meta">Registered at {branchName(s.registeredBranchId)}</span>
            </p>
          </div>
        </div>
        {canWrite ? (
          <div className="page-actions">
            {s.status === "active" ? (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setDialog({ kind: "status", to: "withdraw" })}
              >
                Withdraw
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => setDialog({ kind: "status", to: "reactivate" })}
              >
                Reactivate
              </button>
            )}
            <button type="button" className="btn btn--primary" onClick={() => setDialog({ kind: "edit" })}>
              Edit details
            </button>
          </div>
        ) : null}
      </div>

      {s.status === "withdrawn" ? (
        <div style={{ marginBlockEnd: 16 }}>
          <Alert tone="info" title="Withdrawn">
            {s.statusHistory[0]?.reason ?? ""} All records are kept. Reactivate to enrol again.
          </Alert>
        </div>
      ) : null}
      {!s.consent ? (
        <div style={{ marginBlockEnd: 16 }}>
          <Alert tone="warning" title="Guardian consent not recorded">
            Record which guardian agreed to the academy keeping this student&apos;s information.{" "}
            {canWrite && current.length ? (
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                onClick={() => setDialog({ kind: "consent" })}
              >
                Record consent
              </button>
            ) : canWrite ? (
              "Add a guardian first."
            ) : null}
          </Alert>
        </div>
      ) : null}

      <div className="overview__grid">
        <div className="stack">
          <section className="card" aria-labelledby="sec-details">
            <div className="card__head">
              <h2 className="card__title" id="sec-details">
                Details
              </h2>
            </div>
            <div className="card__body">
              <dl className="kv">
                <dt>Date of birth</dt>
                <dd>{formatDate(s.dateOfBirth)}</dd>
                <dt>Gender</dt>
                <dd>{s.gender === "female" ? "Female" : s.gender === "male" ? "Male" : "—"}</dd>
                <dt>Nationality</dt>
                <dd>{s.nationality ?? "—"}</dd>
                <dt>Phone</dt>
                <dd>{s.phone ?? "—"}</dd>
                <dt>Email</dt>
                <dd>{s.email ?? "—"}</dd>
                <dt>Address</dt>
                <dd>{s.address ?? "—"}</dd>
                <dt>Notes</dt>
                <dd style={{ whiteSpace: "pre-wrap" }}>{s.notes ?? "—"}</dd>
                <dt>Consent</dt>
                <dd>
                  {s.consent
                    ? `${consentBy?.guardian.fullName ?? "Guardian"}, ${formatDateTime(s.consent.recordedAt)}`
                    : "Not recorded"}
                </dd>
                <dt>Registered</dt>
                <dd>{formatDateTime(s.createdAt)}</dd>
              </dl>
            </div>
          </section>

          <section className="card" aria-labelledby="sec-medical">
            <div className="card__head">
              <h2 className="card__title" id="sec-medical">
                Medical and safety
              </h2>
              <span className="spacer" />
              <span className="restricted">
                <Icon name="lock" /> Restricted
              </span>
            </div>
            <div className="card__body">
              {!s.canReadMedical ? (
                <p className="subtle">Only staff with medical access can see this section.</p>
              ) : medical.error ? (
                <ErrorState message={medical.error} onRetry={medical.reload} />
              ) : !medical.data ? (
                <div className="skeleton" style={{ height: 48 }} />
              ) : (
                <MedicalView
                  m={medical.data}
                  onEdit={canWrite ? () => setDialog({ kind: "medical", medical: medical.data! }) : undefined}
                />
              )}
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card" aria-labelledby="sec-guardians">
            <div className="card__head">
              <h2 className="card__title" id="sec-guardians">
                Guardians
              </h2>
              <span className="spacer" />
              {canWrite ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setDialog({ kind: "guardian" })}
                >
                  <Icon name="plus" /> Add
                </button>
              ) : null}
            </div>
            {current.length === 0 ? (
              <EmptyState icon="users" title="No guardian linked">
                {age !== null && age < 18 ? "Add a parent or guardian with a mobile number." : null}
              </EmptyState>
            ) : (
              <ul className="list">
                {current.map((l) => (
                  <li key={l.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div>
                        <strong>{l.guardian.fullName}</strong>{" "}
                        <span className="cell-sub">· {l.relationship}</span>
                      </div>
                      <div className="cell-sub">
                        {l.guardian.phone}
                        {l.guardian.email ? ` · ${l.guardian.email}` : ""}
                      </div>
                      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 4 }}>
                        {l.isPrimary ? <Badge tone="brand">Primary</Badge> : null}
                        {l.isBilling ? <span className="tag">Billing</span> : null}
                        {l.isEmergency ? <span className="tag">Emergency</span> : null}
                        {l.canPickup ? <span className="tag">May collect</span> : null}
                      </div>
                    </div>
                    {canWrite ? (
                      <div className="row-actions">
                        {!l.isPrimary ? (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={async () => {
                              try {
                                await api(`/guardian-links/${l.id}`, {
                                  method: "PATCH",
                                  body: { isPrimary: true },
                                  version: l.version,
                                });
                                done(`${l.guardian.fullName} is now the primary contact`);
                              } catch (e) {
                                toast(errorMessage(e), "danger");
                              }
                            }}
                          >
                            Make primary<span className="sr-only"> {l.guardian.fullName}</span>
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setDialog({ kind: "end-link", link: l })}
                        >
                          Remove<span className="sr-only"> {l.guardian.fullName}</span>
                        </button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {past.length ? (
              <div className="card__foot cell-sub">
                Past: {past.map((l) => `${l.guardian.fullName} (${l.relationship})`).join(", ")}
              </div>
            ) : null}
          </section>

          <section className="card" aria-labelledby="sec-contacts">
            <div className="card__head">
              <h2 className="card__title" id="sec-contacts">
                Other emergency contacts
              </h2>
              <span className="spacer" />
              {canWrite ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={() => setDialog({ kind: "contact" })}
                >
                  <Icon name="plus" /> Add
                </button>
              ) : null}
            </div>
            {s.emergencyContacts.filter((c) => c.isActive).length === 0 ? (
              <div className="card__body subtle">None besides the guardians.</div>
            ) : (
              <ul className="list">
                {s.emergencyContacts
                  .filter((c) => c.isActive)
                  .map((c) => (
                    <li key={c.id}>
                      <div style={{ flex: 1 }}>
                        <strong>{c.name}</strong> <span className="cell-sub">· {c.relationship}</span>
                        <div className="cell-sub">{c.phone}</div>
                      </div>
                      {canWrite ? (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setDialog({ kind: "remove-contact", contact: c })}
                        >
                          Remove<span className="sr-only"> {c.name}</span>
                        </button>
                      ) : null}
                    </li>
                  ))}
              </ul>
            )}
          </section>

          <section className="card" aria-labelledby="sec-history">
            <div className="card__head">
              <h2 className="card__title" id="sec-history">
                Registration history
              </h2>
            </div>
            <ol className="list">
              {s.statusHistory.map((h, i) => (
                <li key={i}>
                  <div style={{ flex: 1 }}>
                    {h.status === "active" ? "Active" : "Withdrawn"}
                    {h.reason ? <div className="cell-sub">{h.reason}</div> : null}
                  </div>
                  <time className="time" dateTime={h.at}>
                    {formatDateTime(h.at)}
                  </time>
                </li>
              ))}
            </ol>
          </section>
        </div>
      </div>

      {dialog?.kind === "edit" ? (
        <EditDialog s={s} version={q.version} onClose={() => setDialog(null)} onDone={done} />
      ) : dialog?.kind === "status" ? (
        <ReasonDialog
          title={dialog.to === "withdraw" ? `Withdraw ${s.fullName}` : `Reactivate ${s.fullName}`}
          intro={
            dialog.to === "withdraw"
              ? "The student no longer appears in active lists. Nothing is deleted; you can reactivate later."
              : "The student appears in active lists again."
          }
          action={dialog.to === "withdraw" ? "Withdraw student" : "Reactivate student"}
          danger={dialog.to === "withdraw"}
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/students/${s.id}/${dialog.to}`, { method: "POST", body: { reason }, version: q.version! })
          }
          onDone={() =>
            done(dialog.to === "withdraw" ? `${s.fullName} withdrawn` : `${s.fullName} reactivated`)
          }
        />
      ) : dialog?.kind === "consent" ? (
        <ConsentDialog
          s={s}
          links={current}
          version={q.version}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      ) : dialog?.kind === "guardian" ? (
        <GuardianDialog s={s} onClose={() => setDialog(null)} onDone={done} />
      ) : dialog?.kind === "end-link" ? (
        <ReasonDialog
          title={`Remove ${dialog.link.guardian.fullName}`}
          intro="The link ends today and stays in the student's history. The guardian's record is kept."
          action="Remove guardian"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/guardian-links/${dialog.link.id}/end`, {
              method: "POST",
              body: { reason },
              version: dialog.link.version,
            })
          }
          onDone={() => done(`${dialog.link.guardian.fullName} removed`)}
        />
      ) : dialog?.kind === "contact" ? (
        <ContactDialog studentId={s.id} onClose={() => setDialog(null)} onDone={done} />
      ) : dialog?.kind === "remove-contact" ? (
        <ReasonDialog
          title={`Remove ${dialog.contact.name}`}
          intro="The contact is kept in the record as inactive."
          action="Remove contact"
          danger
          onClose={() => setDialog(null)}
          send={(reason) =>
            api(`/emergency-contacts/${dialog.contact.id}/remove`, {
              method: "POST",
              body: { reason },
              version: dialog.contact.version,
            })
          }
          onDone={() => done(`${dialog.contact.name} removed`)}
        />
      ) : dialog?.kind === "medical" ? (
        <MedicalDialog
          studentId={s.id}
          m={dialog.medical}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            medical.reload();
            done(msg);
          }}
        />
      ) : null}
    </div>
  );
}

function Crumbs({ name }: { name?: string }) {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/students">Students</Link>
      {name ? (
        <>
          <Icon name="chevron-right" /> <span aria-current="page">{name}</span>
        </>
      ) : null}
    </nav>
  );
}

function MedicalView({ m, onEdit }: { m: Medical; onEdit?: () => void }) {
  const items = [
    ["Conditions", m.conditions],
    ["Allergies", m.allergies],
    ["Medication", m.medication],
    ["Notes", m.notes],
  ].filter(([, v]) => v) as [string, string][];
  return (
    <div className="stack">
      {items.length === 0 ? (
        <p className="subtle">Nothing recorded.</p>
      ) : (
        <dl className="kv">
          {items.map(([k, v]) => (
            <FragmentKV key={k} k={k} v={v} />
          ))}
        </dl>
      )}
      {onEdit ? (
        <div>
          <button type="button" className="btn btn--secondary btn--sm" onClick={onEdit}>
            {m.version ? "Edit medical information" : "Add medical information"}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function FragmentKV({ k, v }: { k: string; v: string }) {
  return (
    <>
      <dt>{k}</dt>
      <dd style={{ whiteSpace: "pre-wrap" }}>{v}</dd>
    </>
  );
}

/** Drawer with a form, a failure banner and Cancel / primary buttons. */
function FormDrawer({
  title,
  action,
  busy,
  failure,
  danger,
  onClose,
  onSubmit,
  children,
}: {
  title: string;
  action: string;
  busy: boolean;
  failure: string | null;
  danger?: boolean;
  onClose: () => void;
  onSubmit: () => void;
  children: ReactNode;
}) {
  return (
    <Modal
      variant="drawer"
      open
      onClose={onClose}
      title={title}
      busy={busy}
      onSubmit={onSubmit}
      footer={
        <>
          <button type="button" className="btn btn--secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className={`btn ${danger ? "btn--danger" : "btn--primary"}`} disabled={busy}>
            {busy ? "Saving…" : action}
          </button>
        </>
      }
    >
      {failure ? (
        <div style={{ marginBlockEnd: 16 }}>
          <Alert tone="danger">{failure}</Alert>
        </div>
      ) : null}
      <div className="stack">{children}</div>
    </Modal>
  );
}

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setFailure(null);
    try {
      await fn();
    } catch (e) {
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, failure, errors, setErrors, setFailure, run };
}

function ReasonDialog(props: {
  title: string;
  intro: string;
  action: string;
  danger?: boolean;
  onClose: () => void;
  send: (reason: string) => Promise<unknown>;
  onDone: () => void;
}) {
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={props.title}
      action={props.action}
      danger={props.danger}
      busy={f.busy}
      failure={f.failure}
      onClose={props.onClose}
      onSubmit={() => {
        if (reason.trim().length < 3)
          return f.setErrors({ reason: "Give a reason of at least 3 characters." });
        void f.run(async () => {
          await props.send(reason.trim());
          props.onDone();
        });
      }}
    >
      <p>{props.intro}</p>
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

function EditDialog({
  s,
  version,
  onClose,
  onDone,
}: {
  s: StudentDetail;
  version: number;
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [v, setV] = useState({
    firstName: s.firstName,
    lastName: s.lastName,
    dateOfBirth: s.dateOfBirth ?? "",
    gender: s.gender ?? "",
    nationality: s.nationality ?? "",
    phone: s.phone ?? "",
    email: s.email ?? "",
    address: s.address ?? "",
    notes: s.notes ?? "",
  });
  const f = useSubmit();
  const set = (k: keyof typeof v, val: string) => setV((x) => ({ ...x, [k]: val }));
  const text = (k: keyof typeof v, label: string, max: number, type = "text") => (
    <Field label={label} optional={k !== "firstName" && k !== "lastName"} error={f.errors[k]}>
      {(p) => (
        <input
          {...p}
          className="input"
          type={type}
          value={v[k]}
          onChange={(e) => set(k, e.target.value)}
          maxLength={max}
        />
      )}
    </Field>
  );
  return (
    <FormDrawer
      title={`Edit ${s.fullName}`}
      action="Save changes"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!v.firstName.trim()) e.firstName = "Enter the first name.";
        if (!v.lastName.trim()) e.lastName = "Enter the family name.";
        if (v.phone && !PHONE.test(cleanPhone(v.phone)))
          e.phone = "Use international format, e.g. +971 50 123 4567.";
        if (v.email && !EMAIL.test(v.email)) e.email = "Enter a valid email address, or leave it empty.";
        f.setErrors(e);
        if (Object.keys(e).length) return;
        void f.run(async () => {
          await api(`/students/${s.id}`, {
            method: "PATCH",
            version,
            body: {
              firstName: v.firstName.trim(),
              lastName: v.lastName.trim(),
              dateOfBirth: opt(v.dateOfBirth),
              gender: v.gender || null,
              nationality: opt(v.nationality),
              phone: opt(v.phone),
              email: opt(v.email),
              address: opt(v.address),
              notes: opt(v.notes),
            },
          });
          onDone("Student details saved");
        });
      }}
    >
      <div className="grid-2">
        {text("firstName", "First name", 80)}
        {text("lastName", "Family name", 80)}
      </div>
      <div className="grid-2">
        {text("dateOfBirth", "Date of birth", 10, "date")}
        <Field label="Gender" optional>
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.gender}
              onChange={(e) => set("gender", e.target.value)}
            >
              <option value="">Not recorded</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
            </select>
          )}
        </Field>
      </div>
      <div className="grid-2">
        {text("phone", "Phone", 24, "tel")}
        {text("email", "Email", 254, "email")}
      </div>
      {text("nationality", "Nationality", 80)}
      {text("address", "Address", 300)}
      <Field label="Notes" optional help="Not for medical information." error={f.errors.notes}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={3}
            value={v.notes}
            onChange={(e) => set("notes", e.target.value)}
            maxLength={2000}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function ConsentDialog({
  s,
  links,
  version,
  onClose,
  onDone,
}: {
  s: StudentDetail;
  links: GuardianLink[];
  version: number;
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [guardianId, setGuardianId] = useState(
    links.find((l) => l.isPrimary)?.guardianId ?? links[0]?.guardianId ?? "",
  );
  const f = useSubmit();
  return (
    <FormDrawer
      title="Record guardian consent"
      action="Record consent"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/students/${s.id}/consent`, { method: "POST", body: { guardianId }, version });
          onDone("Consent recorded");
        })
      }
    >
      <p>
        Confirm that this guardian agreed to the academy keeping {s.firstName}&apos;s information. Your name
        and the time are recorded.
      </p>
      <Field label="Guardian who gave consent">
        {(p) => (
          <select
            {...p}
            className="select"
            value={guardianId}
            onChange={(e) => setGuardianId(e.target.value)}
          >
            {links.map((l) => (
              <option key={l.guardianId} value={l.guardianId}>
                {l.guardian.fullName} ({l.relationship})
              </option>
            ))}
          </select>
        )}
      </Field>
    </FormDrawer>
  );
}

function GuardianDialog({
  s,
  onClose,
  onDone,
}: {
  s: StudentDetail;
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [v, setV] = useState({ fullName: "", phone: "", email: "", relationship: "" });
  const [flags, setFlags] = useState({
    isPrimary: !s.guardians.some((l) => !l.endedAt && l.isPrimary),
    isBilling: false,
    isEmergency: true,
    canPickup: true,
  });
  const [search, setSearch] = useState("");
  const [found, setFound] = useState<GuardianInfo[] | null>(null);
  const [picked, setPicked] = useState("");
  const f = useSubmit();

  async function find() {
    const term = search.trim();
    if (term.length < 2) return;
    const isPhone = PHONE.test(cleanPhone(term));
    try {
      const r = await api<{ data: GuardianInfo[] }>(
        `/guardians?${isPhone ? `phone=${encodeURIComponent(cleanPhone(term))}` : `q=${encodeURIComponent(term)}`}`,
      );
      setFound(r.data.data);
      setPicked(r.data.data[0]?.id ?? "");
    } catch (e) {
      f.setFailure(errorMessage(e));
    }
  }

  return (
    <FormDrawer
      title={`Add a guardian for ${s.firstName}`}
      action="Add guardian"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (v.relationship.trim().length < 2) e.relationship = "Enter the relationship, e.g. Mother.";
        if (mode === "new") {
          if (v.fullName.trim().length < 2) e["guardian.fullName"] = "Enter the full name.";
          if (!PHONE.test(cleanPhone(v.phone)))
            e["guardian.phone"] = "Use international format, e.g. +971 50 123 4567.";
          if (v.email && !EMAIL.test(v.email))
            e["guardian.email"] = "Enter a valid email address, or leave it empty.";
        } else if (!picked) e.guardianId = "Search and choose the guardian.";
        f.setErrors(e);
        if (Object.keys(e).length) return;
        void f.run(async () => {
          await api(`/students/${s.id}/guardians`, {
            method: "POST",
            body: {
              relationship: v.relationship.trim(),
              ...flags,
              ...(mode === "new"
                ? {
                    guardian: {
                      fullName: v.fullName.trim(),
                      phone: cleanPhone(v.phone),
                      email: opt(v.email),
                    },
                  }
                : { guardianId: picked }),
            },
          });
          onDone("Guardian added");
        });
      }}
    >
      <div className="segmented" role="group" aria-label="Guardian">
        <button type="button" aria-pressed={mode === "new"} onClick={() => setMode("new")}>
          New guardian
        </button>
        <button type="button" aria-pressed={mode === "existing"} onClick={() => setMode("existing")}>
          Existing (sibling&apos;s) guardian
        </button>
      </div>
      {mode === "new" ? (
        <>
          <Field label="Full name" error={f.errors["guardian.fullName"]}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={v.fullName}
                onChange={(e) => setV({ ...v, fullName: e.target.value })}
                maxLength={160}
                autoComplete="off"
              />
            )}
          </Field>
          <div className="grid-2">
            <Field label="Mobile" error={f.errors["guardian.phone"]}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="tel"
                  placeholder="+971 50 123 4567"
                  value={v.phone}
                  onChange={(e) => setV({ ...v, phone: e.target.value })}
                  maxLength={24}
                />
              )}
            </Field>
            <Field label="Email" optional error={f.errors["guardian.email"]}>
              {(p) => (
                <input
                  {...p}
                  className="input"
                  type="email"
                  value={v.email}
                  onChange={(e) => setV({ ...v, email: e.target.value })}
                  maxLength={254}
                />
              )}
            </Field>
          </div>
        </>
      ) : (
        <>
          <Field
            label="Mobile number or name"
            help="Guardians of students at your branches."
            error={f.errors.guardianId}
          >
            {(p) => (
              <div className="input-group" style={{ display: "flex", gap: 8 }}>
                <input
                  {...p}
                  className="input"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void find();
                    }
                  }}
                />
                <button type="button" className="btn btn--secondary" onClick={() => void find()}>
                  <Icon name="search" /> Find
                </button>
              </div>
            )}
          </Field>
          {found === null ? null : found.length === 0 ? (
            <p className="subtle">No guardian found. Check the number, or add a new guardian.</p>
          ) : (
            <fieldset className="fieldset">
              <legend>Choose the guardian</legend>
              {found.map((g) => (
                <label key={g.id} className="check" style={{ display: "flex" }}>
                  <input
                    type="radio"
                    name="guardian"
                    checked={picked === g.id}
                    onChange={() => setPicked(g.id)}
                  />{" "}
                  {g.fullName} · {g.phone}
                </label>
              ))}
            </fieldset>
          )}
        </>
      )}
      <Field label="Relationship to the student" error={f.errors.relationship}>
        {(p) => (
          <input
            {...p}
            className="input"
            placeholder="e.g. Mother"
            value={v.relationship}
            onChange={(e) => setV({ ...v, relationship: e.target.value })}
            maxLength={40}
          />
        )}
      </Field>
      <fieldset className="fieldset">
        <legend>This guardian</legend>
        {(
          [
            ["isPrimary", "Is the primary contact"],
            ["isBilling", "Receives invoices"],
            ["isEmergency", "Is an emergency contact"],
            ["canPickup", "May collect the student"],
          ] as const
        ).map(([k, label]) => (
          <label key={k} className="check" style={{ display: "flex" }}>
            <input
              type="checkbox"
              checked={flags[k]}
              onChange={(e) => setFlags({ ...flags, [k]: e.target.checked })}
            />{" "}
            {label}
          </label>
        ))}
      </fieldset>
    </FormDrawer>
  );
}

function ContactDialog({
  studentId,
  onClose,
  onDone,
}: {
  studentId: string;
  onClose: () => void;
  onDone: (m: string) => void;
}) {
  const [v, setV] = useState({ name: "", relationship: "", phone: "" });
  const f = useSubmit();
  return (
    <FormDrawer
      title="Add emergency contact"
      action="Add contact"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (v.name.trim().length < 2) e.name = "Enter the name.";
        if (v.relationship.trim().length < 2) e.relationship = "Enter the relationship, e.g. Aunt.";
        if (!PHONE.test(cleanPhone(v.phone))) e.phone = "Use international format, e.g. +971 50 123 4567.";
        f.setErrors(e);
        if (Object.keys(e).length) return;
        void f.run(async () => {
          await api(`/students/${studentId}/emergency-contacts`, {
            method: "POST",
            body: { name: v.name.trim(), relationship: v.relationship.trim(), phone: cleanPhone(v.phone) },
          });
          onDone("Emergency contact added");
        });
      }}
    >
      <Field label="Name" error={f.errors.name}>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            maxLength={160}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Relationship" error={f.errors.relationship}>
          {(p) => (
            <input
              {...p}
              className="input"
              value={v.relationship}
              onChange={(e) => setV({ ...v, relationship: e.target.value })}
              maxLength={40}
            />
          )}
        </Field>
        <Field label="Mobile" error={f.errors.phone}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="tel"
              placeholder="+971 50 123 4567"
              value={v.phone}
              onChange={(e) => setV({ ...v, phone: e.target.value })}
              maxLength={24}
            />
          )}
        </Field>
      </div>
    </FormDrawer>
  );
}

function MedicalDialog({
  studentId,
  m,
  onClose,
  onDone,
}: {
  studentId: string;
  m: Medical;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    conditions: m.conditions ?? "",
    allergies: m.allergies ?? "",
    medication: m.medication ?? "",
    notes: m.notes ?? "",
  });
  const f = useSubmit();
  const area = (k: keyof typeof v, label: string, help?: string) => (
    <Field label={label} optional help={help}>
      {(p) => (
        <textarea
          {...p}
          className="textarea"
          rows={2}
          value={v[k]}
          onChange={(e) => setV({ ...v, [k]: e.target.value })}
          maxLength={2000}
        />
      )}
    </Field>
  );
  return (
    <FormDrawer
      title="Medical and safety information"
      action="Save"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() =>
        void f.run(async () => {
          await api(`/students/${studentId}/medical`, {
            method: "PUT",
            version: m.version,
            body: {
              conditions: opt(v.conditions),
              allergies: opt(v.allergies),
              medication: opt(v.medication),
              notes: opt(v.notes),
            },
          });
          onDone("Medical information saved");
        })
      }
    >
      <p className="help">
        Only staff with medical access can see this. Changes are logged without the details.
      </p>
      {area("conditions", "Conditions", "e.g. asthma, epilepsy")}
      {area("allergies", "Allergies")}
      {area("medication", "Medication", "What, and where it is kept")}
      {area("notes", "What coaches should do")}
    </FormDrawer>
  );
}
