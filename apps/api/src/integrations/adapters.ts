import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Env } from "../config/env.js";
import type { MessageChannel, OutboundMessage, PaymentEvent, PaymentGateway, SendResult } from "./ports.js";

/** TEST adapter: records the message in the log only. Nothing leaves the system. */
export class LogMessageChannel implements MessageChannel {
  readonly provider = "log";
  readonly isTest = true;
  send(_m: OutboundMessage): Promise<SendResult> {
    return Promise.resolve({ status: "simulated", providerMessageId: `log_${randomUUID()}`, error: null });
  }
}

/** Five minutes either side: older or future-dated events are refused (replay protection). */
export const WEBHOOK_TOLERANCE_MS = 5 * 60_000;

const SandboxEvent = z.strictObject({
  id: z.string().min(8).max(100),
  type: z.enum(["payment.succeeded", "payment.failed"]),
  ref: z.string().min(8).max(100),
  amount: z.string().regex(/^\d{1,10}(\.\d{1,3})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  reason: z.string().max(200).optional(),
});

export class WebhookRejected extends Error {}

/**
 * TEST gateway. It charges nothing: staff simulate the customer's payment on a page marked as a test.
 * Its webhooks use the same checks a real provider's will: HMAC-SHA256 over "timestamp.body", a
 * timestamp tolerance, and one row per event id.
 */
export class SandboxGateway implements PaymentGateway {
  readonly provider = "sandbox";
  readonly isTest = true;
  constructor(private readonly secret: string) {}

  createIntent(): Promise<{ providerRef: string }> {
    return Promise.resolve({ providerRef: `sbx_${randomBytes(12).toString("hex")}` });
  }

  sign(rawBody: string, timestamp: number): string {
    return createHmac("sha256", this.secret).update(`${timestamp}.${rawBody}`).digest("hex");
  }

  parseWebhook(rawBody: Buffer, headers: Record<string, string | undefined>, now: Date): PaymentEvent {
    const ts = Number(headers["x-sandbox-timestamp"]);
    const sig = headers["x-sandbox-signature"] ?? "";
    if (!Number.isFinite(ts) || Math.abs(now.getTime() - ts * 1000) > WEBHOOK_TOLERANCE_MS)
      throw new WebhookRejected("timestamp outside tolerance");
    const expected = Buffer.from(this.sign(rawBody.toString("utf8"), ts), "hex");
    const given = Buffer.from(/^[0-9a-f]{64}$/.test(sig) ? sig : "", "hex");
    if (given.length !== expected.length || !timingSafeEqual(given, expected))
      throw new WebhookRejected("bad signature");
    let json: unknown;
    try {
      json = JSON.parse(rawBody.toString("utf8"));
    } catch {
      throw new WebhookRejected("not JSON");
    }
    const e = SandboxEvent.safeParse(json);
    if (!e.success) throw new WebhookRejected("unexpected shape");
    return {
      eventId: e.data.id,
      providerRef: e.data.ref,
      outcome: e.data.type === "payment.succeeded" ? "succeeded" : "failed",
      amount: e.data.amount,
      currency: e.data.currency,
      failureReason: e.data.reason ?? null,
    };
  }
}

export function makeGateway(env: Env): PaymentGateway | null {
  if (env.PAYMENT_PROVIDER === "off") return null;
  return new SandboxGateway(env.PAYMENT_WEBHOOK_SECRET ?? randomBytes(32).toString("hex"));
}

export function makeMessageChannel(_env: Env): MessageChannel {
  return new LogMessageChannel();
}
