import { Injectable } from "@nestjs/common";
import { minorUnits } from "@redbelt/shared";
import { z } from "zod";
import type { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { lockVersion } from "../common/locking.js";
import { Problems } from "../common/problem.js";
import { dateOnly, IsoDate, Reason, toDate, Uuid } from "../common/schemas.js";
import { PrismaService, type Tx } from "../database/prisma.service.js";
import { branchToday } from "../enrolments/enrolments.service.js";
import { BillingService, type RawLine } from "../finance/billing.service.js";
import { Amount, checkPlaces, Method, PositiveAmount } from "../finance/finance.schemas.js";
import { D, money, post, round, systemAccounts, ZERO } from "../finance/ledger.js";
import type { InventoryItem, StockMovement, Supplier } from "../generated/prisma/client.js";

const Text = (max: number) => z.string().trim().min(1).max(max);
const Qty = z.number().int().min(1).max(100_000);
const Currency = z.string().regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as AED");

export const ItemBody = z.strictObject({
  sku: z.string().regex(/^[A-Za-z0-9._-]{1,40}$/, "Letters, digits, dot, dash or underscore; up to 40"),
  name: Text(120),
  category: z.string().trim().max(60).optional(),
  unit: z.string().trim().min(1).max(20).default("each"),
  salePrice: Amount.optional(),
  currency: Currency,
  reorderLevel: z.number().int().min(0).max(100_000).default(0),
});
export const UpdateItemBody = z
  .strictObject({
    name: Text(120).optional(),
    category: z.string().trim().max(60).nullable().optional(),
    unit: z.string().trim().min(1).max(20).optional(),
    salePrice: Amount.nullable().optional(),
    reorderLevel: z.number().int().min(0).max(100_000).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const SupplierBody = z.strictObject({
  name: Text(120),
  phone: z.string().trim().max(40).optional(),
  email: z.email().optional(),
});
export const UpdateSupplierBody = z
  .strictObject({
    name: Text(120).optional(),
    phone: z.string().trim().max(40).nullable().optional(),
    email: z.email().nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export const ReceiptBody = z.strictObject({
  branchId: Uuid,
  itemId: Uuid,
  quantity: Qty,
  unitCost: PositiveAmount,
  method: Method,
  supplierId: Uuid.optional(),
  reference: z.string().trim().max(80).optional(),
  receivedOn: IsoDate.optional(),
});
export const AdjustBody = z.strictObject({
  branchId: Uuid,
  itemId: Uuid,
  kind: z.enum(["issue", "adjustment"]),
  /** Issue: units given out. Adjustment: units found (+) or missing (-). */
  quantity: z
    .number()
    .int()
    .min(-100_000)
    .max(100_000)
    .refine((n) => n !== 0, "Must not be zero"),
  reason: Reason,
});
export const TransferBody = z
  .strictObject({
    fromBranchId: Uuid,
    toBranchId: Uuid,
    itemId: Uuid,
    quantity: Qty,
    note: z.string().trim().max(200).optional(),
  })
  .refine((v) => v.fromBranchId !== v.toBranchId, { path: ["toBranchId"], message: "Choose another branch" });
export const SaleBody = z.strictObject({
  lines: z
    .array(z.strictObject({ itemId: Uuid, quantity: Qty, unitPrice: Amount.optional() }))
    .min(1)
    .max(30),
  note: z.string().trim().max(300).optional(),
});
export const StockQuery = z.object({ branchId: Uuid.optional() });
export const MovementQuery = z.object({ branchId: Uuid.optional(), itemId: Uuid.optional() });

const itemDto = (i: InventoryItem) => ({
  id: i.id,
  sku: i.sku,
  name: i.name,
  category: i.category,
  unit: i.unit,
  salePrice: i.salePrice === null ? null : money(i.salePrice, i.currency)!,
  currency: i.currency,
  reorderLevel: i.reorderLevel,
  isActive: i.isActive,
  version: i.version,
});
const supplierDto = (s: Supplier) => ({
  id: s.id,
  name: s.name,
  phone: s.phone,
  email: s.email,
  isActive: s.isActive,
  version: s.version,
});
const moveDto = (m: StockMovement & { item?: { name: string; sku: string } }) => ({
  id: m.id,
  branchId: m.branchId,
  itemId: m.itemId,
  itemName: m.item?.name ?? null,
  sku: m.item?.sku ?? null,
  kind: m.kind,
  quantity: m.quantity,
  unitCost: money(m.unitCost, m.currency)!,
  value: money(m.value, m.currency)!,
  currency: m.currency,
  supplierId: m.supplierId,
  studentId: m.studentId,
  invoiceId: m.invoiceId,
  transferId: m.transferId,
  reference: m.reference,
  reason: m.reason,
  movedOn: dateOnly(m.movedOn)!,
  createdAt: m.createdAt.toISOString(),
});

/**
 * Inventory (INV-001..004): an organisation-wide catalogue, stock per branch from an append-only
 * movement ledger, valued at weighted average cost (OD-013 default), posted to the books.
 */
@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
  ) {}

  // ---- catalogue ------------------------------------------------------------------------------------

  private requireRead(access: AccessContext) {
    if (!access.hasAnywhere("inventory.read") && !access.hasAnywhere("inventory.write"))
      throw Problems.forbidden();
  }

  async listItems(access: AccessContext) {
    this.requireRead(access);
    return this.prisma.scoped(access, async (tx) => ({
      data: (await tx.inventoryItem.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] })).map(
        itemDto,
      ),
    }));
  }

  async createItem(access: AccessContext, body: z.infer<typeof ItemBody>, meta: RequestMeta) {
    access.requireOrgWide("inventory.catalogue.manage");
    this.checkCurrency(body.currency, body.salePrice, "salePrice");
    return this.prisma.scoped(access, async (tx) => {
      if (await tx.inventoryItem.findUnique({ where: { sku: body.sku } }))
        throw Problems.conflict("SKU_TAKEN", "Another item already uses this code");
      const row = await tx.inventoryItem.create({
        data: {
          ...body,
          category: body.category || null,
          salePrice: body.salePrice ?? null,
          createdBy: access.userId,
          updatedBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "inventory.item_created",
        "inventory_item",
        row.id,
        null,
        itemDto(row),
        null,
      );
      return itemDto(row);
    });
  }

  async updateItem(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateItemBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("inventory.catalogue.manage");
    return this.prisma.scoped(access, async (tx) => {
      const i = await tx.inventoryItem.findUnique({ where: { id } });
      if (!i) throw Problems.notFound("Item");
      await lockVersion(tx, "inventory_items", id, version, "Item");
      if (body.salePrice) this.checkCurrency(i.currency, body.salePrice, "salePrice");
      const after = await tx.inventoryItem.update({
        where: { id },
        data: {
          ...body,
          ...(body.category !== undefined ? { category: body.category || null } : {}),
          version: { increment: 1 },
          updatedAt: new Date(),
          updatedBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "inventory.item_updated",
        "inventory_item",
        id,
        itemDto(i),
        itemDto(after),
        null,
      );
      return itemDto(after);
    });
  }

  async listSuppliers(access: AccessContext) {
    this.requireRead(access);
    return this.prisma.scoped(access, async (tx) => ({
      data: (await tx.supplier.findMany({ orderBy: [{ isActive: "desc" }, { name: "asc" }] })).map(
        supplierDto,
      ),
    }));
  }

  async createSupplier(access: AccessContext, body: z.infer<typeof SupplierBody>, meta: RequestMeta) {
    access.requireOrgWide("inventory.catalogue.manage");
    return this.prisma.scoped(access, async (tx) => {
      if (await tx.supplier.findUnique({ where: { name: body.name } }))
        throw Problems.conflict("SUPPLIER_EXISTS", "A supplier with this name already exists");
      const row = await tx.supplier.create({
        data: {
          name: body.name,
          phone: body.phone || null,
          email: body.email ?? null,
          createdBy: access.userId,
        },
      });
      await this.log(
        tx,
        access,
        meta,
        "inventory.supplier_created",
        "supplier",
        row.id,
        null,
        supplierDto(row),
        null,
      );
      return supplierDto(row);
    });
  }

  async updateSupplier(
    access: AccessContext,
    id: string,
    version: number,
    body: z.infer<typeof UpdateSupplierBody>,
    meta: RequestMeta,
  ) {
    access.requireOrgWide("inventory.catalogue.manage");
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.supplier.findUnique({ where: { id } });
      if (!s) throw Problems.notFound("Supplier");
      await lockVersion(tx, "suppliers", id, version, "Supplier");
      const after = await tx.supplier.update({ where: { id }, data: { ...body, version: { increment: 1 } } });
      await this.log(
        tx,
        access,
        meta,
        "inventory.supplier_updated",
        "supplier",
        id,
        supplierDto(s),
        supplierDto(after),
        null,
      );
      return supplierDto(after);
    });
  }

  // ---- stock ----------------------------------------------------------------------------------------

  async stock(access: AccessContext, q: z.infer<typeof StockQuery>) {
    this.requireRead(access);
    const scope = access.resolveBranchFilter("inventory.read", q.branchId ? [q.branchId] : undefined);
    return this.prisma.scoped(access, async (tx) => {
      const g = await tx.stockMovement.groupBy({
        by: ["branchId", "itemId", "currency"],
        where: scope === "all" ? {} : { branchId: { in: [...scope] } },
        _sum: { quantity: true, value: true },
      });
      const totals = new Map<string, ReturnType<typeof D>>();
      for (const x of g) totals.set(x.currency, (totals.get(x.currency) ?? ZERO).plus(D(x._sum.value ?? 0)));
      const items = await tx.inventoryItem.findMany({
        where: { id: { in: [...new Set(g.map((x) => x.itemId))] } },
      });
      return {
        totals: [...totals].map(([currency, v]) => ({ currency, value: money(v, currency)! })),
        data: g
          .map((x) => {
            const item = items.find((i) => i.id === x.itemId)!;
            const qty = x._sum.quantity ?? 0;
            const value = D(x._sum.value ?? 0);
            return {
              branchId: x.branchId,
              itemId: x.itemId,
              sku: item.sku,
              name: item.name,
              unit: item.unit,
              onHand: qty,
              value: money(value, x.currency)!,
              averageCost: money(qty > 0 ? round(value.div(qty), x.currency) : ZERO, x.currency)!,
              currency: x.currency,
              reorderLevel: item.reorderLevel,
              low: qty <= item.reorderLevel,
            };
          })
          .sort((a, b) => a.name.localeCompare(b.name) || a.branchId.localeCompare(b.branchId)),
      };
    });
  }

  async movements(access: AccessContext, q: z.infer<typeof MovementQuery>) {
    this.requireRead(access);
    const scope = access.resolveBranchFilter("inventory.read", q.branchId ? [q.branchId] : undefined);
    return this.prisma.scoped(access, async (tx) => {
      const rows = await tx.stockMovement.findMany({
        where: {
          ...(scope === "all" ? {} : { branchId: { in: [...scope] } }),
          ...(q.itemId ? { itemId: q.itemId } : {}),
        },
        include: { item: { select: { name: true, sku: true } } },
        orderBy: { createdAt: "desc" },
        take: 200,
      });
      return { data: rows.map(moveDto) };
    });
  }

  async receive(access: AccessContext, body: z.infer<typeof ReceiptBody>, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const { branch, item } = await this.place(tx, access, body.branchId, body.itemId);
      if (!checkPlaces(body.unitCost, item.currency))
        throw Problems.validation([
          { path: "unitCost", message: `At most ${minorUnits(item.currency)} decimal places` },
        ]);
      if (body.supplierId && !(await tx.supplier.findUnique({ where: { id: body.supplierId } })))
        throw Problems.validation([{ path: "supplierId", message: "Choose a supplier" }]);
      const today = await branchToday(tx, branch.id);
      const on = body.receivedOn ?? today;
      if (on > today)
        throw Problems.validation([{ path: "receivedOn", message: "Must not be in the future" }]);
      const value = round(D(body.unitCost).times(body.quantity), item.currency);
      const m = await this.move(tx, access, {
        branchId: branch.id,
        itemId: item.id,
        kind: "receipt",
        quantity: body.quantity,
        unitCost: D(body.unitCost),
        value,
        currency: item.currency,
        movedOn: on,
        supplierId: body.supplierId ?? null,
        reference: body.reference ?? null,
      });
      const acc = await systemAccounts(tx);
      await this.postFor(tx, access, m, `Stock received: ${item.name}`, [
        { accountId: acc.inventory, debit: value },
        { accountId: acc[body.method], credit: value },
      ]);
      await this.log(
        tx,
        access,
        meta,
        "inventory.received",
        "stock_movement",
        m.id,
        null,
        moveDto(m),
        branch.id,
      );
      return moveDto(m);
    });
  }

  async adjust(access: AccessContext, body: z.infer<typeof AdjustBody>, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const { branch, item } = await this.place(tx, access, body.branchId, body.itemId);
      const qty = body.kind === "issue" ? -Math.abs(body.quantity) : body.quantity;
      const today = await branchToday(tx, branch.id);
      const cost = await this.costOut(tx, branch.id, item, qty);
      const m = await this.move(tx, access, {
        branchId: branch.id,
        itemId: item.id,
        kind: body.kind,
        quantity: qty,
        unitCost: cost.unit,
        value: cost.value,
        currency: item.currency,
        movedOn: today,
        reason: body.reason,
      });
      const acc = await systemAccounts(tx);
      const v = cost.value.abs();
      await this.postFor(
        tx,
        access,
        m,
        `${body.kind === "issue" ? "Stock given out" : "Stock count"}: ${item.name}`,
        qty < 0
          ? [
              { accountId: acc.stock_writeoff, debit: v },
              { accountId: acc.inventory, credit: v },
            ]
          : [
              { accountId: acc.inventory, debit: v },
              { accountId: acc.stock_writeoff, credit: v },
            ],
      );
      await this.log(
        tx,
        access,
        meta,
        `inventory.${body.kind}`,
        "stock_movement",
        m.id,
        null,
        moveDto(m),
        branch.id,
        body.reason,
      );
      return moveDto(m);
    });
  }

  async transfer(access: AccessContext, body: z.infer<typeof TransferBody>, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const from = await this.place(tx, access, body.fromBranchId, body.itemId);
      const to = await this.place(tx, access, body.toBranchId, body.itemId);
      const transferId = crypto.randomUUID();
      const cost = await this.costOut(tx, from.branch.id, from.item, -body.quantity);
      const out = await this.move(tx, access, {
        branchId: from.branch.id,
        itemId: from.item.id,
        kind: "transfer_out",
        quantity: -body.quantity,
        unitCost: cost.unit,
        value: cost.value,
        currency: from.item.currency,
        movedOn: await branchToday(tx, from.branch.id),
        transferId,
        reference: body.note ?? null,
      });
      const inn = await this.move(tx, access, {
        branchId: to.branch.id,
        itemId: to.item.id,
        kind: "transfer_in",
        quantity: body.quantity,
        unitCost: cost.unit,
        value: cost.value.abs(),
        currency: to.item.currency,
        movedOn: await branchToday(tx, to.branch.id),
        transferId,
        reference: body.note ?? null,
      });
      // Each branch's books stay balanced through the transfers-between-branches account, which nets
      // to zero across the organisation.
      const acc = await systemAccounts(tx);
      const v = cost.value.abs();
      await this.postFor(tx, access, out, `Stock sent: ${from.item.name}`, [
        { accountId: acc.interbranch, debit: v },
        { accountId: acc.inventory, credit: v },
      ]);
      await this.postFor(tx, access, inn, `Stock received from another branch: ${to.item.name}`, [
        { accountId: acc.inventory, debit: v },
        { accountId: acc.interbranch, credit: v },
      ]);
      await this.log(
        tx,
        access,
        meta,
        "inventory.transferred",
        "stock_movement",
        out.id,
        null,
        { out: moveDto(out), in: moveDto(inn) },
        from.branch.id,
      );
      return { out: moveDto(out), in: moveDto(inn) };
    });
  }

  /** Sell items to a student: an invoice at their home branch, stock out at average cost, cost of sales posted. */
  async sell(access: AccessContext, studentId: string, body: z.infer<typeof SaleBody>, meta: RequestMeta) {
    return this.prisma.scoped(access, async (tx) => {
      const s = await tx.student.findUnique({
        where: { id: studentId },
        include: { registeredBranch: true },
      });
      if (
        !s ||
        !(
          access.can("student.read", s.registeredBranchId) || access.can("finance.read", s.registeredBranchId)
        )
      )
        throw Problems.notFound("Student");
      const branchId = s.registeredBranchId;
      access.requireAt("inventory.write", branchId);
      access.requireAt("invoice.write", branchId);
      const currency = s.registeredBranch.currency;
      const acc = await systemAccounts(tx);
      const lines: RawLine[] = [];
      const picked: { item: InventoryItem; quantity: number }[] = [];
      for (const [i, l] of body.lines.entries()) {
        const item = await tx.inventoryItem.findUnique({ where: { id: l.itemId } });
        if (!item || !item.isActive)
          throw Problems.validation([{ path: `lines.${i}.itemId`, message: "Choose an item in use" }]);
        if (item.currency !== currency)
          throw Problems.validation([
            {
              path: `lines.${i}.itemId`,
              message: `This item is priced in ${item.currency}, not ${currency}`,
            },
          ]);
        const price = l.unitPrice ?? (item.salePrice === null ? null : D(item.salePrice).toFixed());
        if (price === null)
          throw Problems.validation([
            { path: `lines.${i}.unitPrice`, message: "Give a price: the item has none" },
          ]);
        if (!checkPlaces(price, currency))
          throw Problems.validation([
            { path: `lines.${i}.unitPrice`, message: `At most ${minorUnits(currency)} decimal places` },
          ]);
        lines.push({
          kind: "product",
          description: item.name,
          quantity: l.quantity,
          unitPrice: price,
          discount: "0",
          accountId: acc.sales_income,
        });
        picked.push({ item, quantity: l.quantity });
      }
      const inv = await this.billing.issue(tx, access, {
        branchId,
        studentId,
        membershipId: null,
        currency,
        lines,
        note: body.note,
      });
      const today = await branchToday(tx, branchId);
      for (const p of picked) {
        const cost = await this.costOut(tx, branchId, p.item, -p.quantity);
        const m = await this.move(tx, access, {
          branchId,
          itemId: p.item.id,
          kind: "sale",
          quantity: -p.quantity,
          unitCost: cost.unit,
          value: cost.value,
          currency,
          movedOn: today,
          studentId,
          invoiceId: inv.id,
          reference: inv.number,
        });
        const v = cost.value.abs();
        if (v.gt(0))
          await this.postFor(tx, access, m, `Cost of ${p.item.name} sold on ${inv.number}`, [
            { accountId: acc.cogs, debit: v },
            { accountId: acc.inventory, credit: v },
          ]);
      }
      await this.log(
        tx,
        access,
        meta,
        "inventory.sold",
        "invoice",
        inv.id,
        null,
        { invoice: inv.number, lines: body.lines },
        branchId,
      );
      return inv;
    });
  }

  // ---- internals ------------------------------------------------------------------------------------

  private checkCurrency(currency: string, amount: string | undefined, path: string) {
    try {
      minorUnits(currency);
    } catch {
      throw Problems.validation([{ path: "currency", message: "This currency is not supported" }]);
    }
    if (amount && !checkPlaces(amount, currency))
      throw Problems.validation([{ path, message: `At most ${minorUnits(currency)} decimal places` }]);
  }

  /** The branch (visible, writable, same currency as the item) and the active item. */
  private async place(tx: Tx, access: AccessContext, branchId: string, itemId: string) {
    const branch = await tx.branch.findUnique({ where: { id: branchId } });
    if (!branch || !(access.can("inventory.read", branchId) || access.can("inventory.write", branchId)))
      throw Problems.notFound("Branch");
    access.requireAt("inventory.write", branchId);
    const item = await tx.inventoryItem.findUnique({ where: { id: itemId } });
    if (!item || !item.isActive)
      throw Problems.validation([{ path: "itemId", message: "Choose an item in use" }]);
    if (item.currency !== branch.currency)
      throw Problems.business(
        "CURRENCY_MISMATCH",
        `This item is valued in ${item.currency}, but the branch uses ${branch.currency}`,
      );
    return { branch, item };
  }

  /**
   * Weighted average cost for units leaving (qty < 0) or found (qty > 0). Takes the stock lock first,
   * so the average cannot change before the movement is written. The last units out take the rest of
   * the value, so no rounding residue stays on an empty shelf.
   */
  private async costOut(tx: Tx, branchId: string, item: InventoryItem, qty: number) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`stock:${branchId}:${item.id}`}))`;
    const g = await tx.stockMovement.aggregate({
      where: { branchId, itemId: item.id },
      _sum: { quantity: true, value: true },
    });
    const onHand = g._sum.quantity ?? 0;
    const value = D(g._sum.value ?? 0);
    if (qty < 0 && onHand + qty < 0)
      throw Problems.conflict("NOT_ENOUGH_STOCK", `Only ${onHand} ${item.unit} in stock at this branch`);
    const unit = onHand > 0 ? value.div(onHand) : ZERO;
    const v = qty < 0 && onHand + qty === 0 ? value.negated() : round(unit.times(qty), item.currency);
    return { unit: unit.toDecimalPlaces(4), value: v };
  }

  private async move(
    tx: Tx,
    access: AccessContext,
    m: {
      branchId: string;
      itemId: string;
      kind: string;
      quantity: number;
      unitCost: ReturnType<typeof D>;
      value: ReturnType<typeof D>;
      currency: string;
      movedOn: string;
      supplierId?: string | null;
      studentId?: string | null;
      invoiceId?: string | null;
      transferId?: string | null;
      reference?: string | null;
      reason?: string | null;
    },
  ) {
    try {
      return await tx.stockMovement.create({
        data: {
          ...m,
          unitCost: m.unitCost.toFixed(),
          value: m.value.toFixed(),
          movedOn: toDate(m.movedOn),
          createdBy: access.userId,
        },
        include: { item: { select: { name: true, sku: true } } },
      });
    } catch (e) {
      if (String((e as Error).message).includes("not enough stock"))
        throw Problems.conflict("NOT_ENOUGH_STOCK", "There is not enough stock at this branch");
      throw e;
    }
  }

  private async postFor(
    tx: Tx,
    access: AccessContext,
    m: StockMovement,
    memo: string,
    lines: { accountId: string; debit?: ReturnType<typeof D>; credit?: ReturnType<typeof D> }[],
  ) {
    if (lines.every((l) => (l.debit ?? l.credit ?? ZERO).isZero())) return;
    const journalId = await post(tx, access, {
      branchId: m.branchId,
      date: dateOnly(m.movedOn)!,
      currency: m.currency,
      sourceType: "stock",
      sourceId: m.id,
      memo,
      lines,
    });
    await tx.stockMovement.update({ where: { id: m.id }, data: { journalEntryId: journalId } });
  }

  private log(
    tx: Tx,
    access: AccessContext,
    meta: RequestMeta,
    action: string,
    entity: string,
    entityId: string,
    before: unknown,
    after: unknown,
    branchId: string | null,
    reason: string | null = null,
  ) {
    return this.audit.record(tx, {
      actorUserId: access.userId,
      branchId,
      action,
      entity,
      entityId,
      before: before ?? undefined,
      after: after ?? undefined,
      reason,
      ip: meta.ip,
      requestId: meta.requestId,
    });
  }
}
