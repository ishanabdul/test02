"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useMemo, useState } from "react";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { addDaysIso, formatDay, formatMoney, timeIn, todayIso, zonedInstant } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Booking, Branch, Facility } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;
const TIME = /^\d{2}:\d{2}$/;

/** A day's facility bookings at one branch (FAC-001..003). */
export default function BookingsPage() {
  const { branches, can } = useSession();
  const toast = useToast();
  const mine = branches.filter((b) => b.isActive && can("facility.read", b.id));
  const [branchId, setBranchId] = useState<string>("");
  const branch = mine.find((b) => b.id === branchId) ?? mine[0];
  const [day, setDay] = useState(todayIso());
  const facilities = useApi<{ data: Facility[] }>(branch ? `/facilities?branchId=${branch.id}` : null);
  const q = useApi<{ data: Booking[] }>(
    branch ? `/bookings?branchId=${branch.id}&from=${day}&to=${day}&status=all` : null,
  );
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<Booking | null>(null);
  const writable = !!branch && can("booking.write", branch.id);
  const tz = branch?.timezone ?? "UTC";
  const rows = useMemo(
    () =>
      (q.data?.data ?? []).filter(
        (b) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(b.startsAt)) === day,
      ),
    [q.data, tz, day],
  );
  const byFacility = (facilities.data?.data ?? []).map((f) => ({
    f,
    rows: rows.filter((r) => r.facilityId === f.id),
  }));

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Bookings</h1>
          <p className="page-desc">
            Book a mat, hall or room for a grading, private lesson or outside hire. A facility can&apos;t be
            booked twice, or while a class is using it.
          </p>
        </div>
        {writable ? (
          <div className="page-actions">
            <button type="button" className="btn btn--primary" onClick={() => setCreating(true)}>
              <Icon name="plus" /> New booking
            </button>
          </div>
        ) : null}
      </div>

      <div className="toolbar">
        {mine.length > 1 ? (
          <label className="row" style={{ gap: 8 }}>
            <span className="subtle">Branch</span>
            <select className="select" value={branch?.id ?? ""} onChange={(e) => setBranchId(e.target.value)}>
              {mine.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="row" style={{ gap: 4 }}>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-label="Previous day"
            onClick={() => setDay(addDaysIso(day, -1))}
          >
            <Icon name="chevron-left" />
          </button>
          <input
            className="input"
            type="date"
            aria-label="Day"
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            aria-label="Next day"
            onClick={() => setDay(addDaysIso(day, 1))}
          >
            <Icon name="chevron-right" />
          </button>
        </div>
      </div>

      {!branch ? (
        <EmptyState icon="building-2" title="No branch to show">
          You don&apos;t have access to any branch&apos;s facilities.
        </EmptyState>
      ) : q.error || facilities.error ? (
        <ErrorState
          message={(q.error ?? facilities.error)!}
          onRetry={() => {
            q.reload();
            facilities.reload();
          }}
        />
      ) : byFacility.length === 0 && !facilities.loading ? (
        <EmptyState icon="building-2" title="No facilities at this branch">
          Add facilities on the branch page first.
        </EmptyState>
      ) : (
        byFacility.map(({ f, rows: list }) => (
          <section key={f.id} className="card" aria-label={f.name}>
            <div className="card__head">
              <h2 className="card__title">{f.name}</h2>
              <span className="spacer" />
              <span className="subtle">{formatDay(day)}</span>
            </div>
            {list.length === 0 ? (
              <div className="card__body subtle">Nothing booked.</div>
            ) : (
              <ul className="list">
                {list.map((b) => (
                  <li key={b.id}>
                    <div className="nowrap num" style={{ minWidth: 104 }}>
                      {timeIn(b.startsAt, tz)}–{timeIn(b.endsAt, tz)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong
                        style={b.status === "cancelled" ? { textDecoration: "line-through" } : undefined}
                      >
                        {b.title}
                      </strong>
                      <div className="cell-sub">
                        {b.kind === "external" ? `Outside hire: ${b.customerName ?? ""}` : "Academy use"}
                        {b.employeeName ? ` · ${b.employeeName}` : ""}
                        {b.price !== "0.00" && !/^0(\.0+)?$/.test(b.price)
                          ? ` · ${formatMoney(b.price, b.currency)}`
                          : ""}
                        {b.status === "cancelled" && b.cancelReason ? ` · Cancelled: ${b.cancelReason}` : ""}
                      </div>
                    </div>
                    {b.status === "cancelled" ? (
                      <Badge tone="danger">Cancelled</Badge>
                    ) : writable ? (
                      <button
                        type="button"
                        className="btn btn--ghost btn--sm"
                        onClick={() => setCancelling(b)}
                      >
                        Cancel booking
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))
      )}

      {creating && branch ? (
        <BookingDialog
          branch={branch}
          day={day}
          facilities={(facilities.data?.data ?? []).filter((f) => f.isActive)}
          onClose={() => setCreating(false)}
          onDone={() => {
            setCreating(false);
            toast("Booked");
            q.reload();
          }}
        />
      ) : null}
      {cancelling ? (
        <ReasonDialog
          title="Cancel booking"
          intro={`Cancel “${cancelling.title}”? It stays on record as cancelled.`}
          action="Cancel booking"
          danger
          onClose={() => setCancelling(null)}
          send={(reason) =>
            api(`/bookings/${cancelling.id}/cancel`, {
              method: "POST",
              body: { reason },
              version: cancelling.version,
            })
          }
          onDone={() => {
            setCancelling(null);
            toast("Booking cancelled");
            q.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function BookingDialog({
  branch,
  day,
  facilities,
  onClose,
  onDone,
}: {
  branch: Branch;
  day: string;
  facilities: Facility[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    facilityId: facilities[0]?.id ?? "",
    date: day,
    from: "10:00",
    to: "11:00",
    kind: "internal" as "internal" | "external",
    title: "",
    customerName: "",
    customerPhone: "",
    price: "",
    note: "",
  });
  const f = useSubmit();
  const set = (patch: Partial<typeof v>) => setV({ ...v, ...patch });
  return (
    <FormDrawer
      title="New booking"
      action="Book"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!v.facilityId) e.facilityId = "Choose a facility.";
        if (!v.title.trim()) e.title = "Say what it is for.";
        if (!TIME.test(v.from)) e.from = "Choose a start time.";
        if (!TIME.test(v.to) || v.to <= v.from) e.to = "Choose an end time after the start.";
        if (v.kind === "external" && !v.customerName.trim()) e.customerName = "Give the customer's name.";
        if (v.price && !AMOUNT.test(v.price)) e.price = "Use an amount such as 250.00.";
        if (Object.keys(e).length) return f.setErrors(e);
        f.setErrors({});
        void f.run(async () => {
          await api("/bookings", {
            method: "POST",
            body: {
              facilityId: v.facilityId,
              startsAt: zonedInstant(v.date, v.from, branch.timezone),
              endsAt: zonedInstant(v.date, v.to, branch.timezone),
              kind: v.kind,
              title: v.title.trim(),
              ...(v.kind === "external"
                ? { customerName: v.customerName.trim(), customerPhone: v.customerPhone.trim() || undefined }
                : {}),
              price: v.price || undefined,
              note: v.note.trim() || undefined,
            },
          });
          onDone();
        });
      }}
    >
      <Field label="Facility" error={f.errors.facilityId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.facilityId}
            onChange={(e) => set({ facilityId: e.target.value })}
          >
            {facilities.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="What for" error={f.errors.title}>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.title}
            maxLength={120}
            onChange={(e) => set({ title: e.target.value })}
          />
        )}
      </Field>
      <Field label="Date" error={f.errors.startsAt}>
        {(p) => (
          <input
            {...p}
            className="input"
            type="date"
            value={v.date}
            onChange={(e) => set({ date: e.target.value })}
          />
        )}
      </Field>
      <div className="row" style={{ gap: 12 }}>
        <Field label="From" error={f.errors.from}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="time"
              value={v.from}
              onChange={(e) => set({ from: e.target.value })}
            />
          )}
        </Field>
        <Field label="To" error={f.errors.to ?? f.errors.endsAt}>
          {(p) => (
            <input
              {...p}
              className="input"
              type="time"
              value={v.to}
              onChange={(e) => set({ to: e.target.value })}
            />
          )}
        </Field>
      </div>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="label">Who is it for</legend>
        <div className="segmented" role="group" aria-label="Who is it for">
          {(["internal", "external"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={v.kind === k} onClick={() => set({ kind: k })}>
              {k === "internal" ? "The academy" : "Outside hire"}
            </button>
          ))}
        </div>
      </fieldset>
      {v.kind === "external" ? (
        <>
          <Field label="Customer name" error={f.errors.customerName}>
            {(p) => (
              <input
                {...p}
                className="input"
                value={v.customerName}
                maxLength={120}
                onChange={(e) => set({ customerName: e.target.value })}
              />
            )}
          </Field>
          <Field label="Customer phone" optional>
            {(p) => (
              <input
                {...p}
                className="input"
                type="tel"
                value={v.customerPhone}
                maxLength={40}
                onChange={(e) => set({ customerPhone: e.target.value })}
              />
            )}
          </Field>
        </>
      ) : null}
      <Field
        label={`Price (${branch.currency})`}
        optional
        error={f.errors.price}
        help="Recorded on the booking only. It is not invoiced."
      >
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
      <Field label="Note" optional>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={2}
            value={v.note}
            maxLength={500}
            onChange={(e) => set({ note: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
