"use client";
import { Alert, Field, Icon, useToast } from "@redbelt/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, ApiError, errorMessage } from "@/lib/api";
import { formatDate, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { DuplicateMatch, Student } from "@/lib/types";

interface Form {
  registeredBranchId: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: "" | "female" | "male";
  nationality: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  addGuardian: boolean;
  guardianName: string;
  guardianPhone: string;
  guardianRelationship: string;
  guardianEmail: string;
  consent: boolean;
}

const PHONE = /^\+[1-9][0-9]{6,14}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const cleanPhone = (v: string) => v.replace(/[\s()-]/g, "");
const opt = (s: string) => (s.trim() ? s.trim() : null);

export default function RegisterStudentPage() {
  const { branches, can, branchName } = useSession();
  const router = useRouter();
  const toast = useToast();
  const placeable = branches.filter((b) => b.isActive && can("student.write", b.id));
  const [form, setForm] = useState<Form>({
    registeredBranchId: placeable.length === 1 ? (placeable[0]?.id ?? "") : "",
    firstName: "",
    lastName: "",
    dateOfBirth: "",
    gender: "",
    nationality: "",
    phone: "",
    email: "",
    address: "",
    notes: "",
    addGuardian: true,
    guardianName: "",
    guardianPhone: "",
    guardianRelationship: "",
    guardianEmail: "",
    consent: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [dupes, setDupes] = useState<{ matches: DuplicateMatch[]; hidden: number; detail: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!form.registeredBranchId) e.registeredBranchId = "Choose the branch the student registers at.";
    if (!form.firstName.trim()) e.firstName = "Enter the first name.";
    if (!form.lastName.trim()) e.lastName = "Enter the family name.";
    if (form.dateOfBirth && form.dateOfBirth > todayIso())
      e.dateOfBirth = "The date of birth is in the future.";
    if (form.phone && !PHONE.test(cleanPhone(form.phone)))
      e.phone = "Use international format, e.g. +971 50 123 4567, or leave it empty.";
    if (form.email && !EMAIL.test(form.email)) e.email = "Enter a valid email address, or leave it empty.";
    if (form.addGuardian) {
      if (form.guardianName.trim().length < 2) e["guardian.fullName"] = "Enter the guardian's full name.";
      if (!PHONE.test(cleanPhone(form.guardianPhone)))
        e["guardian.phone"] = "Use international format, e.g. +971 50 123 4567.";
      if (form.guardianRelationship.trim().length < 2)
        e.relationship = "Enter the relationship, e.g. Mother.";
      if (form.guardianEmail && !EMAIL.test(form.guardianEmail))
        e["guardian.email"] = "Enter a valid email address, or leave it empty.";
    }
    return e;
  }

  async function submit(confirmNotDuplicate: boolean) {
    const errs = validate();
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    let created: Student | null = null;
    let step: "guardian" | "consent" = "guardian";
    try {
      const r = await api<Student>("/students", {
        method: "POST",
        body: {
          registeredBranchId: form.registeredBranchId,
          firstName: form.firstName.trim(),
          lastName: form.lastName.trim(),
          dateOfBirth: opt(form.dateOfBirth),
          gender: form.gender || null,
          nationality: opt(form.nationality),
          phone: opt(form.phone),
          email: opt(form.email),
          address: opt(form.address),
          notes: opt(form.notes),
          confirmNotDuplicate,
          ...(form.addGuardian ? { guardianPhoneHint: cleanPhone(form.guardianPhone) } : {}),
        },
      });
      created = r.data;
      if (form.addGuardian) {
        const link = await api<{ guardianId: string }>(`/students/${created.id}/guardians`, {
          method: "POST",
          body: {
            relationship: form.guardianRelationship.trim(),
            isPrimary: true,
            isBilling: true,
            isEmergency: true,
            canPickup: true,
            guardian: {
              fullName: form.guardianName.trim(),
              phone: cleanPhone(form.guardianPhone),
              email: opt(form.guardianEmail),
            },
          },
        });
        step = "consent";
        if (form.consent && r.version !== null)
          await api(`/students/${created.id}/consent`, {
            method: "POST",
            body: { guardianId: link.data.guardianId },
            version: r.version,
          });
      }
      toast(`${created.firstName} ${created.lastName} registered as ${created.studentNo}`);
      router.push(`/students/${created.id}`);
    } catch (e) {
      if (created) {
        // The student exists; finish the guardian on the profile instead of creating a second record.
        toast(
          step === "guardian"
            ? `${created.studentNo} registered, but the guardian was not saved: ${errorMessage(e)}`
            : `${created.studentNo} registered with the guardian, but consent was not recorded: ${errorMessage(e)}`,
          "danger",
        );
        router.push(`/students/${created.id}`);
        return;
      }
      if (e instanceof ApiError && e.code === "POSSIBLE_DUPLICATE") {
        const ext = e.problem.extensions ?? {};
        setDupes({
          matches: (ext.matches as DuplicateMatch[] | undefined) ?? [],
          hidden: Number(ext.hiddenMatches ?? 0),
          detail: e.problem.detail ?? "",
        });
      } else if (e instanceof ApiError && e.code === "VALIDATION_FAILED") setErrors(e.fieldErrors());
      else setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  if (placeable.length === 0)
    return (
      <div className="page">
        <Crumbs />
        <section className="card">
          <div className="card__body">
            <Alert tone="info">You cannot register students at any active branch.</Alert>
          </div>
        </section>
      </div>
    );

  return (
    <div className="page">
      <Crumbs />
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Register student</h1>
          <p className="page-desc">
            The student ID is given automatically. Classes and fees are added after registration.
          </p>
        </div>
      </div>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <div className="stack" style={{ maxWidth: 760 }}>
          {failure ? <Alert tone="danger">{failure}</Alert> : null}
          {dupes ? (
            <Alert tone="warning" title="This student may already be registered">
              {dupes.matches.length ? (
                <ul style={{ margin: "8px 0" }}>
                  {dupes.matches.map((m) => (
                    <li key={m.id}>
                      <Link href={`/students/${m.id}`} target="_blank">
                        {m.fullName}
                      </Link>{" "}
                      ({m.studentNo}, born {formatDate(m.dateOfBirth)}, {branchName(m.registeredBranchId)}
                      {m.status === "withdrawn" ? ", withdrawn" : ""})
                    </li>
                  ))}
                </ul>
              ) : null}
              <p style={{ margin: "8px 0" }}>{dupes.detail}</p>
              <button
                type="button"
                className="btn btn--secondary btn--sm"
                disabled={busy}
                onClick={() => void submit(true)}
              >
                This is a different person: register anyway
              </button>
            </Alert>
          ) : null}

          <section className="card" aria-labelledby="sec-student">
            <div className="card__head">
              <h2 className="card__title" id="sec-student">
                Student
              </h2>
            </div>
            <div className="card__body stack">
              <Field label="Branch" error={errors.registeredBranchId}>
                {(p) => (
                  <select
                    {...p}
                    className="select"
                    value={form.registeredBranchId}
                    onChange={(e) => set("registeredBranchId", e.target.value)}
                  >
                    <option value="">Choose a branch</option>
                    {placeable.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <div className="grid-2">
                <Field label="First name" error={errors.firstName}>
                  {(p) => (
                    <input
                      {...p}
                      className="input"
                      value={form.firstName}
                      onChange={(e) => set("firstName", e.target.value)}
                      maxLength={80}
                      autoComplete="off"
                    />
                  )}
                </Field>
                <Field label="Family name" error={errors.lastName}>
                  {(p) => (
                    <input
                      {...p}
                      className="input"
                      value={form.lastName}
                      onChange={(e) => set("lastName", e.target.value)}
                      maxLength={80}
                      autoComplete="off"
                    />
                  )}
                </Field>
              </div>
              <div className="grid-2">
                <Field
                  label="Date of birth"
                  optional
                  help="Used to spot duplicate records."
                  error={errors.dateOfBirth}
                >
                  {(p) => (
                    <input
                      {...p}
                      className="input"
                      type="date"
                      max={todayIso()}
                      value={form.dateOfBirth}
                      onChange={(e) => set("dateOfBirth", e.target.value)}
                    />
                  )}
                </Field>
                <Field label="Gender" optional error={errors.gender}>
                  {(p) => (
                    <select
                      {...p}
                      className="select"
                      value={form.gender}
                      onChange={(e) => set("gender", e.target.value as Form["gender"])}
                    >
                      <option value="">Not recorded</option>
                      <option value="female">Female</option>
                      <option value="male">Male</option>
                    </select>
                  )}
                </Field>
              </div>
              <div className="grid-2">
                <Field label="Student's phone" optional error={errors.phone}>
                  {(p) => (
                    <input
                      {...p}
                      className="input"
                      type="tel"
                      placeholder="+971 50 123 4567"
                      value={form.phone}
                      onChange={(e) => set("phone", e.target.value)}
                      maxLength={24}
                    />
                  )}
                </Field>
                <Field label="Student's email" optional error={errors.email}>
                  {(p) => (
                    <input
                      {...p}
                      className="input"
                      type="email"
                      value={form.email}
                      onChange={(e) => set("email", e.target.value)}
                      maxLength={254}
                    />
                  )}
                </Field>
              </div>
              <Field label="Nationality" optional error={errors.nationality}>
                {(p) => (
                  <input
                    {...p}
                    className="input"
                    value={form.nationality}
                    onChange={(e) => set("nationality", e.target.value)}
                    maxLength={80}
                  />
                )}
              </Field>
              <Field label="Address" optional error={errors.address}>
                {(p) => (
                  <input
                    {...p}
                    className="input"
                    value={form.address}
                    onChange={(e) => set("address", e.target.value)}
                    maxLength={300}
                  />
                )}
              </Field>
              <Field
                label="Notes"
                optional
                help="Not for medical information: add that on the profile, where access is restricted."
                error={errors.notes}
              >
                {(p) => (
                  <textarea
                    {...p}
                    className="textarea"
                    rows={3}
                    value={form.notes}
                    onChange={(e) => set("notes", e.target.value)}
                    maxLength={2000}
                  />
                )}
              </Field>
            </div>
          </section>

          <section className="card" aria-labelledby="sec-guardian">
            <div className="card__head">
              <h2 className="card__title" id="sec-guardian">
                Guardian
              </h2>
            </div>
            <div className="card__body stack">
              <label className="check">
                <input
                  type="checkbox"
                  checked={form.addGuardian}
                  onChange={(e) => set("addGuardian", e.target.checked)}
                />{" "}
                Add a parent or guardian now
              </label>
              {form.addGuardian ? (
                <>
                  <p className="help">
                    They become the primary, billing and emergency contact and may collect the student. To
                    link a sibling&apos;s existing guardian, register without one and add them from the
                    profile.
                  </p>
                  <div className="grid-2">
                    <Field label="Full name" error={errors["guardian.fullName"]}>
                      {(p) => (
                        <input
                          {...p}
                          className="input"
                          value={form.guardianName}
                          onChange={(e) => set("guardianName", e.target.value)}
                          maxLength={160}
                          autoComplete="off"
                        />
                      )}
                    </Field>
                    <Field label="Relationship" error={errors.relationship}>
                      {(p) => (
                        <input
                          {...p}
                          className="input"
                          placeholder="e.g. Mother"
                          value={form.guardianRelationship}
                          onChange={(e) => set("guardianRelationship", e.target.value)}
                          maxLength={40}
                        />
                      )}
                    </Field>
                  </div>
                  <div className="grid-2">
                    <Field label="Mobile" error={errors["guardian.phone"]}>
                      {(p) => (
                        <input
                          {...p}
                          className="input"
                          type="tel"
                          placeholder="+971 50 123 4567"
                          value={form.guardianPhone}
                          onChange={(e) => set("guardianPhone", e.target.value)}
                          maxLength={24}
                        />
                      )}
                    </Field>
                    <Field label="Email" optional error={errors["guardian.email"]}>
                      {(p) => (
                        <input
                          {...p}
                          className="input"
                          type="email"
                          value={form.guardianEmail}
                          onChange={(e) => set("guardianEmail", e.target.value)}
                          maxLength={254}
                        />
                      )}
                    </Field>
                  </div>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={form.consent}
                      onChange={(e) => set("consent", e.target.checked)}
                    />{" "}
                    This guardian has given consent for the academy to keep the student&apos;s information
                  </label>
                </>
              ) : null}
            </div>
          </section>

          <div className="page-actions">
            <Link className="btn btn--secondary" href="/students">
              Cancel
            </Link>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              <Icon name="user-plus" /> {busy ? "Registering…" : "Register student"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

function Crumbs() {
  return (
    <nav className="breadcrumbs" aria-label="Breadcrumb">
      <Link href="/students">Students</Link>
      <Icon name="chevron-right" />
      <span aria-current="page">Register</span>
    </nav>
  );
}
