/** Display formats from the design system: dates `12 Dec 2026`, times in the viewer's local zone. */

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** Business date (YYYY-MM-DD, no time zone). */
export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return "—";
  const d = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? "—" : dateFmt.format(d);
}

/** Instant (ISO timestamp) in the viewer's local time. */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "—" : dateTimeFmt.format(d);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "")).toUpperCase() || "?";
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
}

const ACTION_LABELS: Record<string, string> = {
  "auth.login.succeeded": "Signed in",
  "auth.login.failed": "Sign-in failed",
  "auth.account.locked": "Account locked after failed sign-ins",
  "auth.logout": "Signed out",
  "auth.password.changed": "Changed their password",
  "user.bootstrapped": "First owner account created",
  "user.password.reset": "Password reset by an administrator",
};

/** "branch.deactivated" → "Branch deactivated"; sign-in events get plain wording. */
export function humanAction(action: string): string {
  const known = ACTION_LABELS[action];
  if (known) return known;
  const s = action.replaceAll(".", " ").replaceAll("_", " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Whole years between a business date and today (viewer's calendar). */
export function ageYears(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const [y, m, d] = isoDate.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age >= 0 ? age : null;
}

/** ISO weekday names, 1 = Monday. */
export const WEEKDAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function addDaysIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The Monday on or before the date. */
export function mondayOf(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return addDaysIso(iso, -((d.getUTCDay() + 6) % 7));
}

/** "Mon 15 Dec" for a date-only string. */
export function formatDay(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));
}

/** "AED 1,250.00" from a decimal string. String-based on purpose: money never becomes a JS number. */
export function formatMoney(amount: string, currency: string): string {
  const [whole = "0", frac] = amount.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${currency} ${frac !== undefined ? `${grouped}.${frac}` : grouped}`;
}

export function monthsText(n: number): string {
  return n === 1 ? "1 month" : n === 12 ? "12 months (1 year)" : `${n} months`;
}

export const METHOD_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  bank_transfer: "Bank transfer",
  cheque: "Cheque",
};

export const INVOICE_STATE: Record<
  string,
  { label: string; tone?: "success" | "warning" | "danger" | "info" }
> = {
  unpaid: { label: "Unpaid", tone: "info" },
  part_paid: { label: "Part paid", tone: "warning" },
  overdue: { label: "Overdue", tone: "danger" },
  paid: { label: "Paid", tone: "success" },
  void: { label: "Void" },
};

/** A new random key for one payment attempt (kept across retries of the same attempt). */
export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export const PAY_KIND_LABEL: Record<string, string> = {
  monthly: "Monthly salary",
  hourly: "Per hour",
  per_class: "Per class taught",
};

export const LEAVE_KIND_LABEL: Record<string, string> = {
  annual: "Annual leave",
  sick: "Sick leave",
  unpaid: "Unpaid leave",
  other: "Other leave",
};

export const PAYROLL_STATUS: Record<
  string,
  { label: string; tone?: "success" | "warning" | "danger" | "info" }
> = {
  draft: { label: "Draft", tone: "info" },
  in_review: { label: "Waiting for approval", tone: "warning" },
  approved: { label: "Approved", tone: "warning" },
  finalised: { label: "Finalised, not paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  cancelled: { label: "Cancelled" },
};

/** "2026-10" → "October 2026". */
export function monthName(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export const MOVE_KIND: Record<string, string> = {
  receipt: "Received",
  sale: "Sold",
  issue: "Given out",
  adjustment: "Count correction",
  transfer_out: "Sent to another branch",
  transfer_in: "Received from another branch",
};

/** Clock time (HH:MM) of an instant in a branch's time zone. */
export function timeIn(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).format(new Date(iso));
}

/** The instant (ISO, UTC) of a local date and time in a branch's time zone. */
export function zonedInstant(date: string, time: string, timeZone: string): string {
  const guess = Date.parse(`${date}T${time}:00Z`);
  const offsetAt = (ms: number) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(new Date(ms))
        .map((x) => [x.type, x.value]),
    );
    return Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!, +p.second!) - ms;
  };
  const first = guess - offsetAt(guess);
  return new Date(guess - offsetAt(first)).toISOString();
}

export const MESSAGE_STATUS: Record<
  string,
  { label: string; tone: "info" | "warning" | "danger" | "success" }
> = {
  simulated: { label: "Test only, not sent", tone: "info" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  skipped: { label: "Not sent", tone: "warning" },
};

export const LINK_STATUS: Record<string, { label: string; tone: "info" | "warning" | "danger" | "success" }> =
  {
    pending: { label: "Waiting for payment", tone: "info" },
    succeeded: { label: "Paid", tone: "success" },
    failed: { label: "Failed", tone: "danger" },
    cancelled: { label: "Replaced", tone: "warning" },
  };

export const IMPORT_STATUS: Record<
  string,
  { label: string; tone: "info" | "warning" | "danger" | "success" }
> = {
  validated: { label: "Checked, waiting for approval", tone: "info" },
  committed: { label: "Imported", tone: "success" },
  rolled_back: { label: "Undone", tone: "warning" },
  discarded: { label: "Discarded", tone: "warning" },
};
