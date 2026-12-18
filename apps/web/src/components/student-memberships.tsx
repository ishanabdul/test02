"use client";
import { Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useState } from "react";
import { api } from "@/lib/api";
import { addDaysIso, formatDate, formatDateTime, formatMoney, todayIso } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { EnrolmentInfo, MembershipInfo, MembershipPlan, MembershipState } from "@/lib/types";
import { useApi } from "@/lib/use-api";
import { FormDrawer, useSubmit } from "./form-drawer";

type Dialog =
  | { kind: "sell" }
  | { kind: "pause"; m: MembershipInfo }
  | { kind: "resume"; m: MembershipInfo }
  | { kind: "cancel"; m: MembershipInfo }
  | { kind: "renew"; m: MembershipInfo };

const STATE: Record<MembershipState, { label: string; tone?: "success" | "warning" | "danger" | "info" }> = {
  upcoming: { label: "Starts later", tone: "info" },
  current: { label: "Current", tone: "success" },
  paused: { label: "Paused", tone: "warning" },
  ended: { label: "Ended" },
  cancelled: { label: "Cancelled", tone: "danger" },
};

const EVENT: Record<string, string> = {
  sold: "Sold",
  paused: "Paused",
  resumed: "Resumed",
  cancelled: "Cancelled",
  renewed: "Renewed",
};

/** Memberships on the student profile (MEM-003): sell, pause, resume, cancel, renew. */
export function StudentMemberships({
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
  const readable = can("enrolment.read", branchId);
  const q = useApi<{ data: MembershipInfo[] }>(readable ? `/students/${studentId}/memberships` : null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  if (!readable) return null;
  const canWrite = can("enrolment.write", branchId);
  const rows = q.data?.data ?? [];
  const done = (msg: string) => {
    toast(msg);
    setDialog(null);
    q.reload();
  };

  return (
    <section className="card" aria-labelledby="sec-memberships">
      <div className="card__head">
        <h2 className="card__title" id="sec-memberships">
          Memberships
        </h2>
        <span className="spacer" />
        {canWrite && studentActive ? (
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={() => setDialog({ kind: "sell" })}
          >
            <Icon name="plus" /> Sell membership
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : rows.length === 0 ? (
        <div className="card__body subtle">{q.loading ? "Loading…" : "No memberships yet."}</div>
      ) : (
        <ul className="list" aria-label="Memberships">
          {rows.map((m) => {
            const s = STATE[m.state];
            const open = m.status !== "cancelled" && m.state !== "ended";
            return (
              <li key={m.id} style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
                <div style={{ flex: 1, minWidth: 200 }}>
                  <strong>{m.planName}</strong> <Badge tone={s.tone}>{s.label}</Badge>
                  <div className="cell-sub">
                    {formatDate(m.startDate)} to {formatDate(m.endDate)}
                    {m.pausedFrom ? ` · paused since ${formatDate(m.pausedFrom)}` : ""}
                  </div>
                  {m.classCount ? (
                    <div className="cell-sub">
                      {m.classesUsed ?? 0} of {m.classCount} classes used
                      {(m.classesUsed ?? 0) >= m.classCount ? " · all used" : ""}
                    </div>
                  ) : null}
                  <div className="cell-sub">
                    {formatMoney(m.price, m.currency)}
                    {m.registrationFee !== "0" && !/^0\.0+$/.test(m.registrationFee)
                      ? ` + ${formatMoney(m.registrationFee, m.currency)} registration`
                      : ""}
                    {m.renewedById ? " · renewed" : ""}
                  </div>
                  {m.cancelReason ? <div className="cell-sub">Cancelled: {m.cancelReason}</div> : null}
                  {m.events?.length ? (
                    <details className="register-history">
                      <summary>History</summary>
                      <ul>
                        {m.events.map((e) => (
                          <li key={e.id}>
                            {formatDateTime(e.at)}: {EVENT[e.kind] ?? e.kind}
                            {e.from ? ` from ${formatDate(e.from)}` : ""}
                            {e.to ? ` to ${formatDate(e.to)}` : ""}
                            {e.reason ? ` (${e.reason})` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : null}
                </div>
                {canWrite && open ? (
                  <span className="nowrap">
                    {m.status === "active" ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDialog({ kind: "pause", m })}
                      >
                        Pause<span className="sr-only"> {m.planName}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDialog({ kind: "resume", m })}
                      >
                        Resume<span className="sr-only"> {m.planName}</span>
                      </button>
                    )}
                    {m.status === "active" && !m.renewedById ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setDialog({ kind: "renew", m })}
                      >
                        Renew<span className="sr-only"> {m.planName}</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      onClick={() => setDialog({ kind: "cancel", m })}
                    >
                      Cancel<span className="sr-only"> {m.planName}</span>
                    </button>
                  </span>
                ) : canWrite && m.status === "active" && m.state === "ended" && !m.renewedById ? (
                  <button
                    type="button"
                    className="btn btn--ghost btn--sm"
                    onClick={() => setDialog({ kind: "renew", m })}
                  >
                    Renew<span className="sr-only"> {m.planName}</span>
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {dialog?.kind === "sell" ? (
        <SellDialog studentId={studentId} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "pause" ? (
        <PauseDialog m={dialog.m} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "resume" ? (
        <ResumeDialog m={dialog.m} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "cancel" ? (
        <CancelDialog m={dialog.m} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
      {dialog?.kind === "renew" ? (
        <RenewDialog m={dialog.m} onClose={() => setDialog(null)} onDone={done} />
      ) : null}
    </section>
  );
}

type DialogProps = { onClose: () => void; onDone: (msg: string) => void };

function PlanSelect({
  plans,
  value,
  onChange,
  error,
  label = "Plan",
}: {
  plans: MembershipPlan[];
  value: string;
  onChange: (v: string) => void;
  error?: string;
  label?: string;
}) {
  return (
    <Field label={label} error={error}>
      {(p) => (
        <select {...p} className="select" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose…</option>
          {plans.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}: {formatMoney(x.price, x.currency)} for {x.durationMonths}{" "}
              {x.durationMonths === 1 ? "month" : "months"}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function SellDialog({ studentId, onClose, onDone }: { studentId: string } & DialogProps) {
  const enrolments = useApi<{ data: EnrolmentInfo[] }>(`/students/${studentId}/enrolments`);
  const active = (enrolments.data?.data ?? []).filter((e) => e.status === "active");
  const [picked, setPicked] = useState("");
  const enrolmentId = picked || (active.length === 1 ? active[0]!.id : "");
  const plans = useApi<{ data: MembershipPlan[] }>(
    enrolmentId ? `/enrolments/${enrolmentId}/membership-plans` : null,
  );
  const [planId, setPlanId] = useState("");
  const [startDate, setStartDate] = useState(todayIso());
  const f = useSubmit();
  const plan = plans.data?.data.find((p) => p.id === planId);
  return (
    <FormDrawer
      title="Sell a membership"
      action="Sell membership"
      busy={f.busy}
      failure={f.failure ?? plans.error}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!enrolmentId) errs.enrolmentId = "Choose the programme.";
        if (!planId) errs.planId = "Choose a plan.";
        if (!startDate) errs.startDate = "Enter the first day.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/enrolments/${enrolmentId}/memberships`, {
            method: "POST",
            body: { planId, startDate },
          });
          onDone(`${plan?.name ?? "Membership"} sold`);
        });
      }}
    >
      {enrolments.data && active.length === 0 ? (
        <p>Enrol the student in a programme first. A membership belongs to a programme enrolment.</p>
      ) : null}
      <Field label="Programme" error={f.errors.enrolmentId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={enrolmentId}
            onChange={(e) => {
              setPicked(e.target.value);
              setPlanId("");
            }}
          >
            <option value="">Choose…</option>
            {active.map((e) => (
              <option key={e.id} value={e.id}>
                {e.programmeName}
              </option>
            ))}
          </select>
        )}
      </Field>
      <PlanSelect
        plans={plans.data?.data ?? []}
        value={planId}
        onChange={setPlanId}
        error={f.errors.planId}
      />
      {enrolmentId && plans.data && plans.data.data.length === 0 ? (
        <p className="subtle">No plans are offered for this programme yet. Add one under Membership plans.</p>
      ) : null}
      <Field label="First day" error={f.errors.startDate}>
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
      {plan ? (
        <p className="subtle">
          Price {formatMoney(plan.price, plan.currency)}
          {/^0(\.0+)?$/.test(plan.registrationFee)
            ? ""
            : ` plus ${formatMoney(plan.registrationFee, plan.currency)} registration`}
          . No invoice is created yet: invoicing comes with the finance module.
        </p>
      ) : null}
    </FormDrawer>
  );
}

function PauseDialog({ m, onClose, onDone }: { m: MembershipInfo } & DialogProps) {
  const [from, setFrom] = useState(todayIso() < m.startDate ? m.startDate : todayIso());
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Pause ${m.planName}`}
      action="Pause membership"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!from) errs.from = "Enter the first paused day.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/memberships/${m.id}/pause`, {
            method: "POST",
            body: { from, reason: reason.trim() },
            version: m.version,
          });
          onDone("Membership paused");
        });
      }}
    >
      <p>When you resume it, the paused days are added to its end date.</p>
      <Field label="Paused from" error={f.errors.from}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={from}
            min={m.startDate}
            max={m.endDate}
            onChange={(e) => setFrom(e.target.value)}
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

function ResumeDialog({ m, onClose, onDone }: { m: MembershipInfo } & DialogProps) {
  const first = m.pausedFrom ? addDaysIso(m.pausedFrom, 1) : todayIso();
  const [on, setOn] = useState(todayIso() > first ? todayIso() : first);
  const f = useSubmit();
  const days = m.pausedFrom ? Math.round((Date.parse(on) - Date.parse(m.pausedFrom)) / 86_400_000) : 0;
  return (
    <FormDrawer
      title={`Resume ${m.planName}`}
      action="Resume membership"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        if (!on) return f.setErrors({ on: "Enter the day it starts again." });
        void f.run(async () => {
          await api(`/memberships/${m.id}/resume`, { method: "POST", body: { on }, version: m.version });
          onDone("Membership resumed");
        });
      }}
    >
      <Field label="Starts again on" error={f.errors.on}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={on}
            min={first}
            onChange={(e) => setOn(e.target.value)}
          />
        )}
      </Field>
      {days > 0 ? (
        <p className="subtle">
          Paused for {days} {days === 1 ? "day" : "days"}. The new end date will be{" "}
          {formatDate(addDaysIso(m.endDate, days))}.
        </p>
      ) : null}
    </FormDrawer>
  );
}

function CancelDialog({ m, onClose, onDone }: { m: MembershipInfo } & DialogProps) {
  const notStarted = m.startDate > todayIso();
  const [lastDay, setLastDay] = useState(
    notStarted ? addDaysIso(m.startDate, -1) : todayIso() > m.endDate ? m.endDate : todayIso(),
  );
  const [reason, setReason] = useState("");
  const f = useSubmit();
  return (
    <FormDrawer
      title={`Cancel ${m.planName}`}
      action="Cancel membership"
      danger
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!lastDay) errs.lastDay = "Enter the last day it covers.";
        if (reason.trim().length < 3) errs.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          await api(`/memberships/${m.id}/cancel`, {
            method: "POST",
            body: { lastDay, reason: reason.trim() },
            version: m.version,
          });
          onDone("Membership cancelled");
        });
      }}
    >
      <p>
        The record and its history are kept. No refund is worked out here: refunds come with the finance
        module.
        {notStarted ? " It has not started yet, so the day before it starts means it covers no days." : ""}
      </p>
      <Field label="Last day it covers" error={f.errors.lastDay}>
        {(p) => (
          <input
            {...p}
            type="date"
            className="input"
            value={lastDay}
            min={addDaysIso(m.startDate, -1)}
            max={m.endDate}
            onChange={(e) => setLastDay(e.target.value)}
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

function RenewDialog({ m, onClose, onDone }: { m: MembershipInfo } & DialogProps) {
  const plans = useApi<{ data: MembershipPlan[] }>(`/enrolments/${m.enrolmentId}/membership-plans`);
  const [planId, setPlanId] = useState(m.planId);
  const f = useSubmit();
  const options = plans.data?.data ?? [];
  const value = options.some((p) => p.id === planId) ? planId : "";
  return (
    <FormDrawer
      title={`Renew ${m.planName}`}
      action="Renew"
      busy={f.busy}
      failure={f.failure ?? plans.error}
      onClose={onClose}
      onSubmit={() => {
        if (!value) return f.setErrors({ planId: "Choose a plan." });
        void f.run(async () => {
          await api(`/memberships/${m.id}/renew`, {
            method: "POST",
            body: { planId: value },
            version: m.version,
          });
          onDone("Membership renewed");
        });
      }}
    >
      <p>
        The new membership starts on {formatDate(addDaysIso(m.endDate, 1))}, the day after this one ends, at
        the plan&apos;s current price. No registration fee is recorded for a renewal.
      </p>
      <PlanSelect label="Plan" plans={options} value={planId} onChange={setPlanId} error={f.errors.planId} />
      {plans.data && !options.some((p) => p.id === m.planId) ? (
        <p className="subtle">The current plan is no longer offered. Choose another.</p>
      ) : null}
    </FormDrawer>
  );
}
