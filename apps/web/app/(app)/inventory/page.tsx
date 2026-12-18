"use client";
import { Badge, EmptyState, ErrorState, Field, Icon, useToast } from "@redbelt/ui";
import { useState } from "react";
import { FormDrawer, useSubmit } from "@/components/form-drawer";
import { api } from "@/lib/api";
import { formatDate, formatMoney, METHOD_LABEL, MOVE_KIND } from "@/lib/format";
import { useSession } from "@/lib/session";
import type { Branch, InventoryItem, PaymentMethod, StockMove, StockRow, Supplier } from "@/lib/types";
import { useApi } from "@/lib/use-api";

const AMOUNT = /^\d{1,10}(\.\d{1,3})?$/;
const METHODS: PaymentMethod[] = ["cash", "card", "bank_transfer", "cheque"];
type Dialog = "item" | "receive" | "out" | "transfer" | null;

/** Stock at a branch, valued at average cost, with every movement on record (INV-001..004). */
export default function InventoryPage() {
  const { branches, can, canOrgWide } = useSession();
  const toast = useToast();
  const mine = branches.filter((b) => can("inventory.read", b.id));
  const [branchId, setBranchId] = useState("");
  const branch = mine.find((b) => b.id === branchId) ?? mine[0];
  const stock = useApi<{ data: StockRow[]; totals: { currency: string; value: string }[] }>(
    branch ? `/inventory/stock?branchId=${branch.id}` : null,
  );
  const moves = useApi<{ data: StockMove[] }>(branch ? `/inventory/movements?branchId=${branch.id}` : null);
  const items = useApi<{ data: InventoryItem[] }>("/inventory/items");
  const [dialog, setDialog] = useState<Dialog>(null);
  const writable = !!branch && can("inventory.write", branch.id);
  const manager = canOrgWide("inventory.catalogue.manage");
  const usable = (items.data?.data ?? []).filter((i) => i.isActive && i.currency === branch?.currency);
  const rows = stock.data?.data ?? [];
  const done = (msg: string) => {
    setDialog(null);
    toast(msg);
    stock.reload();
    moves.reload();
    items.reload();
  };

  return (
    <div className="page">
      <div className="page-head">
        <div className="page-head__text">
          <h1 className="page-title">Stock</h1>
          <p className="page-desc">
            Uniforms, belts and equipment at each branch. Stock is valued at its average cost, and every
            movement goes into the books.
          </p>
        </div>
        <div className="page-actions" style={{ flexWrap: "wrap" }}>
          {manager ? (
            <button type="button" className="btn btn--secondary" onClick={() => setDialog("item")}>
              <Icon name="plus" /> New item
            </button>
          ) : null}
          {writable ? (
            <>
              <button type="button" className="btn btn--secondary" onClick={() => setDialog("out")}>
                Give out or count
              </button>
              {mine.filter((b) => b.isActive && can("inventory.write", b.id)).length > 1 ? (
                <button type="button" className="btn btn--secondary" onClick={() => setDialog("transfer")}>
                  Move to another branch
                </button>
              ) : null}
              <button type="button" className="btn btn--primary" onClick={() => setDialog("receive")}>
                <Icon name="package" /> Receive stock
              </button>
            </>
          ) : null}
        </div>
      </div>

      {mine.length > 1 ? (
        <div className="toolbar">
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
        </div>
      ) : null}

      <section className="card" aria-labelledby="sec-stock">
        <div className="card__head">
          <h2 className="card__title" id="sec-stock">
            On hand
          </h2>
          <span className="spacer" />
          {(stock.data?.totals ?? []).map((t) => (
            <span key={t.currency} className="subtle">
              Worth {formatMoney(t.value, t.currency)}
            </span>
          ))}
        </div>
        {stock.error ? (
          <ErrorState message={stock.error} onRetry={stock.reload} />
        ) : rows.length === 0 && !stock.loading ? (
          <EmptyState icon="package" title="No stock at this branch">
            {writable ? "Receive stock to start." : "Nothing has been received here yet."}
          </EmptyState>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Stock on hand">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">On hand</th>
                  <th className="num">Average cost</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.itemId}>
                    <td>
                      {r.name} {r.low ? <Badge tone="warning">Low</Badge> : null}
                      <div className="cell-sub">{r.sku}</div>
                    </td>
                    <td className="num">
                      {r.onHand} {r.unit}
                    </td>
                    <td className="num nowrap">{formatMoney(r.averageCost, r.currency)}</td>
                    <td className="num nowrap">{formatMoney(r.value, r.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-labelledby="sec-moves">
        <div className="card__head">
          <h2 className="card__title" id="sec-moves">
            Recent movements
          </h2>
        </div>
        {moves.error ? (
          <ErrorState message={moves.error} onRetry={moves.reload} />
        ) : (moves.data?.data ?? []).length === 0 ? (
          <div className="card__body subtle">No movements yet.</div>
        ) : (
          <div className="table-wrap" tabIndex={0}>
            <table className="table" aria-label="Stock movements">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Item</th>
                  <th>What happened</th>
                  <th className="num">Units</th>
                  <th className="num">Value</th>
                </tr>
              </thead>
              <tbody>
                {(moves.data?.data ?? []).map((m) => (
                  <tr key={m.id}>
                    <td className="nowrap">{formatDate(m.movedOn)}</td>
                    <td>{m.itemName}</td>
                    <td>
                      {MOVE_KIND[m.kind] ?? m.kind}
                      {m.reason || m.reference ? (
                        <div className="cell-sub">{m.reason ?? m.reference}</div>
                      ) : null}
                    </td>
                    <td className="num">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</td>
                    <td className="num nowrap">{formatMoney(m.value, m.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {manager ? <Catalogue items={items.data?.data ?? []} /> : null}

      {dialog === "item" ? (
        <ItemDialog onClose={() => setDialog(null)} onDone={() => done("Item added")} />
      ) : null}
      {dialog === "receive" && branch ? (
        <ReceiveDialog
          branch={branch}
          items={usable}
          onClose={() => setDialog(null)}
          onDone={() => done("Stock received")}
        />
      ) : null}
      {dialog === "out" && branch ? (
        <OutDialog
          branch={branch}
          rows={rows}
          onClose={() => setDialog(null)}
          onDone={() => done("Stock updated")}
        />
      ) : null}
      {dialog === "transfer" && branch ? (
        <TransferDialog
          from={branch}
          to={mine.filter(
            (b) =>
              b.id !== branch.id &&
              b.isActive &&
              b.currency === branch.currency &&
              can("inventory.write", b.id),
          )}
          rows={rows}
          onClose={() => setDialog(null)}
          onDone={() => done("Stock moved")}
        />
      ) : null}
    </div>
  );
}

function Catalogue({ items }: { items: InventoryItem[] }) {
  return (
    <section className="card" aria-labelledby="sec-catalogue">
      <div className="card__head">
        <h2 className="card__title" id="sec-catalogue">
          Catalogue
        </h2>
      </div>
      {items.length === 0 ? (
        <div className="card__body subtle">No items yet.</div>
      ) : (
        <div className="table-wrap" tabIndex={0}>
          <table className="table" aria-label="Catalogue">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Selling price</th>
                <th className="num">Reorder at</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td>
                    {i.name} {i.isActive ? null : <Badge>Not in use</Badge>}
                    <div className="cell-sub">
                      {i.sku}
                      {i.category ? ` · ${i.category}` : ""}
                    </div>
                  </td>
                  <td className="num nowrap">
                    {i.salePrice ? formatMoney(i.salePrice, i.currency) : "Not set"}
                  </td>
                  <td className="num">{i.reorderLevel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ItemDialog({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { branches } = useSession();
  const currencies = [...new Set(branches.map((b) => b.currency))].sort();
  const [v, setV] = useState({
    sku: "",
    name: "",
    category: "",
    unit: "each",
    salePrice: "",
    currency: currencies[0] ?? "AED",
    reorderLevel: "0",
  });
  const f = useSubmit();
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  return (
    <FormDrawer
      title="New item"
      action="Add item"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!/^[A-Za-z0-9._-]{1,40}$/.test(v.sku)) e.sku = "Use letters, digits, dot, dash or underscore.";
        if (!v.name.trim()) e.name = "Give the item a name.";
        if (v.salePrice && !AMOUNT.test(v.salePrice)) e.salePrice = "Use an amount such as 120.00.";
        if (!/^\d+$/.test(v.reorderLevel)) e.reorderLevel = "Use a whole number.";
        if (Object.keys(e).length) return f.setErrors(e);
        void f.run(async () => {
          await api("/inventory/items", {
            method: "POST",
            body: {
              sku: v.sku,
              name: v.name.trim(),
              category: v.category.trim() || undefined,
              unit: v.unit.trim() || "each",
              salePrice: v.salePrice || undefined,
              currency: v.currency,
              reorderLevel: Number(v.reorderLevel),
            },
          });
          onDone();
        });
      }}
    >
      <Field label="Name" error={f.errors.name}>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.name}
            maxLength={120}
            onChange={(e) => set({ name: e.target.value })}
          />
        )}
      </Field>
      <Field label="Item code" error={f.errors.sku} help="A short unique code, such as GI-KIDS-120.">
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.sku}
            maxLength={40}
            onChange={(e) => set({ sku: e.target.value })}
          />
        )}
      </Field>
      <Field label="Category" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.category}
            maxLength={60}
            onChange={(e) => set({ category: e.target.value })}
          />
        )}
      </Field>
      {currencies.length > 1 ? (
        <Field label="Currency">
          {(p) => (
            <select
              {...p}
              className="select"
              value={v.currency}
              onChange={(e) => set({ currency: e.target.value })}
            >
              {currencies.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <Field label={`Selling price (${v.currency})`} optional error={f.errors.salePrice}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="decimal"
            value={v.salePrice}
            onChange={(e) => set({ salePrice: e.target.value })}
          />
        )}
      </Field>
      <Field label="Warn when stock is at or below" error={f.errors.reorderLevel}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="numeric"
            value={v.reorderLevel}
            onChange={(e) => set({ reorderLevel: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function ReceiveDialog({
  branch,
  items,
  onClose,
  onDone,
}: {
  branch: Branch;
  items: InventoryItem[];
  onClose: () => void;
  onDone: () => void;
}) {
  const suppliers = useApi<{ data: Supplier[] }>("/inventory/suppliers");
  const [v, setV] = useState({
    itemId: items[0]?.id ?? "",
    quantity: "",
    unitCost: "",
    method: "cash" as PaymentMethod,
    supplierId: "",
    reference: "",
  });
  const f = useSubmit();
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  return (
    <FormDrawer
      title={`Receive stock at ${branch.name}`}
      action="Receive"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!v.itemId) e.itemId = "Choose an item.";
        if (!/^[1-9]\d{0,5}$/.test(v.quantity)) e.quantity = "Use a whole number above zero.";
        if (!AMOUNT.test(v.unitCost) || Number(v.unitCost) <= 0) e.unitCost = "Use an amount such as 45.00.";
        if (Object.keys(e).length) return f.setErrors(e);
        void f.run(async () => {
          await api("/inventory/receipts", {
            method: "POST",
            body: {
              branchId: branch.id,
              itemId: v.itemId,
              quantity: Number(v.quantity),
              unitCost: v.unitCost,
              method: v.method,
              supplierId: v.supplierId || undefined,
              reference: v.reference.trim() || undefined,
            },
          });
          onDone();
        });
      }}
    >
      {items.length === 0 ? <p className="subtle">There are no items in {branch.currency} yet.</p> : null}
      <Field label="Item" error={f.errors.itemId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.itemId}
            onChange={(e) => set({ itemId: e.target.value })}
          >
            {items.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.sku})
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Units received" error={f.errors.quantity}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="numeric"
            value={v.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
          />
        )}
      </Field>
      <Field label={`Cost per unit (${branch.currency})`} error={f.errors.unitCost}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="decimal"
            value={v.unitCost}
            onChange={(e) => set({ unitCost: e.target.value })}
          />
        )}
      </Field>
      <Field label="Paid by">
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.method}
            onChange={(e) => set({ method: e.target.value as PaymentMethod })}
          >
            {METHODS.map((m) => (
              <option key={m} value={m}>
                {METHOD_LABEL[m]}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Supplier" optional>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.supplierId}
            onChange={(e) => set({ supplierId: e.target.value })}
          >
            <option value="">Not recorded</option>
            {(suppliers.data?.data ?? [])
              .filter((s) => s.isActive)
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label="Delivery note or bill number" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.reference}
            maxLength={80}
            onChange={(e) => set({ reference: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function OutDialog({
  branch,
  rows,
  onClose,
  onDone,
}: {
  branch: Branch;
  rows: StockRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    itemId: rows[0]?.itemId ?? "",
    kind: "issue" as "issue" | "adjustment",
    quantity: "",
    reason: "",
  });
  const f = useSubmit();
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  return (
    <FormDrawer
      title="Give out or correct a count"
      action="Save"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!v.itemId) e.itemId = "Choose an item.";
        const ok =
          v.kind === "issue" ? /^[1-9]\d{0,5}$/.test(v.quantity) : /^-?[1-9]\d{0,5}$/.test(v.quantity);
        if (!ok)
          e.quantity =
            v.kind === "issue"
              ? "Use a whole number above zero."
              : "Use a whole number, minus for missing units.";
        if (v.reason.trim().length < 3) e.reason = "Give a reason of at least 3 characters.";
        if (Object.keys(e).length) return f.setErrors(e);
        void f.run(async () => {
          await api("/inventory/adjustments", {
            method: "POST",
            body: {
              branchId: branch.id,
              itemId: v.itemId,
              kind: v.kind,
              quantity: Number(v.quantity),
              reason: v.reason.trim(),
            },
          });
          onDone();
        });
      }}
    >
      <div className="segmented" role="group" aria-label="What happened">
        <button type="button" aria-pressed={v.kind === "issue"} onClick={() => set({ kind: "issue" })}>
          Given out
        </button>
        <button
          type="button"
          aria-pressed={v.kind === "adjustment"}
          onClick={() => set({ kind: "adjustment" })}
        >
          Count correction
        </button>
      </div>
      <Field label="Item" error={f.errors.itemId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.itemId}
            onChange={(e) => set({ itemId: e.target.value })}
          >
            {rows.map((r) => (
              <option key={r.itemId} value={r.itemId}>
                {r.name} ({r.onHand} on hand)
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field
        label={v.kind === "issue" ? "Units given out" : "Units found or missing"}
        error={f.errors.quantity}
        help={v.kind === "adjustment" ? "Use a minus sign for missing units, such as -2." : undefined}
      >
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
          />
        )}
      </Field>
      <Field label="Reason" error={f.errors.reason}>
        {(p) => (
          <textarea
            {...p}
            className="textarea"
            rows={2}
            maxLength={500}
            value={v.reason}
            onChange={(e) => set({ reason: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}

function TransferDialog({
  from,
  to,
  rows,
  onClose,
  onDone,
}: {
  from: Branch;
  to: Branch[];
  rows: StockRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [v, setV] = useState({
    itemId: rows[0]?.itemId ?? "",
    toBranchId: to[0]?.id ?? "",
    quantity: "",
    note: "",
  });
  const f = useSubmit();
  const set = (p: Partial<typeof v>) => setV({ ...v, ...p });
  return (
    <FormDrawer
      title={`Move stock from ${from.name}`}
      action="Move stock"
      busy={f.busy}
      failure={f.failure}
      onClose={onClose}
      onSubmit={() => {
        const e: Record<string, string> = {};
        if (!v.itemId) e.itemId = "Choose an item.";
        if (!v.toBranchId) e.toBranchId = "Choose a branch.";
        if (!/^[1-9]\d{0,5}$/.test(v.quantity)) e.quantity = "Use a whole number above zero.";
        if (Object.keys(e).length) return f.setErrors(e);
        void f.run(async () => {
          await api("/inventory/transfers", {
            method: "POST",
            body: {
              fromBranchId: from.id,
              toBranchId: v.toBranchId,
              itemId: v.itemId,
              quantity: Number(v.quantity),
              note: v.note.trim() || undefined,
            },
          });
          onDone();
        });
      }}
    >
      <Field label="Item" error={f.errors.itemId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.itemId}
            onChange={(e) => set({ itemId: e.target.value })}
          >
            {rows.map((r) => (
              <option key={r.itemId} value={r.itemId}>
                {r.name} ({r.onHand} on hand)
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="To branch" error={f.errors.toBranchId}>
        {(p) => (
          <select
            {...p}
            className="select"
            value={v.toBranchId}
            onChange={(e) => set({ toBranchId: e.target.value })}
          >
            {to.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <Field label="Units" error={f.errors.quantity}>
        {(p) => (
          <input
            {...p}
            className="input"
            inputMode="numeric"
            value={v.quantity}
            onChange={(e) => set({ quantity: e.target.value })}
          />
        )}
      </Field>
      <Field label="Note" optional>
        {(p) => (
          <input
            {...p}
            className="input"
            value={v.note}
            maxLength={200}
            onChange={(e) => set({ note: e.target.value })}
          />
        )}
      </Field>
    </FormDrawer>
  );
}
