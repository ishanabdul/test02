"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, SkeletonRows, useToast } from "@redbelt/ui";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatMoney, monthsText } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { MembershipPlan, Programme } from "@/lib/types";
import { useApi } from "@/lib/use-api";

type Status = "active" | "inactive" | "all";
const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;

/** Membership plans (MEM-001, OD-041). Prices are configured data; no discount or proration rules here. */
export default function MembershipPlansPage() {
  const { branches, branchName, can, canOrgWide } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<Status>("active");
  const list = useApi<{ data: MembershipPlan[] }>(`/membership-plans?status=${status}`);
  const [editing, setEditing] = useState<MembershipPlan | "new" | null>(null);
  const writable = branches.filter((b) => b.isActive && can("fee.manage", b.id));
  const orgWide = canOrgWide("fee.manage");
  const rows = list.data?.data ?? [];
  const canEdit = (p: MembershipPlan) => (p.branchId === null ? orgWide : can("fee.manage", p.branchId));

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Membership plans</h1>
          <p className="page-desc">
            What a membership costs and how long it lasts. A membership keeps the price it was sold at, so
            changing a plan only affects new sales.
          </p>
        </div>
        {writable.length || orgWide ? (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={() => setEditing("new")}>
              <Icon name="plus" /> Add plan
            </button>
          </div>
        ) : null}
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Status">
            {(["active", "inactive", "all"] as Status[]).map((s) => (
              <button key={s} type="button" aria-pressed={status === s} onClick={() => setStatus(s)}>
                {s === "all" ? "All" : s === "active" ? "Offered" : "Not offered"}
              </button>
            ))}
          </div>
        </div>
        {list.error ? (
          <ErrorState message={list.error} onRetry={list.reload} />
        ) : !list.loading && rows.length === 0 ? (
          <EmptyState
            icon="wallet"
            title={status === "inactive" ? "No plans taken off sale" : "No plans yet"}
          >
            {writable.length || orgWide
              ? "Add a plan, for example Monthly at AED 350."
              : "Plans added by a manager or accountant will appear here."}
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table">
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Where</th>
                  <th>Length</th>
                  <th className="num">Price</th>
                  <th className="num hide-mobile">Registration fee</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody aria-busy={list.loading}>
                {list.loading ? (
                  <SkeletonRows columns={7} rows={3} />
                ) : (
                  rows.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.name}</strong>
                        <div className="cell-sub">{p.programmeName ?? "Any programme"}</div>
                      </td>
                      <td>{p.branchId ? branchName(p.branchId) : "All branches"}</td>
                      <td className="nowrap">
                        {monthsText(p.durationMonths)}
                        <div className="cell-sub">
                          {p.classCount ? `${p.classCount} classes` : "Unlimited classes"}
                        </div>
                      </td>
                      <td className="num nowrap">{formatMoney(p.price, p.currency)}</td>
                      <td className="num nowrap hide-mobile">{formatMoney(p.registrationFee, p.currency)}</td>
                      <td>
                        {p.isActive ? <Badge tone="success">Offered</Badge> : <Badge>Not offered</Badge>}
                      </td>
                      <td className="nowrap">
                        {canEdit(p) ? (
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
        <PlanDialog
          plan={editing === "new" ? undefined : editing}
          branches={writable}
          orgWide={orgWide}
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

function PlanDialog({
  plan,
  branches,
  orgWide,
  onClose,
  onDone,
}: {
  plan?: MembershipPlan;
  branches: { id: string; name: string }[];
  orgWide: boolean;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    branchId: plan ? (plan.branchId ?? "") : orgWide ? "" : (branches[0]?.id ?? ""),
    programmeId: plan?.programmeId ?? "",
    name: plan?.name ?? "",
    durationMonths: String(plan?.durationMonths ?? 1),
    classCount: plan?.classCount ? String(plan.classCount) : "",
    price: plan?.price ?? "",
    registrationFee: plan?.registrationFee ?? "0.00",
    currency: plan?.currency ?? "AED",
    isActive: plan?.isActive ?? true,
  });
  const set = (patch: Partial<typeof v>) => setV((s) => ({ ...s, ...patch }));
  const programmes = useApi<{ data: Programme[] }>(
    !plan && v.branchId ? `/programmes?branchId=${v.branchId}` : null,
  );
  const f = useSubmit();

  return (
    <FormDrawer
      title={plan ? `Edit ${plan.name}` : "Add membership plan"}
      action={plan ? "Save" : "Add plan"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        const months = Number(v.durationMonths);
        if (v.name.trim().length < 2) errs.name = "Enter a name of at least 2 characters.";
        if (!Number.isInteger(months) || months < 1 || months > 36)
          errs.durationMonths = "Enter 1 to 36 months.";
        const classes = v.classCount.trim() ? Number(v.classCount) : null;
        if (classes !== null && (!Number.isInteger(classes) || classes < 1 || classes > 500))
          errs.classCount = "Enter 1 to 500 classes, or leave empty for unlimited.";
        if (!AMOUNT.test(v.price.trim())) errs.price = "Enter an amount such as 350.00.";
        if (!AMOUNT.test(v.registrationFee.trim()))
          errs.registrationFee = "Enter an amount such as 100.00, or 0.";
        if (!plan && !orgWide && !v.branchId) errs.branchId = "Choose a branch.";
        if (!plan && !/^[A-Z]{3}$/.test(v.currency.trim().toUpperCase()))
          errs.currency = "Enter a 3-letter code such as AED.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        const common = {
          name: v.name.trim(),
          durationMonths: months,
          classCount: classes,
          price: v.price.trim(),
          registrationFee: v.registrationFee.trim(),
        };
        void f.run(async () => {
          if (plan)
            await api(`/membership-plans/${plan.id}`, {
              method: "PATCH",
              body: { ...common, isActive: v.isActive },
              version: plan.version,
            });
          else
            await api("/membership-plans", {
              method: "POST",
              body: {
                ...common,
                branchId: v.branchId || null,
                programmeId: v.programmeId || null,
                currency: v.currency.trim().toUpperCase(),
              },
            });
          onDone(`${v.name.trim()} ${plan ? "saved" : "added"}`);
        });
      }}
    >
      {plan ? (
        <p>Memberships already sold keep their price. Changes apply to new sales from now on.</p>
      ) : (
        <>
          <Field label="Where it is offered" error={f.errors.branchId}>
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.branchId}
                onChange={(e) => set({ branchId: e.target.value, programmeId: "" })}
              >
                {orgWide ? <option value="">All branches</option> : <option value="">Choose…</option>}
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
            optional
            help="Leave as any to offer it with every programme."
            error={f.errors.programmeId}
          >
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.programmeId}
                disabled={!v.branchId}
                onChange={(e) => set({ programmeId: e.target.value })}
              >
                <option value="">Any programme</option>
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
      <Field label="Name" error={f.errors.name} help="For example Monthly, Quarterly or Annual.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.name}
            onChange={(e) => set({ name: e.target.value })}
            maxLength={80}
          />
        )}
      </Field>
      <div className="grid-2">
        <Field label="Length in months" error={f.errors.durationMonths}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="number"
              min={1}
              max={36}
              value={v.durationMonths}
              onChange={(e) => set({ durationMonths: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Classes included"
          optional
          help="Leave empty for unlimited classes in the period."
          error={f.errors.classCount}
        >
          {(p) => (
            <input
              {...p}
              className="input"
              type="number"
              min={1}
              max={500}
              value={v.classCount}
              onChange={(e) => set({ classCount: e.target.value })}
            />
          )}
        </Field>
        {plan ? (
          <Field label="Currency">
            {(p) => <input {...p} className="input" value={v.currency} disabled />}
          </Field>
        ) : (
          <Field label="Currency" error={f.errors.currency}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={v.currency}
                maxLength={3}
                onChange={(e) => set({ currency: e.target.value.toUpperCase() })}
              />
            )}
          </Field>
        )}
      </div>
      <div className="grid-2">
        <Field label="Price" error={f.errors.price}>
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="decimal"
              value={v.price}
              onChange={(e) => set({ price: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Registration fee"
          error={f.errors.registrationFee}
          help="Recorded on a first sale only."
        >
          {(p) => (
            <input
              {...p}
              className="input"
              inputMode="decimal"
              value={v.registrationFee}
              onChange={(e) => set({ registrationFee: e.target.value })}
            />
          )}
        </Field>
      </div>
      {plan ? (
        <label className="check">
          <input type="checkbox" checked={v.isActive} onChange={(e) => set({ isActive: e.target.checked })} />
          <span>Offered (untick to stop selling it; memberships already sold are not affected)</span>
        </label>
      ) : null}
    </FormDrawer>
  );
}
