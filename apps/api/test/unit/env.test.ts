import { describe, expect, it } from "vitest";
import { loadEnv } from "../../src/config/env.js";

const base = { DATABASE_URL: "postgresql://x@localhost/db" };

describe("environment", () => {
  it("uses the test payment gateway in development but never switches it on by itself in production", () => {
    expect(loadEnv({ ...base }).PAYMENT_PROVIDER).toBe("sandbox");
    expect(loadEnv({ ...base, NODE_ENV: "production" }).PAYMENT_PROVIDER).toBe("off");
    expect(loadEnv({ ...base, NODE_ENV: "production", PAYMENT_PROVIDER: "sandbox" }).PAYMENT_PROVIDER).toBe(
      "sandbox",
    );
    expect(loadEnv({ ...base }).MESSAGE_PROVIDER).toBe("log");
  });

  it("refuses a short webhook secret without echoing it", () => {
    expect(() => loadEnv({ ...base, PAYMENT_WEBHOOK_SECRET: "short-secret" })).toThrow(
      /PAYMENT_WEBHOOK_SECRET$/,
    );
    expect(() => loadEnv({ ...base, PAYMENT_WEBHOOK_SECRET: "short-secret" })).not.toThrow(/short-secret/);
  });

  it("treats an empty webhook secret as not set (compose passes blank values)", () => {
    expect(loadEnv({ ...base, PAYMENT_WEBHOOK_SECRET: "" }).PAYMENT_WEBHOOK_SECRET).toBeUndefined();
  });
});
