import { describe, expect, it } from "vitest";
import { checkPasswordPolicy, hashPassword, verifyPassword } from "../../src/auth/password.js";
import { safeEqual, sha256, temporaryPassword } from "../../src/auth/tokens.js";
import { parseIfMatch } from "../../src/common/validation.js";

describe("passwords", () => {
  it("hashes with Argon2id at 64 MiB and verifies", async () => {
    const h = await hashPassword("correct horse battery staple");
    expect(h.startsWith("$argon2id$")).toBe(true);
    expect(h).toContain("m=65536");
    expect(await verifyPassword(h, "correct horse battery staple")).toBe(true);
    expect(await verifyPassword(h, "wrong")).toBe(false);
    expect(await verifyPassword("not-a-hash", "x")).toBe(false);
  });

  it("enforces the documented policy", () => {
    expect(checkPasswordPolicy("short").ok).toBe(false);
    expect(checkPasswordPolicy("password1234").ok).toBe(false);
    expect(checkPasswordPolicy("aaaaaaaaaaaaaa").ok).toBe(false);
    expect(checkPasswordPolicy("maryam-loves-karate", "maryam@example.test").ok).toBe(false);
    expect(checkPasswordPolicy("a sensible long passphrase").ok).toBe(true);
  });
});

describe("tokens", () => {
  it("temporary passwords are 20 chars from the unambiguous alphabet and differ", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const p = temporaryPassword();
      expect(p).toMatch(/^[A-HJ-NP-Za-km-z2-9]{20}$/);
      seen.add(p);
    }
    expect(seen.size).toBe(200);
  });

  it("compares hashes in constant time", () => {
    expect(safeEqual(sha256("a"), sha256("a"))).toBe(true);
    expect(safeEqual(sha256("a"), sha256("b"))).toBe(false);
    expect(safeEqual(sha256("a"), new Uint8Array(3))).toBe(false);
  });
});

describe("If-Match", () => {
  it("accepts weak and strong version tags; rejects missing/garbage with 428", () => {
    expect(parseIfMatch('W/"3"')).toBe(3);
    expect(parseIfMatch('"12"')).toBe(12);
    for (const bad of [undefined, "", "3", 'W/"x"', '"1" , "2"']) {
      expect(() => parseIfMatch(bad)).toThrowError(/If-Match/);
    }
  });
});
