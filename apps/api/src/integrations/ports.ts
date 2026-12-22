/**
 * Provider-independent ports (ARCHITECTURE §7, redbelt-integrations). Core modules depend only on
 * these interfaces; each provider is an adapter. The adapters built so far are TEST adapters and are
 * labelled as such everywhere they appear: they never send a message or move money.
 */

export interface OutboundMessage {
  channel: "whatsapp" | "email";
  templateKey: string;
  locale: string;
  recipient: string;
  body: string;
}

export interface SendResult {
  /** "simulated" for test adapters, "sent" only when a real provider accepted the message. */
  status: "simulated" | "sent" | "failed";
  providerMessageId: string | null;
  error: string | null;
}

export interface MessageChannel {
  readonly provider: string;
  readonly isTest: boolean;
  send(message: OutboundMessage): Promise<SendResult>;
}

export interface CheckoutSession {
  providerRef: string;
}

/** A provider event, already checked for signature, freshness and shape. */
export interface PaymentEvent {
  eventId: string;
  providerRef: string;
  outcome: "succeeded" | "failed";
  amount: string;
  currency: string;
  failureReason: string | null;
}

export interface PaymentGateway {
  readonly provider: string;
  readonly isTest: boolean;
  createIntent(input: { amount: string; currency: string; reference: string }): Promise<CheckoutSession>;
  /** Verify the signature and timestamp of a raw webhook and parse it; throws on anything invalid. */
  parseWebhook(rawBody: Buffer, headers: Record<string, string | undefined>, now: Date): PaymentEvent;
}

export const MESSAGE_CHANNEL = Symbol("MESSAGE_CHANNEL");
export const PAYMENT_GATEWAY = Symbol("PAYMENT_GATEWAY");
