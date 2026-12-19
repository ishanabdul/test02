"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useState } from "react";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Branch, Facility } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";

/** Rooms, mats and courts at one branch (classes are held in them). */
export function BranchFacilities({ branch }: { branch: Branch }) {
  const { can } = useSession();
  const toast = useToast();
  const q = useApi<{ data: Facility[] }>(`/facilities?branchId=${branch.id}&status=all`);
  const [editing, setEditing] = useState<Facility | "new" | null>(null);
  const canEdit = can("facility.write", branch.id) && branch.isActive;
  const rows = q.data?.data ?? [];

  return (
    <section className="card" aria-labelledby="sec-facilities">
      <div className="card__head">
        <h2 className="card__title" id="sec-facilities">
          Facilities
        </h2>
        <span className="spacer" />
        {canEdit ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing("new")}>
            <Icon name="plus" /> Add facility
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : !q.loading && rows.length === 0 ? (
        <EmptyState icon="building-2" title="No facilities yet">
          Add the rooms, mats or courts where classes are held, so the timetable can prevent double-booking.
        </EmptyState>
      ) : (
        <ul className="list">
          {rows.map((f) => (
            <li key={f.id}>
              <div style={{ flex: 1 }}>
                <strong>{f.name}</strong> {f.isActive ? null : <Badge>Retired</Badge>}
                <div className="cell-sub">
                  {[f.kind, f.capacity ? `up to ${f.capacity} people` : null].filter(Boolean).join(" · ") ||
                    "—"}
                </div>
              </div>
              {canEdit ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(f)}>
                  Edit<span className="sr-only"> {f.name}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {editing ? (
        <FacilityDialog
          branchId={branch.id}
          facility={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onDone={(msg) => {
            toast(msg);
            setEditing(null);
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}

function FacilityDialog({
  branchId,
  facility,
  onClose,
  onDone,
}: {
  branchId: string;
  facility?: Facility;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    name: facility?.name ?? "",
    kind: facility?.kind ?? "",
    capacity: facility?.capacity?.toString() ?? "",
    isActive: facility?.isActive ?? true,
  });
  const f = useSubmit();
  return (
    <FormDrawer
      title={facility ? `Edit ${facility.name}` : "Add facility"}
      action={facility ? "Save" : "Add facility"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (v.name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        if (v.capacity.trim() && !/^\d{1,5}$/.test(v.capacity.trim()))
          errs.capacity = "Enter a whole number.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        const body = {
          name: v.name.trim(),
          kind: v.kind.trim() || null,
          capacity: v.capacity.trim() ? Number(v.capacity) : null,
        };
        void f.run(async () => {
          if (facility)
            await api(`/facilities/${facility.id}`, {
              method: "PATCH",
              body: { ...body, isActive: v.isActive },
              version: facility.version,
            });
          else await api("/facilities", { method: "POST", body: { ...body, branchId } });
          onDone(`${body.name} ${facility ? "saved" : "added"}`);
        });
      }}
    >
      <Field label="Name" error={f.errors.name} help="For example Main hall or Court 1.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
            maxLength={80}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Type" optional error={f.errors.kind} help="Mat, court, hall…">
          {(p) => (
            <input
              {...p}
              className="input"
              value={v.kind}
              onChange={(e) => setV({ ...v, kind: e.target.value })}
              maxLength={40}
            />
          )}
        </Field>
        <Field label="Capacity" optional error={f.errors.capacity}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="numeric"
              value={v.capacity}
              onChange={(e) => setV({ ...v, capacity: e.target.value })}
            />
          )}
        </Field>
      </div>
      {facility ? (
        <label className="check">
          <input
            type="checkbox"
            checked={v.isActive}
            onChange={(e) => setV({ ...v, isActive: e.target.checked })}
          />
          <span>In use (untick to retire it; classes must be moved first)</span>
        </label>
      ) : null}
    </FormDrawer>
  );
}
