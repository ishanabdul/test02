"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, SkeletonRows, useToast } from "@redbelt/ui";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Activity, AgeGroup, Programme } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Status = "active" | "inactive" | "all";

export default function ProgrammesPage() {
  const { branches, branchName, can } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<Status>("active");
  const [branchId, setBranchId] = useState("");
  const list = useApi<{ data: Programme[] }>(
    `/programmes?status=${status}${branchId ? `&branchId=${branchId}` : ""}`,
  );
  const acts = useApi<{ data: Activity[] }>("/activities?status=all");
  const ages = useApi<{ data: AgeGroup[] }>("/age-groups?status=all");
  const [editing, setEditing] = useState<Programme | "new" | null>(null);

  const writable = branches.filter((b) => b.isActive && can("programme.write", b.id));
  const activityName = new Map((acts.data?.data ?? []).map((a) => [a.id, a.name]));
  const levelName = new Map((acts.data?.data ?? []).flatMap((a) => a.levels.map((l) => [l.id, l.name])));
  const ageName = new Map((ages.data?.data ?? []).map((g) => [g.id, g.name]));
  const rows = list.data?.data ?? [];

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Programmes</h1>
          <p className="page-desc">
            What each branch offers: an activity, optionally for one level and age group. Classes are
            scheduled from programmes.
          </p>
        </div>
        {writable.length ? (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={() => setEditing("new")}>
              <Icon name="plus" /> Add programme
            </button>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Status">
            {(["active", "inactive", "all"] as Status[]).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === "all" ? "All" : s === "active" ? "Active" : "Inactive"}
              </button>
            ))}
          </div>
          {branches.length > 1 ? (
            <select
              className="select"
              aria-label="Branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
              <option value="">All my branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState
            icon="package"
            title={status === "inactive" ? "No inactive programmes" : "No programmes yet"}
          >
            {writable.length
              ? "Add a programme to say what a branch offers, for example Kids Karate."
              : "Programmes added by a manager will appear here."}
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Programme</th>
                  <th>Branch</th>
                  <th className="hide-mobile">Level</th>
                  <th className="hide-mobile">Age group</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={6} rows={3} />
                ) : (
                  rows.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="cell-sub">{activityName.get(p.activityId) ?? "…"}</div>
                      </td>
                      <td>{branchName(p.branchId)}</td>
                      <td className="hide-mobile">
                        {p.levelId ? levelName.get(p.levelId) : <span className="subtle">Any</span>}
                      </td>
                      <td className="hide-mobile">
                        {p.ageGroupId ? ageName.get(p.ageGroupId) : <span className="subtle">Any</span>}
                      </td>
                      <td>{p.isActive ? <Badge tone="success">Active</Badge> : <Badge>Inactive</Badge>}</td>
                      <td className="nowrap">
                        {can("programme.write", p.branchId) ? (
                          <button
                            type="button"
                            className="btn btn--ghost btn--sm"
                            onClick={() => setEditing(p)}
                          >
                            Edit<span className="sr-only"> {p.name}</span>
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {editing ? (
        <ProgrammeDialog
          programme={editing === "new" ? undefined : editing}
          branches={writable}
          activities={acts.data?.data ?? []}
          ageGroups={ages.data?.data ?? []}
          onClose={() => setEditing(null)}
          onDone={(msg) => {
            toast(msg);
            setEditing(null);
            list.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function ProgrammeDialog({
  programme,
  branches,
  activities,
  ageGroups,
  onClose,
  onDone,
}: {
  programme?: Programme;
  branches: { id: string; name: string }[];
  activities: Activity[];
  ageGroups: AgeGroup[];
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    branchId: programme?.branchId ?? (branches.length === 1 ? branches[0]!.id : ""),
    activityId: programme?.activityId ?? "",
    levelId: programme?.levelId ?? "",
    ageGroupId: programme?.ageGroupId ?? "",
    name: programme?.name ?? "",
    description: programme?.description ?? "",
    isActive: programme?.isActive ?? true,
  });
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }));
  const f = useSubmit();
  const activity = activities.find((a) => a.id === v.activityId);
  // Offer only items still in use, plus whatever this programme already points at.
  const levels = (activity?.levels ?? []).filter((l) => l.isActive || l.id === programme?.levelId);
  const groups = ageGroups.filter((g) => g.isActive || g.id === programme?.ageGroupId);

  return (
    <FormDrawer
      title={programme ? `Edit ${programme.name}` : "Add programme"}
      action={programme ? "Save" : "Add programme"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!programme && !v.branchId) errs.branchId = "Choose the branch that offers it.";
        if (!programme && !v.activityId) errs.activityId = "Choose an activity.";
        if (v.name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        const common = {
          name: v.name.trim(),
          description: v.description.trim() || null,
          levelId: v.levelId || null,
          ageGroupId: v.ageGroupId || null,
        };
        void f.run(async () => {
          if (programme)
            await api(`/programmes/${programme.id}`, {
              method: "PATCH",
              body: { ...common, isActive: v.isActive },
              version: programme.version,
            });
          else
            await api("/programmes", {
              method: "POST",
              body: { ...common, branchId: v.branchId, activityId: v.activityId },
            });
          onDone(`${v.name.trim()} ${programme ? "saved" : "added"}`);
        });
      }}
    >
      {programme ? null : (
        <>
          <Field label="Branch" error={f.errors.branchId}>
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.branchId}
                onChange={(e) => set({ branchId: e.target.value })}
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
          <Field label="Activity" error={f.errors.activityId}>
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.activityId}
                onChange={(e) => set({ activityId: e.target.value, levelId: "" })}
              >
                <option value="">Choose…</option>
                {activities
                  .filter((a) => a.isActive)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        </>
      )}
      <Field label="Name" error={f.errors.name} help="What parents will see, for example Kids Karate.">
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
        <Field label="Level" optional error={f.errors.levelId}>
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.levelId}
              disabled={!activity}
              onChange={(e) => set({ levelId: e.target.value })}
            >
              <option value="">Any level</option>
              {levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label="Age group" optional error={f.errors.ageGroupId}>
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.ageGroupId}
              onChange={(e) => set({ ageGroupId: e.target.value })}
            >
              <option value="">Any age</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <Field label="Description" optional error={f.errors.description}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={3}
            value={v.description}
            onChange={(e) => set({ description: e.target.value })}
            maxLength={1000}
          />
        )}
      </Field>
      {programme ? (
        <label className="check">
          <input type="checkbox" checked={v.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
          <span>Offered (untick to stop offering it; its history is kept)</span>
        </label>
      ) : null}
    </FormDrawer>
  );
}
