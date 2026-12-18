"use client";
import { Alert, Badge, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useEffect, useState } from "react";
import { FormDrawer, ReasonDialog, useSubmit } from "@/components/form-drawer";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Account, FinanceSettings } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const TYPE_LABEL: Record<Account["type"], string> = {
  asset: "Money and things owned",
  liability: "Money owed by the academy",
  equity: "Owner's equity",
  income: "Income",
  expense: "Expense",
};
const PERCENT = /^\d{1,3}(\.\d{1,2})?$/;

interface Period {
  id: string;
  month: string;
  status: "open" | "closed";
  closedAt: string | null;
  version: number;
}

/**
 * Finance settings (OD-043): every rule Red Belt may want to change, the chart of accounts and the
 * accounting months. Changes need organisation-wide permission; everyone with finance access can read.
 */
export default function FinanceSettingsPage() {
  const { canOrgWide } = useSession();
  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Finance settings</h1>
          <p className="page-desc">
            Rules for invoices, the list of accounts the books use, and which months are closed.
          </p>
        </div>
      </div>
      <SettingsCard editable={canOrgWide("finance.coa.manage")} />
      <AccountsCard editable={canOrgWide("finance.coa.manage")} />
      <PeriodsCard
        canClose={canOrgWide("finance.period.close")}
        canReopen={canOrgWide("finance.period.reopen")}
      />
    </div>
  );
}

function SettingsCard({ editable }: { editable: boolean }) {
  const toast = useToast();
  const q = useApi<FinanceSettings>("/finance/settings");
  const [v, setV] = useState<FinanceSettings | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setV(q.data);
  }, [q.data]);
  if (q.error) return <ErrorState message={q.error} onRetry={q.reload} />;
  if (!v) return <section className="card card__body subtle">Loading…</section>;

  async function save() {
    const errs: Record<string, string> = {};
    if (!PERCENT.test(v!.vatRate) || Number(v!.vatRate) > 100) errs.vatRate = "Enter a rate such as 5.";
    if (!PERCENT.test(v!.maxDiscountPercent) || Number(v!.maxDiscountPercent) > 100)
      errs.maxDiscountPercent = "Enter a percentage from 0 to 100.";
    if (!Number.isInteger(v!.invoiceDueDays) || v!.invoiceDueDays < 0 || v!.invoiceDueDays > 365)
      errs.invoiceDueDays = "Enter 0 to 365 days.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setFailure(null);
    try {
      await api("/finance/settings", {
        method: "PATCH",
        version: v!.version,
        body: {
          vatRegistered: v!.vatRegistered,
          vatRate: v!.vatRate,
          pricesIncludeVat: v!.pricesIncludeVat,
          taxRegistrationNo: v!.taxRegistrationNo?.trim() || null,
          invoiceDueDays: v!.invoiceDueDays,
          maxDiscountPercent: v!.maxDiscountPercent,
        },
      });
      toast("Finance settings saved");
      q.reload();
    } catch (e) {
      setFailure(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-labelledby="settings-title">
      <div className="card__head">
        <h2 className="card__title" id="settings-title">
          Invoice rules
        </h2>
      </div>
      <form
        className="card__body stack"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {!editable ? (
          <Alert tone="info">Only someone with organisation-wide finance access can change these.</Alert>
        ) : null}
        {failure ? <Alert tone="danger">{failure}</Alert> : null}
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={v.vatRegistered}
            disabled={!editable}
            onChange={(e) => setV({ ...v, vatRegistered: e.target.checked })}
          />
          The academy is registered for VAT (invoices become tax invoices)
        </label>
        <div className="grid-2">
          <Field label="VAT rate (%)" error={errors.vatRate}>
            {(p) => (
              <input
                {...p}
                className="input"
                inputMode="decimal"
                disabled={!editable}
                value={v.vatRate}
                onChange={(e) => setV({ ...v, vatRate: e.target.value })}
              />
            )}
          </Field>
          <Field label="Tax registration number (TRN)" optional>
            {(p) => (
              <input
                {...p}
                className="input"
                maxLength={30}
                disabled={!editable}
                value={v.taxRegistrationNo ?? ""}
                onChange={(e) => setV({ ...v, taxRegistrationNo: e.target.value })}
              />
            )}
          </Field>
        </div>
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={v.pricesIncludeVat}
            disabled={!editable}
            onChange={(e) => setV({ ...v, pricesIncludeVat: e.target.checked })}
          />
          Plan prices already include VAT
        </label>
        <div className="grid-2">
          <Field label="Days to pay an invoice" error={errors.invoiceDueDays}>
            {(p) => (
              <input
                {...p}
                className="input"
                type="number"
                min={0}
                max={365}
                disabled={!editable}
                value={v.invoiceDueDays}
                onChange={(e) => setV({ ...v, invoiceDueDays: Number(e.target.value) })}
              />
            )}
          </Field>
          <Field
            label="Largest discount reception may give (%)"
            help="Bigger discounts need someone who manages fees."
            error={errors.maxDiscountPercent}
          >
            {(p) => (
              <input
                {...p}
                className="input"
                inputMode="decimal"
                disabled={!editable}
                value={v.maxDiscountPercent}
                onChange={(e) => setV({ ...v, maxDiscountPercent: e.target.value })}
              />
            )}
          </Field>
        </div>
        {editable ? (
          <div>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {busy ? "Saving…" : "Save settings"}
            </button>
          </div>
        ) : null}
      </form>
    </section>
  );
}

function AccountsCard({ editable }: { editable: boolean }) {
  const toast = useToast();
  const q = useApi<{ data: Account[] }>("/accounts");
  const [editing, setEditing] = useState<Account | "new" | null>(null);
  return (
    <section className="card" aria-labelledby="accounts-title">
      <div className="card__head">
        <h2 className="card__title" id="accounts-title">
          Accounts
        </h2>
        <span className="spacer" />
        {editable ? (
          <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing("new")}>
            <Icon name="plus" /> Add account
          </button>
        ) : null}
      </div>
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Accounts">
            <thead>
              <tr>
                <th>Code</th>
                <th>Name</th>
                <th className="hide-mobile">Kind</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(q.data?.data ?? []).map((a) => (
                <tr key={a.id}>
                  <td className="num">{a.code}</td>
                  <td>
                    {a.name}
                    {a.systemKey ? <div className="cell-sub">Used automatically</div> : null}
                  </td>
                  <td className="hide-mobile">{TYPE_LABEL[a.type]}</td>
                  <td>{a.isActive ? <Badge tone="success">In use</Badge> : <Badge>Not in use</Badge>}</td>
                  <td className="nowrap">
                    {editable ? (
                      <button type="button" className="btn btn--ghost btn--sm" onClick={() => setEditing(a)}>
                        Edit<span className="sr-only"> {a.name}</span>
                      </button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing ? (
        <AccountDialog
          account={editing === "new" ? null : editing}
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

function AccountDialog({
  account,
  onClose,
  onDone,
}: {
  account: Account | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [v, setV] = useState({
    code: account?.code ?? "",
    name: account?.name ?? "",
    type: account?.type ?? ("expense" as Account["type"]),
    isActive: account?.isActive ?? true,
  });
  const f = useSubmit();
  return (
    <FormDrawer
      title={account ? `Edit ${account.name}` : "Add account"}
      action={account ? "Save" : "Add account"}
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const errs: Record<string, string> = {};
        if (!account && !/^\d{3,6}$/.test(v.code)) errs.code = "Use 3 to 6 digits.";
        if (!v.name.trim()) errs.name = "Enter a name.";
        if (Object.keys(errs).length) return f.setErrors(errs);
        void f.run(async () => {
          if (account)
            await api(`/accounts/${account.id}`, {
              method: "PATCH",
              version: account.version,
              body: { name: v.name.trim(), ...(account.systemKey ? {} : { isActive: v.isActive }) },
            });
          else
            await api("/accounts", {
              method: "POST",
              body: { code: v.code, name: v.name.trim(), type: v.type },
            });
          onDone(account ? "Account saved" : "Account added");
        });
      }}
    >
      {!account ? (
        <>
          <Field label="Code" error={f.errors.code}>
            {(p) => (
              <input
                {...p}
                className="input"
                inputMode="numeric"
                value={v.code}
                onChange={(e) => setV({ ...v, code: e.target.value })}
              />
            )}
          </Field>
          <Field label="Kind">
            {(p) => (
              <select
                {...p}
                className="select"
                value={v.type}
                onChange={(e) => setV({ ...v, type: e.target.value as Account["type"] })}
              >
                {(Object.keys(TYPE_LABEL) as Account["type"][]).map((t) => (
                  <option key={t} value={t}>
                    {TYPE_LABEL[t]}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </>
      ) : null}
      <Field label="Name" error={f.errors.name}>
        {(p) => (
          <input
            {...p}
            className="input"
            maxLength={80}
            value={v.name}
            onChange={(e) => setV({ ...v, name: e.target.value })}
          />
        )}
      </Field>
      {account && !account.systemKey ? (
        <label className="row" style={{ gap: 8 }}>
          <input
            type="checkbox"
            checked={v.isActive}
            onChange={(e) => setV({ ...v, isActive: e.target.checked })}
          />
          In use
        </label>
      ) : null}
    </FormDrawer>
  );
}

function PeriodsCard({ canClose, canReopen }: { canClose: boolean; canReopen: boolean }) {
  const toast = useToast();
  const q = useApi<{ data: Period[] }>("/finance/periods");
  const [reopening, setReopening] = useState<Period | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const thisMonth = new Date().toISOString().slice(0, 7);
  return (
    <section className="card" aria-labelledby="periods-title">
      <div className="card__head">
        <h2 className="card__title" id="periods-title">
          Months
        </h2>
      </div>
      <div className="card__body subtle" style={{ paddingBlockEnd: 0 }}>
        A month opens by itself when something is first recorded in it. Closing a finished month stops
        anything more being recorded there, so reports for it stay the same.
      </div>
      {failure ? (
        <div className="card__body">
          <Alert tone="danger">{failure}</Alert>
        </div>
      ) : null}
      {q.error ? (
        <ErrorState message={q.error} onRetry={q.reload} />
      ) : (
        <ul className="list" aria-label="Months">
          {(q.data?.data ?? []).map((p) => (
            <li key={p.id}>
              <span style={{ flex: 1 }}>
                <strong>{p.month}</strong>
                {p.closedAt ? <span className="cell-sub"> · closed {formatDateTime(p.closedAt)}</span> : null}
              </span>
              {p.status === "closed" ? <Badge>Closed</Badge> : <Badge tone="success">Open</Badge>}
              {p.status === "open" && canClose && p.month < thisMonth ? (
                <button
                  type="button"
                  className="btn btn--ghost btn--sm"
                  onClick={async () => {
                    setFailure(null);
                    try {
                      await api(`/finance/periods/${p.id}/close`, {
                        method: "POST",
                        body: {},
                        version: p.version,
                      });
                      toast(`${p.month} closed`);
                      q.reload();
                    } catch (e) {
                      setFailure(errorMessage(e));
                    }
                  }}
                >
                  Close<span className="sr-only"> {p.month}</span>
                </button>
              ) : null}
              {p.status === "closed" && canReopen ? (
                <button type="button" className="btn btn--ghost btn--sm" onClick={() => setReopening(p)}>
                  Reopen<span className="sr-only"> {p.month}</span>
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {reopening ? (
        <ReasonDialog
          title={`Reopen ${reopening.month}`}
          intro="Reopening lets new entries be recorded in this month again. The reason is kept in the audit log."
          action="Reopen month"
          onClose={() => setReopening(null)}
          send={(reason) =>
            api(`/finance/periods/${reopening.id}/reopen`, {
              method: "POST",
              body: { reason },
              version: reopening.version,
            })
          }
          onDone={() => {
            setReopening(null);
            toast("Month reopened");
            q.reload();
          }}
        />
      ) : null}
    </section>
  );
}
