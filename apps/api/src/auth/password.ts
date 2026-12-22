import { hash, verify } from "@node-rs/argon2";
import { SECURITY_POLICY } from "../config/security-policy.js";

// Argon2id is the library default (asserted in test/unit/password.test.ts). Memory 64 MiB per
// docs/SECURITY.md §2.
const OPTIONS = { memoryCost: 65_536, timeCost: 3, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // malformed stored hash: treat as mismatch, never throw details to the caller
  }
}

/**
 * Hash used when the email is unknown, so the response time does not reveal whether an
 * account exists. Computed once, lazily.
 */
let dummyHash: Promise<string> | undefined;
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hashPassword("not-a-real-password-" + Math.random());
  return dummyHash;
}

/**
 * Small local deny-list. The breached-password range check in docs/SECURITY.md §2 needs an
 * external service and is tracked as an open item (CURRENT-STATE.md); it is not simulated here.
 */
const COMMON = new Set([
  "password1234",
  "password12345",
  "password123456",
  "123456789012",
  "qwertyuiop12",
  "qwerty123456",
  "iloveyou1234",
  "welcome12345",
  "letmein12345",
  "administrator",
  "redbeltacademy",
  "redbelt12345",
  "changeme1234",
  "abc123456789",
  "111111111111",
  "000000000000",
  "1234567890ab",
  "passw0rd1234",
  "football1234",
  "karate123456",
]);

export interface PasswordCheck {
  ok: boolean;
  reason?: string;
}

export function checkPasswordPolicy(password: string, email?: string): PasswordCheck {
  if (password.length < SECURITY_POLICY.passwordMinLength)
    return { ok: false, reason: `Use at least ${SECURITY_POLICY.passwordMinLength} characters` };
  if (password.length > SECURITY_POLICY.passwordMaxLength)
    return { ok: false, reason: `Use at most ${SECURITY_POLICY.passwordMaxLength} characters` };
  const lower = password.toLowerCase();
  if (COMMON.has(lower)) return { ok: false, reason: "This password is too common" };
  if (/^(.)\1+$/.test(password)) return { ok: false, reason: "This password is too simple" };
  const local = email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && lower.includes(local))
    return { ok: false, reason: "Do not include your email name in the password" };
  return { ok: true };
}
