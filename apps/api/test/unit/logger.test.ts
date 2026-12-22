import { EventEmitter } from "node:events";
import { Writable } from "node:stream";
import { describe, expect, it } from "vitest";
import { createLogger, PinoNestLogger, requestLogMiddleware } from "../../src/common/logger.js";

function capture() {
  const lines: Record<string, unknown>[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      for (const l of String(chunk).split("\n").filter(Boolean)) lines.push(JSON.parse(l));
      cb();
    },
  });
  return { lines, logger: createLogger({ level: "trace" }, stream) };
}

const flush = () => new Promise((r) => setImmediate(r));

describe("structured logger", () => {
  it("redacts sensitive fields at top level and nested", async () => {
    const { lines, logger } = capture();
    logger.info({
      password: "hunter2",
      user: { newPassword: "n3w", emiratesId: "784-1990-1234567-1" },
      req: { headers: { authorization: "Bearer abc", cookie: "rb_session=xyz" } },
      student: { medicalNotes: "asthma" },
      safe: "visible",
    });
    await flush();
    const text = JSON.stringify(lines);
    for (const secret of ["hunter2", "n3w", "784-1990", "Bearer abc", "rb_session=xyz", "asthma"]) {
      expect(text).not.toContain(secret);
    }
    expect(lines[0]!.safe).toBe("visible");
    expect(lines[0]!.password).toBe("[REDACTED]");
    expect(lines[0]!.level).toBe("info");
  });

  it("Nest adapter keeps context and stack", async () => {
    const { lines, logger } = capture();
    const nest = new PinoNestLogger(logger);
    nest.log("listening", "Bootstrap");
    nest.error("boom", "Error: boom\n at x", "Problem");
    await flush();
    expect(lines[0]).toMatchObject({ level: "info", msg: "listening", context: "Bootstrap" });
    expect(lines[1]).toMatchObject({ level: "error", msg: "boom", context: "Problem" });
    expect(lines[1]!.stack).toContain("at x");
  });

  it("request log has path without query and no headers or body", async () => {
    const { lines, logger } = capture();
    const res = Object.assign(new EventEmitter(), { statusCode: 403 });
    const req = {
      method: "GET",
      originalUrl: "/api/v1/students?q=Fatima%20Ali",
      requestId: "req-12345678",
      session: { userId: "u-1" },
      headers: { cookie: "rb_session=secret" },
      body: { password: "x" },
    };
    let called = false;
    requestLogMiddleware(logger)(req as never, res as never, () => (called = true));
    res.emit("finish");
    await flush();
    expect(called).toBe(true);
    expect(lines[0]).toMatchObject({
      level: "warn",
      method: "GET",
      path: "/api/v1/students",
      status: 403,
      requestId: "req-12345678",
      userId: "u-1",
    });
    const text = JSON.stringify(lines);
    expect(text).not.toContain("Fatima");
    expect(text).not.toContain("rb_session");
  });
});
