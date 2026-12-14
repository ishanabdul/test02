"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, SkeletonRows, useToast } from "@redbelt/ui";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { useSession } from "@/lib/session";
import type { Activity, AgeGroup, Level } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Dialog =
  | { kind: "activity"; activity?: Activity }
  | { kind: "level"; activity: Activity; level?: Level }
  | { kind: "age"; group?: AgeGroup };

const ageRange = (g: AgeGroup) =>
  g.minAge === null && g.maxAge === null
    ? "Any age"
    : g.minAge === null
      ? `Up to ${g.maxAge}`
      : g.maxAge === null
        ? `${g.minAge} and over`
        : `${g.minAge} to ${g.maxAge}`;

export default function ActivitiesPage() {
  const { canOrgWide } = useSession();
  const toast = useToast();
  const [showAll, setShowAll] = useState(false);
  const status = showAll ? "all" : "active";
  const acts = useApi<{ data: Activity[] }>(`/activities?status=${status}`);
  const ages = useApi<{ data: AgeGroup[] }>(`/age-groups?status=${status}`);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const canEdit = canOrgWide("programme.write");

  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    acts.reload();
    ages.reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Activities and levels</h1>
          <p className="page-desc">
            The sports and arts the academy teaches, their levels (for example belts) in order, and age
            groups. Shared by every branch.
            {canEdit ? "" : " Only organisation-wide managers can change them."}
          </p>
        </div>
        <div className="page-actions">
          <div className="segmented" role="group" aria-label="Show">
            <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
              In use
            </button>
            <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>
              Include retired
            </button>
          </div>
          {canEdit ? (
            <button
              type="button"
              className="btn btn--primary"
              onClick={() => setDialog({ kind: "activity" })}
            >
              <Icon name="plus" /> Add activity
            </button>
          ) : null}
        </div>
      </div>

      {acts.error ? (
        <ErrorState message={acts.error} onRetry={acts.reload} />
      ) : acts.loading && !acts.data ? (
        <section className="card">
          <table className="table">
            <tbody>
              <SkeletonRows columns={2} rows={4} />
            </tbody>
          </table>
        </section>
      ) : (acts.data?.data.length ?? 0) === 0 ? (
        <section className="card">
          <EmptyState icon="package" title="No activities yet">
            {canEdit ? "Add the first activity the academy teaches." : "Ask a manager to set up activities."}
          </EmptyState>
        </section>
      ) : (
        <div className="grid-cards">
          {acts.data!.data.map((a) => (
            <section className="card" key={a.id} aria-labelledby={`act-${a.id}`}>
              <div className="card__head">
                <h2 className="card__title" id={`act-${a.id}`}>
                  {a.name}
                </h2>
                {a.isActive ? null : <Badge>Retired</Badge>}
                <span className="spacer" />
                {canEdit ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setDialog({ kind: "activity", activity: a })}
                  >
                    Edit<span className="sr-only"> {a.name}</span>
                  </button>
                ) : null}
              </div>
              {a.levels.length === 0 ? (
                <div className="card__body subtle">No levels yet.</div>
              ) : (
                <ol className="list" aria-label={`${a.name} levels, lowest first`}>
                  {a.levels.map((l) => (
                    <li key={l.id}>
                      <span style={{ flex: 1 }}>
                        {l.name} {l.isActive ? null : <Badge>Retired</Badge>}
                      </span>
                      {canEdit ? (
                        <button
                          type="button"
                          className="btn btn--ghost btn--sm"
                          onClick={() => setDialog({ kind: "level", activity: a, level: l })}
                        >
                          Edit<span className="sr-only"> {l.name}</span>
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
              {canEdit && a.isActive ? (
                <div className="card__foot">
                  <button
                    type="button"
                    className="btn btn--secondary btn--sm"
                    onClick={() => setDialog({ kind: "level", activity: a })}
                  >
                    <Icon name="plus" /> Add level<span className="sr-only"> to {a.name}</span>
                  </button>
                </div>
              ) : null}
            </section>
          ))}
        </div>
      )}

      <section className="card" aria-labelledby="sec-ages">
        <div className="card__head">
          <h2 className="card__title" id="sec-ages">
            Age groups
          </h2>
          <span className="spacer" />
          {canEdit ? (
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => setDialog({ kind: "age" })}
            >
              <Icon name="plus" /> Add age group
            </button>
          ) : null}
        </div>
        {ages.error ? (
          <ErrorState message={ages.error} onRetry={ages.reload} />
        ) : (ages.data?.data.length ?? 0) === 0 && !ages.loading ? (
          <div className="card__body subtle">No age groups yet.</div>
        ) : (
          <ul className="list">
            {(ages.data?.data ?? []).map((g) => (
              <li key={g.id}>
                <div style={{ flex: 1 }}>
                  <strong>{g.name}</strong> {g.isActive ? null : <Badge>Retired</Badge>}
                  <div className="cell-sub">{ageRange(g)}</div>
                </div>
                {canEdit ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setDialog({ kind: "age", group: g })}
                  >
                    Edit<span className="sr-only"> {g.name}</span>
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {dialog?.kind === "activity" ? (
        <ActivityDialog activity={dialog.activity} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "level" ? (
        <LevelDialog
          activity={dialog.activity}
          level={dialog.level}
          onClose={() => setDialog(null)}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === "age" ? (
        <AgeGroupDialog group={dialog.group} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
    </div>
  );
}

function ActiveToggle({
  value,
  onChange,
  what,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  what: string;
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      <span>
        In use
        <span className="cell-sub" style={{ display: "block" }}>
          Untick to retire this {what}. Past records keep it; it is no longer offered for new ones.
        </span>
      </span>
    </label>
  );
}

function ActivityDialog({
  activity,
  onClose,
  onDone,
}: {
  activity?: Activity;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(activity?.name ?? "");
  const [isActive, setActive] = useState(activity?.isActive ?? true);
  const f = useSubmit();
  return (
    <FormDrawer
      title={activity ? `Edit ${activity.name}` : "Add activity"}
      action={activity ? "Save" : "Add activity"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (name.trim().length < 2) return f.setErrors({ name: "Enter a name of at least 2 characters." });
        void f.run(async () => {
          if (activity)
            await api(`/activities/${activity.id}`, {
              method: "PATCH",
              body: { name: name.trim(), isActive },
              version: activity.version,
            });
          else await api("/activities", { method: "POST", body: { name: name.trim() } });
          onDone(activity ? `${name.trim()} saved` : `${name.trim()} added`);
        });
      }}
    >
      <Field label="Name" error={f.errors.name} help="For example Karate or Badminton.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
          />
        )}
      </Field>
      {activity ? <ActiveToggle value={isActive} onChange={setActive} what="activity" /> : null}
    </FormDrawer>
  );
}

function LevelDialog({
  activity,
  level,
  onClose,
  onDone,
}: {
  activity: Activity;
  level?: Level;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(level?.name ?? "");
  const [order, setOrder] = useState(level ? String(level.sortOrder) : "");
  const [isActive, setActive] = useState(level?.isActive ?? true);
  const f = useSubmit();
  return (
    <FormDrawer
      title={level ? `Edit ${level.name}` : `Add a level to ${activity.name}`}
      action={level ? "Save" : "Add level"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        if (order.trim() && !/^\d{1,4}$/.test(order.trim())) errs.sortOrder = "Enter a whole number from 0.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        const sortOrder = order.trim() ? Number(order) : undefined;
        void f.run(async () => {
          if (level)
            await api(`/levels/${level.id}`, {
              method: "PATCH",
              body: { name: name.trim(), isActive, ...(sortOrder !== undefined ? { sortOrder } : {}) },
              version: level.version,
            });
          else
            await api(`/activities/${activity.id}/levels`, {
              method: "POST",
              body: { name: name.trim(), ...(sortOrder !== undefined ? { sortOrder } : {}) },
            });
          onDone(level ? `${name.trim()} saved` : `${name.trim()} added to ${activity.name}`);
        });
      }}
    >
      <Field label="Name" error={f.errors.name} help="For example White belt.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
          />
        )}
      </Field>
      <Field
        label="Position"
        optional
        error={f.errors.sortOrder}
        help={level ? "Lower numbers come first." : "Leave empty to add it after the highest level."}
      >
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="numeric"
            value={order}
            onChange={(e) => setOrder(e.target.value)}
            style={{ maxWidth: 120 }}
          />
        )}
      </Field>
      {level ? <ActiveToggle value={isActive} onChange={setActive} what="level" /> : null}
    </FormDrawer>
  );
}

function AgeGroupDialog({
  group,
  onClose,
  onDone,
}: {
  group?: AgeGroup;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [name, setName] = useState(group?.name ?? "");
  const [min, setMin] = useState(group?.minAge?.toString() ?? "");
  const [max, setMax] = useState(group?.maxAge?.toString() ?? "");
  const [isActive, setActive] = useState(group?.isActive ?? true);
  const f = useSubmit();
  const num = (v: string) => (v.trim() ? Number(v) : null);
  return (
    <FormDrawer
      title={group ? `Edit ${group.name}` : "Add age group"}
      action={group ? "Save" : "Add age group"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        for (const [k, v] of [
          ["minAge", min],
          ["maxAge", max],
        ] as const)
          if (v.trim() && !/^\d{1,3}$/.test(v.trim())) errs[k] = "Enter an age in whole years.";
        const lo = num(min);
        const hi = num(max);
        if (!errs.minAge && !errs.maxAge && lo !== null && hi !== null && lo > hi)
          errs.maxAge = "The oldest age must not be below the youngest.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          const body = { name: name.trim(), minAge: lo, maxAge: hi };
          if (group)
            await api(`/age-groups/${group.id}`, {
              method: "PATCH",
              body: { ...body, isActive },
              version: group.version,
            });
          else await api("/age-groups", { method: "POST", body });
          onDone(group ? `${name.trim()} saved` : `${name.trim()} added`);
        });
      }}
    >
      <Field label="Name" error={f.errors.name} help="For example Little Tigers.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={60}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Youngest age" optional error={f.errors.minAge}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="numeric"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          )}
        </Field>
        <Field label="Oldest age" optional error={f.errors.maxAge}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="numeric"
              value={max}
              onChange={(e) => setMax(e.target.value)}
            />
          )}
        </Field>
      </div>
      {group ? <ActiveToggle value={isActive} onChange={setActive} what="age group" /> : null}
    </FormDrawer>
  );
}
