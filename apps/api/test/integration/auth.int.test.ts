import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SECURITY_POLICY } from "../../src/config/security-policy.js";
import { type Harness, PASSWORD, login, makeBranches, makeUser, startHarness } from "./harness.js";

let h: Harness;
beforeAll(async () => {
  h = await startHarness();
});
afterAll(async () => {
  await h.close();
});

describe("authentication (SEC-001..004)", () => {
  it("wrong password and unknown email give the same generic 401", async () => {
    const u = await makeUser(h, []);
    const a = await h.http.post("/api/v1/auth/login").send({ email: u.email, password: "nope-nope-nope" });
    const b = await h.http
      .post("/api/v1/auth/login")
      .send({ email: "nobody@example.test", password: "nope-nope-nope" });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.code).toBe("INVALID_CREDENTIALS");
    expect(b.body.code).toBe(a.body.code);
    expect(a.body.title).toBe(b.body.title);
  });

  it("sets an httpOnly SameSite=Lax session cookie and never returns the session token in the body", async () => {
    const u = await makeUser(h, []);
    const res = await h.http
      .post("/api/v1/auth/login")
      .send({ email: u.email.toUpperCase(), password: PASSWORD });
    expect(res.status).toBe(200);
    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toMatch(/rb_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|token"/);
    const stored = await h.owner.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(Buffer.from(stored.tokenHash).length).toBe(32); // only the SHA-256 is stored
  });

  it(`locks the account after ${SECURITY_POLICY.maxFailedLogins} failures, even for the right password`, async () => {
    const u = await makeUser(h, []);
    for (let i = 0; i < SECURITY_POLICY.maxFailedLogins; i++) {
      await h.http
        .post("/api/v1/auth/login")
        .send({ email: u.email, password: "wrong-password-x" })
        .expect(401);
    }
    const locked = await h.owner.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(locked.lockedUntil!.getTime()).toBeGreaterThan(Date.now());
    await h.http.post("/api/v1/auth/login").send({ email: u.email, password: PASSWORD }).expect(401);
    const actions = await h.owner.auditLog.findMany({ where: { entityId: u.id }, select: { action: true } });
    expect(actions.map((a) => a.action)).toContain("auth.account.locked");
  });

  it("requires a session for protected routes", async () => {
    await h.http.get("/api/v1/branches").expect(401);
    await h.http.get("/api/v1/branches").set("Cookie", "rb_session=forged").expect(401);
  });

  it("requires the CSRF header on state-changing requests", async () => {
    const [b] = await makeBranches(h, 1);
    const c = await login(h, await makeUser(h, [{ role: "owner", branchId: null }]));
    const noCsrf = await h.http
      .post("/api/v1/branches")
      .set("Cookie", c.cookie)
      .send({ code: "NOCSRF", name: "x y" });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.code).toBe("CSRF_FAILED");
    const wrong = await h.http
      .post(`/api/v1/branches/${b!.id}/deactivate`)
      .set("Cookie", c.cookie)
      .set("X-CSRF-Token", "x".repeat(43))
      .send({});
    expect(wrong.body.code).toBe("CSRF_FAILED");
  });

  it("the CSRF token can be recovered after a reload and is bound to its session", async () => {
    const u = await makeUser(h, [{ role: "owner", branchId: null }]);
    const a = await login(h, u);
    const b = await login(h, u);
    const me = await h.http.get("/api/v1/auth/me").set("Cookie", a.cookie).expect(200);
    expect(me.body.csrfToken).toBe(a.csrf);
    // The token works with its own session...
    await h.http
      .post("/api/v1/auth/logout")
      .set("Cookie", a.cookie)
      .set("X-CSRF-Token", me.body.csrfToken)
      .expect(204);
    // ...but not with another session of the same user.
    const crossed = await h.http
      .post("/api/v1/auth/logout")
      .set("Cookie", b.cookie)
      .set("X-CSRF-Token", a.csrf);
    expect(crossed.body.code).toBe("CSRF_FAILED");
    const stored = await h.owner.$queryRaw<
      { n: bigint }[]
    >`SELECT count(*) AS n FROM information_schema.columns WHERE table_name = 'sessions' AND column_name LIKE 'csrf%'`;
    expect(Number(stored[0]!.n)).toBe(0); // nothing CSRF-related is stored
  });

  it("rejects state-changing requests from a foreign Origin", async () => {
    const c = await login(h, await makeUser(h, [{ role: "owner", branchId: null }]));
    const res = await c.post("/auth/logout", {}, { Origin: "https://evil.example" });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ORIGIN_NOT_ALLOWED");
  });

  it("temporary password: only self-service routes until changed; change revokes old sessions", async () => {
    const u = await makeUser(h, [{ role: "owner", branchId: null }], { mustChange: true });
    const c = await login(h, u);
    expect((await c.get("/branches")).body.code).toBe("PASSWORD_CHANGE_REQUIRED");
    expect((await c.get("/auth/me")).status).toBe(200);
    const weak = await c.post("/auth/change-password", { currentPassword: PASSWORD, newPassword: "short" });
    expect(weak.status).toBe(400);
    const ok = await c.post("/auth/change-password", {
      currentPassword: PASSWORD,
      newPassword: "a brand new passphrase",
    });
    expect(ok.status).toBe(200);
    await c.get("/auth/me").expect(401); // old session revoked
    const c2 = await login(h, u, "a brand new passphrase");
    await c2.get("/branches").expect(200);
  });

  it("logout revokes the session", async () => {
    const c = await login(h, await makeUser(h, [{ role: "owner", branchId: null }]));
    await c.post("/auth/logout").expect(204);
    await c.get("/auth/me").expect(401);
  });

  it("idle timeout is shorter for privileged users", async () => {
    const normal = await login(
      h,
      await makeUser(h, [{ role: "receptionist", branchId: (await makeBranches(h, 1))[0]!.id }]),
    );
    const privileged = await login(h, await makeUser(h, [{ role: "owner", branchId: null }]));
    const fortyMinutesAgo = new Date(Date.now() - 40 * 60 * 1000);
    await h.owner.session.updateMany({
      where: { userId: { in: [normal.userId, privileged.userId] } },
      data: { lastSeenAt: fortyMinutesAgo },
    });
    await normal.get("/auth/me").expect(200);
    await privileged.get("/auth/me").expect(401);
  });

  it("disabling a user ends their sessions immediately", async () => {
    const admin = await login(h, await makeUser(h, [{ role: "owner", branchId: null }]));
    const target = await makeUser(h, []);
    const t = await login(h, target);
    await t.get("/auth/me").expect(200);
    await admin.post(`/users/${target.id}/disable`, { reason: "left the company" }).expect(200);
    await t.get("/auth/me").expect(401);
    await h.http.post("/api/v1/auth/login").send({ email: target.email, password: PASSWORD }).expect(401);
  });

  it("/auth/me reports scope and per-branch permissions", async () => {
    const [b1, b2] = await makeBranches(h, 2);
    const c = await login(
      h,
      await makeUser(h, [
        { role: "branch_manager", branchId: b1!.id },
        { role: "receptionist", branchId: b2!.id },
      ]),
    );
    const me = await c.get("/auth/me").expect(200);
    expect(me.body.branchScope.sort()).toEqual([b1!.id, b2!.id].sort());
    const update = me.body.permissions.find((p: { permission: string }) => p.permission === "branch.update");
    expect(update.branches).toEqual([b1!.id]);
    expect(
      me.body.permissions.find((p: { permission: string }) => p.permission === "branch.create"),
    ).toBeUndefined();
  });
});
