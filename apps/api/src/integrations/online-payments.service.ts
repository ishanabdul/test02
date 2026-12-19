import { Inject, Injectable, Logger } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { AccessContext } from "../access/access-context.js";
import { AuditService } from "../audit/audit.service.js";
import type { RequestMeta } from "../auth/auth.service.js";
import { Problems } from "../common/problem.js";
import { PrismaService } from "../database/prisma.service.js";
import { BillingService } from "../finance/billing.service.js";
import { D, money } from "../finance/ledger.js";
import type { PaymentIntent } from "../generated/prisma/client.js";
import { SandboxGateway, WebhookRejected } from "./adapters.js";
import { PAYMENT_GATEWAY, type PaymentEvent, type PaymentGateway } from "./ports.js";

export const SimulateBody = z.strictObject({ outcome: z.enum(["succeeded", "failed"]) });

const dto = (p: PaymentIntent, testMode: boolean) => ({
  id: p.id,
  branchId: p.branchId,
  studentId: p.studentId,
  invoiceId: p.invoiceId,
  amount: money(p.amount, p.currency)!,
  currency: p.currency,
  provider: p.provider,
  status: p.status,
  paymentId: p.paymentId,
  failureReason: p.failureReason,
  testMode,
  /** Where the payer goes. For the sandbox this is a staff-only test page in this app. */
  checkoutPath: p.provider === "sandbox" ? `/pay/sandbox/${p.id}` : null,
  createdAt: p.createdAt.toISOString(),
  version: p.version,
});

/**
 * Online payments (PGW-001..004). A link starts a pending intent; only a verified provider event
 * (signature, timestamp, one row per event id) turns it into a recorded payment. The browser
 * returning from a checkout page proves nothing and changes nothing.
 */
@Injectable()
export class OnlinePaymentsService {
  private readonly logger = new Logger("OnlinePayments");
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly billing: BillingService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway | null,
  ) {}

  private get gw() {
    if (!this.gateway) throw Problems.conflict("PAYMENTS_OFF", "Online payments are switched off");
    return this.gateway;
  }

  async createLink(access: AccessContext, invoiceId: string, meta: RequestMeta) {
    const gw = this.gw;
    return this.prisma.scoped(access, async (tx) => {
      const inv = await tx.invoice.findUnique({
        where: { id: invoiceId },
        include: { allocations: { select: { amount: true } } },
      });
      if (!inv || !access.can("finance.read", inv.branchId)) throw Problems.notFound("Invoice");
      access.requireAt("payment.write", inv.branchId);
      if (inv.status !== "issued")
        throw Problems.conflict("INVOICE_NOT_OPEN", "Only an unpaid issued invoice can be paid online");
      const due = inv.allocations.reduce((a, x) => a.minus(D(x.amount)), D(inv.total));
      if (!due.gt(0)) throw Problems.conflict("INVOICE_PAID", "This invoice is already paid");
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`paylink:${invoiceId}`}))`;
      const open = await tx.paymentIntent.findFirst({
        where: { invoiceId, status: "pending", provider: gw.provider },
      });
      if (open && D(open.amount).equals(due)) return dto(open, gw.isTest);
      if (open)
        await tx.paymentIntent.update({
          where: { id: open.id },
          data: {
            status: "cancelled",
            failureReason: "Replaced by a new link",
            version: { increment: 1 },
            updatedAt: new Date(),
          },
        });
      const session = await gw.createIntent({
        amount: due.toFixed(),
        currency: inv.currency,
        reference: inv.number,
      });
      const row = await tx.paymentIntent.create({
        data: {
          branchId: inv.branchId,
          studentId: inv.studentId,
          invoiceId,
          amount: due.toFixed(),
          currency: inv.currency,
          provider: gw.provider,
          providerRef: session.providerRef,
          createdBy: access.userId,
        },
      });
      await this.audit.record(tx, {
        actorUserId: access.userId,
        branchId: inv.branchId,
        action: "payment.link_created",
        entity: "payment_intent",
        entityId: row.id,
        after: dto(row, gw.isTest),
        ip: meta.ip,
        requestId: meta.requestId,
      });
      return dto(row, gw.isTest);
    });
  }

  async listForInvoice(access: AccessContext, invoiceId: string) {
    return this.prisma.scoped(access, async (tx) => {
      const inv = await tx.invoice.findUnique({ where: { id: invoiceId } });
      if (!inv || !access.can("finance.read", inv.branchId)) throw Problems.notFound("Invoice");
      const rows = await tx.paymentIntent.findMany({ where: { invoiceId }, orderBy: { createdAt: "desc" } });
      return {
        enabled: !!this.gateway,
        testMode: this.gateway?.isTest ?? false,
        data: rows.map((r) => dto(r, r.provider === "sandbox")),
      };
    });
  }

  async get(access: AccessContext, id: string) {
    return this.prisma.scoped(access, async (tx) => {
      const p = await tx.paymentIntent.findUnique({
        where: { id },
        include: { invoice: { select: { number: true } } },
      });
      if (!p || !(access.can("finance.read", p.branchId) || access.can("payment.write", p.branchId)))
        throw Problems.notFound("Payment link");
      return { ...dto(p, p.provider === "sandbox"), invoiceNumber: p.invoice.number };
    });
  }

  /**
   * TEST ONLY: plays the payer and the provider. Builds the event the sandbox provider would send,
   * signs it, and feeds it through the same webhook path as a real provider.
   */
  async simulate(access: AccessContext, id: string, outcome: "succeeded" | "failed") {
    const gw = this.gw;
    if (!(gw instanceof SandboxGateway)) throw Problems.notFound("Payment link");
    const p = await this.prisma.scoped(access, async (tx) => {
      const row = await tx.paymentIntent.findUnique({ where: { id } });
      if (!row || !(access.can("finance.read", row.branchId) || access.can("payment.write", row.branchId)))
        throw Problems.notFound("Payment link");
      access.requireAt("payment.write", row.branchId);
      if (row.provider !== "sandbox") throw Problems.notFound("Payment link");
      return row;
    });
    if (p.status !== "pending")
      throw Problems.conflict("LINK_CLOSED", `This payment link is already ${p.status}`);
    const body = JSON.stringify({
      id: `evt_${randomUUID()}`,
      type: outcome === "succeeded" ? "payment.succeeded" : "payment.failed",
      ref: p.providerRef,
      amount: D(p.amount).toFixed(),
      currency: p.currency,
      ...(outcome === "failed" ? { reason: "Card declined (simulated)" } : {}),
    });
    const ts = Math.floor(Date.now() / 1000);
    await this.handleWebhook("sandbox", Buffer.from(body), {
      "x-sandbox-timestamp": String(ts),
      "x-sandbox-signature": gw.sign(body, ts),
    });
    return this.get(access, id);
  }

  /** The provider's webhook. Public, so everything rests on the signature check. */
  async handleWebhook(
    provider: string,
    raw: Buffer | undefined,
    headers: Record<string, string | undefined>,
  ) {
    const gw = this.gateway;
    if (!gw || gw.provider !== provider || !raw) throw Problems.notFound("Webhook");
    let event: PaymentEvent;
    try {
      event = gw.parseWebhook(raw, headers, new Date());
    } catch (e) {
      if (e instanceof WebhookRejected) {
        this.logger.warn(`webhook rejected: ${e.message}`);
        throw Problems.validation([{ path: "signature", message: "Webhook could not be verified" }]);
      }
      throw e;
    }
    const [owner] = await this.prisma.$queryRaw<
      { intent_id: string; branch_id: string; created_by: string | null }[]
    >`
      SELECT intent_id, branch_id, created_by FROM payment_intent_owner(${provider}, ${event.providerRef})`;
    if (!owner) throw Problems.notFound("Payment");
    // Work as the person who created the link, limited to that branch and to recording the payment.
    const access = new AccessContext(owner.created_by ?? "00000000-0000-0000-0000-000000000000", [
      { branchId: owner.branch_id, permissions: ["finance.read", "payment.write"] },
    ]);
    const meta: RequestMeta = {
      ip: null,
      userAgent: `webhook:${provider}`,
      requestId: `webhook:${event.eventId}`,
    };

    const state = await this.prisma.scoped(access, async (tx) => ({
      seen: await tx.webhookEvent.findUnique({
        where: { provider_eventId: { provider, eventId: event.eventId } },
      }),
      intent: await tx.paymentIntent.findUniqueOrThrow({ where: { id: owner.intent_id } }),
    }));
    if (state.seen) return { result: "duplicate" };
    const intent = state.intent;
    let result: string;
    let paymentId: string | null = null;
    if (intent.status !== "pending") result = `ignored: already ${intent.status}`;
    else if (event.currency !== intent.currency || !D(event.amount).equals(D(intent.amount)))
      result = "failed: amount or currency does not match";
    else if (event.outcome === "failed") result = "failed";
    else {
      // Idempotent on the provider reference: a retried event never records a second payment.
      const r = await this.billing.recordPayment(
        access,
        intent.studentId,
        {
          amount: money(intent.amount, intent.currency)!,
          method: "card",
          reference: `Online payment (${provider}) ${intent.providerRef}`.slice(0, 100),
          invoiceIds: [intent.invoiceId],
        },
        `pgw:${provider}:${intent.providerRef}`,
        meta,
      );
      paymentId = r.payment.id;
      result = "succeeded";
    }
    return this.prisma.scoped(access, async (tx) => {
      try {
        await tx.webhookEvent.create({
          data: {
            branchId: intent.branchId,
            provider,
            eventId: event.eventId,
            intentId: intent.id,
            payload: JSON.parse(raw.toString("utf8")) as object,
            result,
          },
        });
      } catch (e) {
        if ((e as { code?: string }).code === "P2002") return { result: "duplicate" };
        throw e;
      }
      if (!result.startsWith("ignored")) {
        const n = await tx.paymentIntent.updateMany({
          where: { id: intent.id, status: "pending" },
          data:
            result === "succeeded"
              ? { status: "succeeded", paymentId, version: { increment: 1 }, updatedAt: new Date() }
              : {
                  status: "failed",
                  failureReason:
                    result === "failed"
                      ? (event.failureReason ?? "Payment failed")
                      : result.replace(/^failed: /, ""),
                  version: { increment: 1 },
                  updatedAt: new Date(),
                },
        });
        if (n.count)
          await this.audit.record(tx, {
            actorUserId: null,
            branchId: intent.branchId,
            action: `payment.online_${result === "succeeded" ? "succeeded" : "failed"}`,
            entity: "payment_intent",
            entityId: intent.id,
            after: { eventId: event.eventId, result, paymentId },
            ip: null,
            requestId: meta.requestId,
          });
      }
      return { result };
    });
  }
}
