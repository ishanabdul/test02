import { z } from "zod";

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** Connection as the non-owner application role (subject to RLS). */
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  /** Origins allowed to call the API with credentials (comma-separated). */
  WEB_ORIGINS: z.string().default("http://localhost:3000"),
  /** Trust X-Forwarded-For from this many proxy hops (0 = direct). */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  /** pino log level. */
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /**
   * Online payment provider. Only "sandbox" (a labelled test gateway that charges nothing) exists until
   * a real provider is chosen (OD-021); "off" hides online payments.
   */
  PAYMENT_PROVIDER: z.enum(["sandbox", "off"]).default("sandbox"),
  /** Secret that signs provider webhooks. Required for any real provider; the sandbox makes one up if unset. */
  PAYMENT_WEBHOOK_SECRET: z.preprocess((v) => (v === "" ? undefined : v), z.string().min(32).optional()),
  /**
   * Message provider. Only "log" exists until WhatsApp/email providers are chosen (OD-022): messages are
   * written to the message log and sent to no one.
   */
  MESSAGE_PROVIDER: z.enum(["log"]).default("log"),
});

export type Env = z.infer<typeof EnvSchema> & { isProduction: boolean; webOrigins: string[] };

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = EnvSchema.safeParse(source);
  if (!parsed.success) {
    // Report variable names only, never values.
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Invalid environment configuration: ${names}`);
  }
  const env = parsed.data;
  return {
    ...env,
    isProduction: env.NODE_ENV === "production",
    // The test gateway records simulated card payments in the books, so production gets it only
    // when someone sets PAYMENT_PROVIDER=sandbox on purpose (e.g. a demo site).
    PAYMENT_PROVIDER:
      env.NODE_ENV === "production" && !source.PAYMENT_PROVIDER ? "off" : env.PAYMENT_PROVIDER,
    webOrigins: env.WEB_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  };
}

export const ENV = Symbol("ENV");
