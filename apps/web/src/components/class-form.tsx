"use client";
import { Alert, Field } from "@redbelt/ui";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import { formatDay, WEEKDAYS } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { ClassCoach, ClassInfo, Clash, Facility, Programme, StaffRow } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";

export const slotText = (c: Pick<ClassInfo, "schedules">) =>
  c.schedules
    .filter((s) => s.validTo === null || s.validTo >= new Date().toISOString().slice(0, 10))
    .map((s) => `${WEEKDAYS[s.weekday]!.slice(0, 3)} ${s.startTime}–${s.endTime}`)
    .join(", ");

/** Lists clashes from a 409 SCHEDULE_CONFLICT so the user can see which dates to fix. */
export function clashesOf(e: unknown): Clash[] | null {
  if (e instanceof ApiError && e.code === "SCHEDULE_CONFLICT")
    return (e.problem.extensions?.conflicts as Clash[] | undefined) ?? [];
  return null;
}

export function ClashList({ clashes }: { clashes: Clash[] }) {
  return (
    <Alert tone="danger" title="These sessions clash with other bookings">
      <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
        {clashes.map((c, i) => (
          <li key={i}>
            {formatDay(c.date)}
            {c.startTime ? ` ${c.startTime}–${c.endTime}` : ""}: {c.reasons.join("; ")}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/** Pick coaches from the people currently assigned to the branch. */
export function CoachPicker({
  branchId,
  value,
  onChange,
}: {
  branchId: string;
  value: ClassCoach[];
  onChange: (v: ClassCoach[]) => void;
}) {
  const { can } = useSession();
  const allowed = branchId && can("employee.read", branchId);
  const staff = useApi<{ data: StaffRow[] }>(allowed ? `/branches/${branchId}/staff` : null);
  if (!branchId) return <p className="subtle">Choose a branch to pick coaches.</p>;
  if (!allowed)
    return <p className="subtle">You cannot see the staff list here; a manager can add coaches later.</p>;
  const people = (staff.data?.data ?? []).filter((r) => r.employee.status === "active");
  if (staff.loading) return <p className="subtle">Loading staff…</p>;
  if (!people.length)
    return <p className="subtle">Nobody is assigned to this branch yet (see the branch's Staff tab).</p>;
  return (
    <fieldset className="fieldset">
      <legend className="label">Coaches</legend>
      {people.map((r) => {
        const picked = value.find((c) => c.employeeId === r.employee.id);
        return (
          <div
            key={r.employee.id}
            style={{ display: "flex", gap: 12, alignItems: "center", paddingBlock: 4 }}
          >
            <label className="check" style={{ flex: 1 }}>
              <input
                type="checkbox"
                checked={!!picked}
                onChange={(e) =>
                  onChange(
                    e.target.checked
                      ? [
                          ...value,
                          {
                            employeeId: r.employee.id,
                            fullName: r.employee.fullName,
                            role: value.some((c) => c.role === "lead") ? "assistant" : "lead",
                          },
                        ]
                      : value.filter((c) => c.employeeId !== r.employee.id),
                  )
                }
              />
              <span>
                {r.employee.fullName} <span className="cell-sub">· {r.position}</span>
              </span>
            </label>
            {picked ? (
              <select
                className="select"
                style={{ width: "auto" }}
                aria-label={`Role of ${r.employee.fullName}`}
                value={picked.role}
                onChange={(e) =>
                  onChange(
                    value.map((c) =>
                      c.employeeId === r.employee.id
                        ? { ...c, role: e.target.value as ClassCoach["role"] }
                        : c,
                    ),
                  )
                }
              >
                <option value="lead">Lead</option>
                <option value="assistant">Assistant</option>
              </select>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}

/** Create a class, or edit its name, facility and capacity. */
export function ClassForm({
  cls,
  branches,
  onClose,
  onDone,
}: {
  cls?: ClassInfo;
  branches: { id: string; name: string }[];
  onClose: () => void;
  onDone: (c: ClassInfo) => void;
}) {
  const [v, setV] = useState({
    branchId: cls?.branchId ?? (branches.length === 1 ? branches[0]!.id : ""),
    programmeId: cls?.programmeId ?? "",
    name: cls?.name ?? "",
    facilityId: cls?.facilityId ?? "",
    capacity: cls?.capacity.toString() ?? "",
  });
  const [coaches, setCoaches] = useState<ClassCoach[]>([]);
  const [clashes, setClashes] = useState<Clash[] | null>(null);
  const set = (p: Partial<typeof v>) => setV((s) => ({ ...s, ...p }));
  const f = useSubmit();
  const programmes = useApi<{ data: Programme[] }>(v.branchId ? `/programmes?branchId=${v.branchId}` : null);
  const facilities = useApi<{ data: Facility[] }>(v.branchId ? `/facilities?branchId=${v.branchId}` : null);

  return (
    <FormDrawer
      title={cls ? `Edit ${cls.name}` : "Add class"}
      action={cls ? "Save" : "Create class"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!cls && !v.branchId) errs.branchId = "Choose a branch.";
        if (!cls && !v.programmeId) errs.programmeId = "Choose the programme this class teaches.";
        if (v.name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        if (!/^\d{1,4}$/.test(v.capacity.trim()) || Number(v.capacity) < 1)
          errs.capacity = "Enter how many students fit, from 1.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        setClashes(null);
        void f.run(async () => {
          try {
            const common = {
              name: v.name.trim(),
              facilityId: v.facilityId || null,
              capacity: Number(v.capacity),
            };
            const r = cls
              ? await api<ClassInfo>(`/classes/${cls.id}`, {
                  method: "PATCH",
                  body: common,
                  version: cls.version,
                })
              : await api<ClassInfo>("/classes", {
                  method: "POST",
                  body: {
                    ...common,
                    branchId: v.branchId,
                    programmeId: v.programmeId,
                    coaches: coaches.map(({ employeeId, role }) => ({ employeeId, role })),
                  },
                });
            onDone(r.data);
          } catch (e) {
            const c = clashesOf(e);
            if (!c) throw e;
            setClashes(c);
          }
        });
      }}
    >
      {clashes ? <ClashList clashes={clashes} /> : null}
      {cls ? null : (
        <>
          <Field label="Branch" error={f.errors.branchId}>
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.branchId}
                onChange={(e) => {
                  set({ branchId: e.target.value, programmeId: "", facilityId: "" });
                  setCoaches([]);
                }}
              >
                <option value="">Choose…</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field
            label="Programme"
            error={f.errors.programmeId}
            help={
              v.branchId && programmes.data && !programmes.data.data.length
                ? "This branch has no programmes yet: add one under Programmes first."
                : undefined
            }
          >
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.programmeId}
                disabled={!v.branchId}
                onChange={(e) => {
                  const prog = programmes.data?.data.find((x) => x.id === e.target.value);
                  set({ programmeId: e.target.value, name: v.name || prog?.name || "" });
                }}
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
        </>
      )}
      <Field label="Class name" error={f.errors.name} help="For example Kids Karate – Monday evening.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.name}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={120}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Facility" optional error={f.errors.facilityId}>
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.facilityId}
              disabled={!v.branchId}
              onChange={(e) => set({ facilityId: e.target.value })}
            >
              <option value="">Not set</option>
              {(facilities.data?.data ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Places" error={f.errors.capacity} help="Most students per session.">
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="numeric"
              value={v.capacity}
              onChange={(e) => set({ capacity: e.target.value })}
            />
          )}
        </Field>
      </div>
      {cls ? (
        v.facilityId !== (cls.facilityId ?? "") ? (
          <p className="cell-sub">Upcoming sessions move to the new facility too.</p>
        ) : null
      ) : (
        <CoachPicker branchId={v.branchId} value={coaches} onChange={setCoaches} />
      )}
    </FormDrawer>
  );
}
